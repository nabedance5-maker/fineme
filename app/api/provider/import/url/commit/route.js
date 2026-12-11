// POST /api/provider/import/url/commit { fields: {項目: 値}, business_hours, services: [{name, price, ...}] }
// URL下書きの確認画面で店主がチェックした分だけを本番設定へ反映する（2026-12-11 第3段）。
// - providers系：profile更新（PATCH /api/provider/profile）と同じ許可リストの部分集合＋住所のジオコーディング
// - 営業時間：business-hours更新と同じく、既存予約が営業時間の外になる変更は止める
// - メニュー：CSV取り込みのservices処理と同じ規則（同名は飛ばす）。共通化はせず同じ規則で直接入れる
// 画面から来た値は信用せず、lib/url-import-normalize.js で型・範囲を検証してから書く。
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
import { getSupabase } from '@/lib/supabase';
import { memberAuth } from '@/lib/provider-members';
import { withAudit } from '@/lib/activity-log';
import { geocodeAddress } from '@/lib/geocode';
import { activeReservationsBetween, reservationListText, hmToMinutes } from '@/lib/shift-reservation-guard';
import { DRAFT_FIELDS, DRAFT_FIELD_KEYS, normalizeFieldValue, normalizeHours, normalizeService, isEmptyValue, squashName } from '@/lib/url-import-normalize';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

async function __POST(request) {
  const a = await memberAuth(request);
  if (!a) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (a.user.fineme_member?.role === 'staff') return Response.json({ error: 'URLからの下書き反映は、オーナーか店長のログインで行ってください' }, { status: 403 });
  const pid = a.provider.id;
  const body = await request.json().catch(() => ({}));

  // 店舗基本情報（profile更新の許可リストのうち、下書き対象の項目だけ）
  const updates = {};
  for (const key of DRAFT_FIELD_KEYS) {
    if (body.fields?.[key] === undefined) continue;
    const v = normalizeFieldValue(key, body.fields[key]);
    if (isEmptyValue(v)) return Response.json({ error: `「${DRAFT_FIELDS.find(f => f.key === key)?.label || key}」の値が読めませんでした。確認画面で直してください` }, { status: 400 });
    updates[key] = v;
  }

  // 営業時間（形の検証。書かれていない曜日は今の設定を残す）
  let nextHours = null;
  if (body.business_hours !== undefined && body.business_hours !== null) {
    const { hours, invalid } = normalizeHours(body.business_hours);
    if (invalid.length || !Object.keys(hours).length) {
      return Response.json({ error: '営業時間の形が正しくありません（開店より閉店が後になるようにしてください）' }, { status: 400 });
    }
    nextHours = hours;
  }

  const servicesIn = (Array.isArray(body.services) ? body.services : []).slice(0, 100)
    .map(s => normalizeService(s)).filter(Boolean);
  if (!Object.keys(updates).length && !nextHours && !servicesIn.length) {
    return Response.json({ error: '反映する項目にチェックを入れてください' }, { status: 400 });
  }

  const { data: prov } = await supabase.from('providers')
    .select('id, name, registered_name, prefecture, city, address, business_hours').eq('id', pid).single();
  if (!prov) return Response.json({ error: 'Provider not found' }, { status: 404 });

  // 表示名は空にできない。変えた時は profile更新と同じく変更前の名前を残す
  if (updates.name !== undefined && updates.name !== prov.name) {
    updates.previous_name = prov.name || null;
    updates.name_changed_at = new Date().toISOString();
    if (!prov.registered_name) updates.registered_name = prov.name || updates.name;
  }
  // 住所が変わる時は、保存済みの分と合わせてジオコーディングする（profile更新と同じ）
  if (updates.address !== undefined || updates.prefecture !== undefined || updates.city !== undefined) {
    const pick = k => (updates[k] !== undefined ? updates[k] : prov[k]) || '';
    const geo = await geocodeAddress([pick('prefecture'), pick('city'), pick('address')]);
    if (geo) { updates.lat = geo.lat; updates.lon = geo.lon; }
  }

  if (nextHours) {
    const merged = { ...(prov.business_hours || {}), ...nextHours };
    // 営業時間を変えると、もう入っている予約が営業時間の外になる時は保存しない（business-hours更新と同じ規則。
    // 元から営業時間の外だった予約は今回の変更のせいではないので止めない）
    const KEY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const inside = (bh, r) => {
      const d = bh?.[KEY[new Date(`${r.date}T00:00:00Z`).getUTCDay()]];
      if (!d) return true;
      if (d.closed) return false;
      if (d.open && r.start < hmToMinutes(d.open)) return false;
      if (d.close && r.end > hmToMinutes(d.close)) return false;
      return true;
    };
    const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    const until = new Date(Date.now() + (9 + 24 * 366) * 3600000).toISOString().slice(0, 10);
    const list = await activeReservationsBetween(supabase, { providerId: pid, from: today, to: until });
    const hit = list.filter(r => !r.class_id && inside(prov.business_hours || {}, r) && !inside(merged, r));
    if (hit.length) {
      return Response.json({ error: `この営業時間にすると、営業時間の外になる予約が${hit.length}件あります（${reservationListText(hit)}）。先に予約の日時を変えるか、営業時間をその予約が入る形にしてください。何も反映していません。`, reservations: hit }, { status: 409 });
    }
    updates.business_hours = merged;
  }

  if (Object.keys(updates).length) {
    const { error } = await supabase.from('providers').update(updates).eq('id', pid);
    if (error) return Response.json({ error: error.message }, { status: 500 });
  }

  // メニュー：同じ名前のメニューがすでにあれば飛ばす（CSV取り込みのservicesと同じ規則）
  let created = 0, skipped = 0;
  const errors = [];
  if (servicesIn.length) {
    const { data: cur } = await supabase.from('provider_services').select('name, sort_order').eq('provider_id', pid);
    const names = new Set((cur || []).map(x => squashName(x.name)));
    let order = Math.max(0, ...(cur || []).map(x => Number(x.sort_order) || 0)) + 1;
    for (const m of servicesIn) {
      if (m.price === null) { skipped++; errors.push(`「${m.name}」は料金が入っていないため入れていません`); continue; }
      if (names.has(squashName(m.name))) { skipped++; continue; }
      const { error } = await supabase.from('provider_services').insert({
        provider_id: pid, name: m.name, price: m.price, description: m.description,
        category: m.category,
        duration: m.duration_minutes ? `${m.duration_minutes}分` : null,
        duration_minutes: m.duration_minutes, sort_order: order++,
      });
      if (error) { skipped++; errors.push(`「${m.name}」：${error.message}`); continue; }
      names.add(squashName(m.name));
      created++;
    }
  }

  return Response.json({
    ok: true,
    updated_fields: Object.keys(updates).filter(k => !['previous_name', 'name_changed_at', 'registered_name', 'lat', 'lon'].includes(k)),
    services_created: created,
    services_skipped: skipped,
    errors: errors.slice(0, 20),
  });
}

export const POST = withAudit(__POST);
