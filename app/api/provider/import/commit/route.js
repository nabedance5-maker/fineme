// POST /api/provider/import/commit { type, mapping, rows: string[][], lines?: number[], extras?: [{ i, label }] }
// lines：ファイルの何行目のデータか（行を種類で絞った時に、エラーの行番号をファイルどおりに出すため）
// extras：どこにも割り振れなかった列。お客様のメモ・予約のメモに「見出し：値」で残す（2026-11-26）
// お店が確認した割り振り（mapping：Finemeの項目→列番号）で、CSVの行を取り込む（2026-10-30）。
// 画面から300行ずつ送られる。AIはここでは使わない（割り振りどおりに機械的に入れる）。
// 同じCSVを2回取り込んでも増えないよう、顧客は電話・メール（氏名だけの一致は連絡先が矛盾しない場合のみ）、
// 予約は日時と名前、シフト・打刻は同じ時刻で重複を飛ばす。同姓同名の別人と混ざらないよう、
// 電話・メールが既存と食い違う行は新規作成し、その内訳を件数で返す（2026-12-11 第1段）。
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
import { getSupabase } from '@/lib/supabase';
import { memberAuth } from '@/lib/provider-members';
import { withAudit } from '@/lib/activity-log';
import { planAllows } from '@/lib/feature-flags';
import { ensureManualLinked } from '@/lib/customer-accounts';
import { IMPORT_TYPES, IMPORT_CHUNK, MAX_EXTRA_COLUMNS, EXTRA_TARGETS, missingRequired, pick, extraLines, normDate, normTime, normDateTime, normPhone, normEmail, normInt, normIntDetail, normDuration, normGender, splitName, resolveName, normStatus, createCustomerIndex } from '@/lib/import-schema';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });
const BY = 'CSVの取り込み';
const PLAN_KEY = { tickets: 'customer_packages', shifts: 'shift_management', attendance: 'attendance' };
const jstToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const squash = s => String(s || '').replace(/[\s　]+/g, '');

// このお店のお客様（基本情報・お店で登録したお客様）を、電話・メール・氏名で探せるようにする。
// 照合の規則は lib/import-schema.js の createCustomerIndex（同姓同名の安全化）
async function customerIndex(pid) {
  const [{ data: profs }, { data: manual }] = await Promise.all([
    supabase.from('provider_customer_profiles').select('user_id, manual_customer_id, last_name, first_name, phone, email').eq('provider_id', pid).limit(50000),
    supabase.from('provider_manual_customers').select('id, display_name, linked_user_id').eq('provider_id', pid).limit(50000),
  ]);
  const idx = createCustomerIndex();
  const linkedOf = Object.fromEntries((manual || []).filter(m => m.linked_user_id).map(m => [m.id, m.linked_user_id]));
  (profs || []).forEach(p => {
    const lu = p.manual_customer_id ? linkedOf[p.manual_customer_id] : null; // 紐付け済みは会員として扱う
    const ref = lu ? { user_id: lu, key: `u:${lu}` } : p.manual_customer_id ? { manual_id: p.manual_customer_id, key: `m:${p.manual_customer_id}` } : { user_id: p.user_id, key: `u:${p.user_id}` };
    idx.addRecord(ref, { names: [`${p.last_name || ''}${p.first_name || ''}`], phones: [p.phone], emails: [p.email] });
  });
  (manual || []).forEach(m => idx.addRecord(
    m.linked_user_id ? { user_id: m.linked_user_id, key: `u:${m.linked_user_id}` } : { manual_id: m.id, key: `m:${m.id}` },
    { names: [m.display_name] },
  ));
  return idx;
}

// 照合の内訳を数える（結果画面で「どう統合したか／なぜ新規作成したか」を明示するため）
function countMatch(counts, result) {
  const key = result.ref
    ? { email: 'merged_by_email', phone: 'merged_by_phone', name: 'merged_by_name', name_only: 'merged_by_name_only' }[result.via]
    : { name_only: 'created_name_only', name_conflict: 'created_name_conflict', ambiguous: 'created_ambiguous' }[result.reason];
  if (key) counts[key] = (counts[key] || 0) + 1;
}

async function createCustomer(pid, idx, c) {
  const { last: ln, first: fn, full: name } = resolveName({ name: c.name, last: c.last_name, first: c.first_name });
  const { data: mc, error } = await supabase.from('provider_manual_customers').insert({ provider_id: pid, display_name: name.slice(0, 60), memo: c.memo || null }).select('id').single();
  if (error) throw new Error(error.message);
  const prof = Object.fromEntries(Object.entries({
    last_name: ln, first_name: fn, last_name_kana: c.last_name_kana, first_name_kana: c.first_name_kana,
    phone: normPhone(c.phone), email: normEmail(c.email), gender: c.gender ? normGender(c.gender) : null, birthday: c.birthday ? normDate(c.birthday, { birthday: true }) : null,
    postal_code: c.postal_code, prefecture: c.prefecture, city: c.city, address1: c.address1, address2: c.address2,
    emergency_name: c.emergency_name, emergency_phone: normPhone(c.emergency_phone),
  }).filter(([, v]) => v));
  if (Object.keys(prof).length) await supabase.from('provider_customer_profiles').insert({ provider_id: pid, manual_customer_id: mc.id, ...prof, updated_by: BY });
  const ref = { manual_id: mc.id, key: `m:${mc.id}` };
  idx.remember(ref, { phone: c.phone, email: c.email, name });
  return ref;
}

// 予約・回数券・会員プランの行の「お客様」（名前が姓と名の列に分かれていてもよい）
function customerOf(x) {
  const n = resolveName({ name: x.customer_name, last: x.customer_last_name, first: x.customer_first_name });
  return { name: n.full || '名前なし', last_name: n.last, first_name: n.first, phone: x.customer_phone, email: x.customer_email };
}

async function resolveCustomer(pid, idx, c, counts) {
  // 予約・来店履歴・回数券・会員プランの行は、電話・メールが無くても氏名が一致するお客様が
  // 1人だけならその方に付ける（顧客の行とは分ける。件数は merged_by_name_only で結果に明示する）。
  // 電話・メールが既存と食い違う場合と、同姓同名が複数いて曖昧な場合は新規作成する。
  const result = idx.find(c, { allowNameOnly: true });
  countMatch(counts, result);
  if (result.ref) { idx.fillContact(result.ref, c); return result.ref; }
  counts.customers_created = (counts.customers_created || 0) + 1;
  return createCustomer(pid, idx, c);
}

async function staffIndex(pid, counts) {
  const { data } = await supabase.from('provider_staff').select('id, name').eq('provider_id', pid);
  const map = new Map((data || []).map(s => [squash(s.name), s.id]));
  return async name => {
    const k = squash(name);
    if (!k) return null;
    if (map.has(k)) return map.get(k);
    // 前のサービスにだけいたスタッフは、非公開・指名なしで作っておく（シフトと打刻を失わないように）
    const { data: st } = await supabase.from('provider_staff').insert({ provider_id: pid, name: String(name).trim().slice(0, 40), is_public: false, bookable: false }).select('id').single();
    if (st) { map.set(k, st.id); counts.staff_created = (counts.staff_created || 0) + 1; }
    return st?.id || null;
  };
}

async function __POST(request) {
  const a = await memberAuth(request);
  if (!a) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (a.user.fineme_member?.role === 'staff') return Response.json({ error: 'データの取り込みは、オーナーか店長のログインで行ってください' }, { status: 403 });
  const pid = a.provider.id;
  const body = await request.json().catch(() => ({}));
  const type = body.type;
  if (!IMPORT_TYPES[type]) return Response.json({ error: '取り込む種類を選んでください' }, { status: 400 });
  const missing = missingRequired(type, body.mapping);
  if (missing.length) return Response.json({ error: `次の項目の列を選んでください：${missing.join('、')}` }, { status: 400 });
  if (PLAN_KEY[type]) {
    const { data: prov } = await supabase.from('providers').select('plan').eq('id', pid).single();
    if (!planAllows(prov, PLAN_KEY[type])) return Response.json({ error: `${IMPORT_TYPES[type].label}は、いまのプランでは使えない機能のため取り込めません` }, { status: 403 });
  }
  const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, IMPORT_CHUNK);
  const counts = { created: 0, updated: 0, skipped: 0 };
  const errors = [];
  const today = jstToday();
  const offset = Number(body.offset) || 0;
  const lines = Array.isArray(body.lines) ? body.lines : null;
  const lineNo = i => (lines && Number.isInteger(lines[i]) ? lines[i] : offset + i) + 2;
  const fail = (i, msg) => { counts.skipped++; if (errors.length < 50) errors.push(`${lineNo(i)}行目：${msg}`); };
  // どこにも割り振れなかった列（列番号と見出しだけ受け取り、値はその行から読む）
  const extras = EXTRA_TARGETS.includes(type) && Array.isArray(body.extras)
    ? body.extras.filter(e => Number.isInteger(e?.i) && e.i >= 0 && e.i < 200).slice(0, MAX_EXTRA_COLUMNS).map(e => ({ i: e.i, label: String(e.label || '').slice(0, 40) }))
    : [];
  const extraOf = row => (extras.length ? extraLines(row, extras) : '');

  const idx = ['customers', 'reservations', 'tickets', 'memberships'].includes(type) ? await customerIndex(pid) : null;
  const staffOf = ['reservations', 'shifts', 'attendance'].includes(type) ? await staffIndex(pid, counts) : null;

  if (type === 'customers') {
    for (const [i, row] of rows.entries()) {
      const c = pick(row, body.mapping);
      if (c.kana && !c.last_name_kana) [c.last_name_kana, c.first_name_kana] = splitName(c.kana);
      if (!c.name && !c.last_name && !c.first_name) { fail(i, '名前がありません'); continue; }
      c.memo = [c.memo, c.member_number && `前のサービスの会員番号：${c.member_number}`, c.registered_at && `前のサービスでの登録日：${normDate(c.registered_at) || c.registered_at}`, extraOf(row)].filter(Boolean).join('\n');
      const { last: ln, first: fn, full: name } = resolveName({ name: c.name, last: c.last_name, first: c.first_name });
      // 顧客の行は、氏名だけの一致（電話もメールも無い行）では統合せず新規作成する（安全側）
      const result = idx.find({ phone: c.phone, email: c.email, name });
      const hit = result.ref;
      try {
        if (!hit) { await createCustomer(pid, idx, c); counts.created++; countMatch(counts, result); continue; }
        // 既にいるお客様は、空いている項目だけ埋める（Finemeで入れた情報は上書きしない）
        const col = hit.manual_id && !hit.user_id ? 'manual_customer_id' : 'user_id';
        const id = col === 'manual_customer_id' ? hit.manual_id : hit.user_id;
        const { data: cur } = await supabase.from('provider_customer_profiles').select('*').eq('provider_id', pid).eq(col, id).maybeSingle();
        const next = Object.fromEntries(Object.entries({ last_name: ln, first_name: fn, last_name_kana: c.last_name_kana, first_name_kana: c.first_name_kana, phone: normPhone(c.phone), email: normEmail(c.email), gender: c.gender ? normGender(c.gender) : null, birthday: c.birthday ? normDate(c.birthday, { birthday: true }) : null, postal_code: c.postal_code, prefecture: c.prefecture, city: c.city, address1: c.address1, address2: c.address2, emergency_name: c.emergency_name, emergency_phone: normPhone(c.emergency_phone) }).filter(([k, v]) => v && !cur?.[k]));
        if (cur && Object.keys(next).length) await supabase.from('provider_customer_profiles').update({ ...next, updated_by: BY, updated_at: new Date().toISOString() }).eq('id', cur.id);
        else if (!cur) await supabase.from('provider_customer_profiles').insert({ provider_id: pid, [col]: id, ...next, updated_by: BY });
        if (c.memo && hit.user_id && !hit.manual_id) {
          const { data: m } = await supabase.from('provider_customer_notes').select('note').eq('provider_id', pid).eq('user_id', hit.user_id).maybeSingle();
          if (!String(m?.note || '').includes(c.memo)) await supabase.from('provider_customer_notes').upsert({ provider_id: pid, user_id: hit.user_id, note: [m?.note, c.memo].filter(Boolean).join('\n'), updated_at: new Date().toISOString() }, { onConflict: 'provider_id,user_id' });
        }
        if (c.memo && hit.manual_id) {
          const { data: m } = await supabase.from('provider_manual_customers').select('memo').eq('id', hit.manual_id).single();
          if (!String(m?.memo || '').includes(c.memo)) await supabase.from('provider_manual_customers').update({ memo: [m?.memo, c.memo].filter(Boolean).join('\n') }).eq('id', hit.manual_id);
        }
        idx.fillContact(hit, c);
        counts.updated++;
        countMatch(counts, result);
      } catch (e) { fail(i, e.message); }
    }
  }

  if (type === 'reservations') {
    const { data: services } = await supabase.from('provider_services').select('id, name').eq('provider_id', pid);
    const svcOf = new Map((services || []).map(s => [squash(s.name), s]));
    for (const [i, row] of rows.entries()) {
      const r = pick(row, body.mapping);
      let date = r.date ? normDate(r.date) : null, time = r.start_time ? normTime(r.start_time) : null;
      if (r.datetime) { const dt = normDateTime(r.datetime); date = date || dt.date; time = time || dt.time; }
      if (!date) { fail(i, '日付が読めません'); continue; }
      const st = normStatus(r.status);
      if (st === 'cancelled') { counts.skipped++; continue; } // キャンセルは取り込まない
      const who = customerOf(r);
      const name = who.name !== '名前なし' ? who.name : (r.customer_phone || r.customer_email);
      try {
        const cust = await resolveCustomer(pid, idx, who, counts);
        let q = supabase.from('reservations').select('id').eq('provider_id', pid).eq('reserved_date', date).eq('user_name', String(name).slice(0, 60)).limit(1);
        q = time ? q.eq('start_time', time) : q.is('start_time', null);
        const { data: dup } = await q;
        if (dup?.length) { counts.skipped++; continue; }
        const visited = date < today || st === 'visited';
        const svc = svcOf.get(squash(r.menu_name));
        const { error } = await supabase.from('reservations').insert({
          provider_id: pid, user_id: cust.user_id || null, user_name: String(name).slice(0, 60),
          user_contact: normPhone(r.customer_phone) || normEmail(r.customer_email) || '',
          note: [r.memo, r.menu_name && !svc && `メニュー：${r.menu_name}`, extraOf(row), '前のサービスから取り込み'].filter(Boolean).join('\n'),
          status: visited ? 'visited' : 'approved', visited_at: visited ? `${date}T${time || '12:00'}:00+09:00` : null,
          booking_mode: 'manual', origin: 'import',
          reserved_date: date, start_time: time, end_time: r.end_time ? normTime(r.end_time) : null, confirmed_date: date, confirmed_time: time,
          service_id: svc?.id || null, service_name: svc?.name || r.menu_name || null,
          staff_id: r.staff_name ? await staffOf(r.staff_name) : null, staff_manually_assigned: !!r.staff_name,
          price: r.price ? normInt(r.price) : null,
        });
        if (error) { fail(i, error.message); continue; }
        if (r.price && normIntDetail(r.price).wasRange) counts.range_price_lower = (counts.range_price_lower || 0) + 1;
        counts.created++;
      } catch (e) { fail(i, e.message); }
    }
  }

  if (type === 'tickets') {
    const { data: pkgs } = await supabase.from('service_packages').select('id, name, ticket_id').eq('provider_id', pid);
    const pkgOf = new Map((pkgs || []).map(p => [squash(p.name), p]));
    for (const [i, row] of rows.entries()) {
      const t = pick(row, body.mapping);
      const total = normInt(t.total), used = normInt(t.used);
      const remaining = normInt(t.remaining) ?? (total != null ? total - (used || 0) : null);
      if (!remaining || remaining <= 0) { counts.skipped++; continue; } // 残りが無いものは取り込まない
      try {
        const cust = await resolveCustomer(pid, idx, customerOf(t), counts);
        let userId = cust.user_id;
        if (!userId) { const linked = await ensureManualLinked(pid, cust.manual_id, normEmail(t.customer_email)); userId = linked.userId; if (!userId) { fail(i, linked.error || 'お客様を準備できませんでした'); continue; } cust.user_id = userId; }
        const name = (t.ticket_name || '前のサービスの回数券').slice(0, 60);
        const expires = t.expires_at ? normDate(t.expires_at) : null;
        const { data: dup } = await supabase.from('customer_packages').select('id').eq('provider_id', pid).eq('user_id', userId).eq('package_name', name).eq('source', 'import').limit(1);
        if (dup?.length) { counts.skipped++; continue; }
        const pkg = pkgOf.get(squash(t.ticket_name));
        const { error } = await supabase.from('customer_packages').insert({
          provider_id: pid, user_id: userId, package_name: name, total_sessions: remaining, package_type: 'fixed_count',
          package_id: pkg?.id || null, ticket_id: pkg?.ticket_id || null, source: 'import',
          purchased_at: t.purchased_at && normDate(t.purchased_at) ? `${normDate(t.purchased_at)}T00:00:00+09:00` : new Date().toISOString(),
          expires_at: expires ? `${expires}T23:59:59+09:00` : null,
        });
        if (error) { fail(i, error.message); continue; }
        counts.created++;
      } catch (e) { fail(i, e.message); }
    }
  }

  if (type === 'memberships') {
    // 月額の引き落としは引き継げないため、お客様のメモに残す。Finemeでの入会は、お客様に入会のご案内を送って始めてもらう
    for (const [i, row] of rows.entries()) {
      const m = pick(row, body.mapping);
      if (/退会|解約|cancel/i.test(m.status || '')) { counts.skipped++; continue; }
      try {
        const cust = await resolveCustomer(pid, idx, customerOf(m), counts);
        const line = `前のサービスの会員プラン：${m.plan_name}${m.monthly_fee ? `（月額¥${(normInt(m.monthly_fee) || 0).toLocaleString()}）` : ''}${m.started_at ? `・開始 ${normDate(m.started_at) || m.started_at}` : ''}${m.status ? `・${m.status}` : ''}${m.memo ? `・${m.memo}` : ''}${extraOf(row) ? `・${extraOf(row).replace(/\n/g, '・')}` : ''}`;
        if (cust.manual_id) {
          const { data: cur } = await supabase.from('provider_manual_customers').select('memo').eq('id', cust.manual_id).single();
          if (String(cur?.memo || '').includes(line)) { counts.skipped++; continue; }
          await supabase.from('provider_manual_customers').update({ memo: [cur?.memo, line].filter(Boolean).join('\n') }).eq('id', cust.manual_id);
        } else {
          const { data: cur } = await supabase.from('provider_customer_notes').select('note').eq('provider_id', pid).eq('user_id', cust.user_id).maybeSingle();
          if (String(cur?.note || '').includes(line)) { counts.skipped++; continue; }
          await supabase.from('provider_customer_notes').upsert({ provider_id: pid, user_id: cust.user_id, note: [cur?.note, line].filter(Boolean).join('\n'), updated_at: new Date().toISOString() }, { onConflict: 'provider_id,user_id' });
        }
        if (m.monthly_fee && normIntDetail(m.monthly_fee).wasRange) counts.range_price_lower = (counts.range_price_lower || 0) + 1;
        counts.created++;
      } catch (e) { fail(i, e.message); }
    }
  }

  if (type === 'services') {
    // メニュー一覧：同じ名前のメニューがすでにあれば飛ばす（Finemeで作ったメニューを上書きしない）
    const { data: cur } = await supabase.from('provider_services').select('name, sort_order').eq('provider_id', pid);
    const names = new Set((cur || []).map(x => squash(x.name)));
    let order = Math.max(0, ...(cur || []).map(x => Number(x.sort_order) || 0)) + 1;
    for (const [i, row] of rows.entries()) {
      const m = pick(row, body.mapping);
      const name = String(m.name || '').trim().slice(0, 80);
      const priceDetail = normIntDetail(m.price);
      const price = priceDetail.value;
      if (!name) { fail(i, 'メニュー名がありません'); continue; }
      if (price === null || price < 0) { fail(i, '料金が読めません'); continue; }
      if (names.has(squash(name))) { counts.skipped++; continue; }
      const minutes = m.duration ? normDuration(m.duration) : null;
      const { error } = await supabase.from('provider_services').insert({
        provider_id: pid, name, price, description: m.description ? String(m.description).slice(0, 1000) : null,
        category: m.category ? String(m.category).slice(0, 40) : null,
        duration: minutes ? `${minutes}分` : null, duration_minutes: minutes && minutes > 0 && minutes <= 1440 ? minutes : null, sort_order: order++,
      });
      if (error) { fail(i, error.message); continue; }
      if (priceDetail.wasRange) counts.range_price_lower = (counts.range_price_lower || 0) + 1;
      names.add(squash(name));
      counts.created++;
    }
  }

  if (type === 'staff') {
    // スタッフ一覧：非公開・指名候補なしで作る（公開と指名は「スタッフ」でお店が選ぶ）。同じ名前がいれば飛ばす
    const { data: cur } = await supabase.from('provider_staff').select('name').eq('provider_id', pid);
    const names = new Set((cur || []).map(x => squash(x.name)));
    for (const [i, row] of rows.entries()) {
      const m = pick(row, body.mapping);
      const name = String(m.name || '').trim().slice(0, 40);
      if (!name) { fail(i, 'スタッフ名がありません'); continue; }
      if (names.has(squash(name))) { counts.skipped++; continue; }
      const { error } = await supabase.from('provider_staff').insert({
        provider_id: pid, name, role: m.role ? String(m.role).slice(0, 40) : null, bio: m.bio ? String(m.bio).slice(0, 1000) : null,
        is_public: false, bookable: false,
      });
      if (error) { fail(i, error.message); continue; }
      names.add(squash(name));
      counts.created++;
    }
  }

  if (type === 'shifts') {
    for (const [i, row] of rows.entries()) {
      const s = pick(row, body.mapping);
      const date = normDate(s.date), st = normTime(s.start_time), en = normTime(s.end_time);
      if (!date || !st || !en) { fail(i, '日付か時刻が読めません'); continue; }
      const staffId = await staffOf(s.staff_name);
      if (!staffId) { fail(i, 'スタッフ名がありません'); continue; }
      const { data: dup } = await supabase.from('provider_shift_entries').select('id').eq('provider_id', pid).eq('staff_id', staffId).eq('date', date).eq('start_time', st).limit(1);
      if (dup?.length) { counts.skipped++; continue; }
      const { error } = await supabase.from('provider_shift_entries').insert({ provider_id: pid, staff_id: staffId, date, start_time: st, end_time: en, source: 'manual' });
      if (error) fail(i, error.message); else counts.created++;
    }
  }

  if (type === 'attendance') {
    for (const [i, row] of rows.entries()) {
      const r = pick(row, body.mapping);
      const date = normDate(r.date);
      if (!date) { fail(i, '日付が読めません'); continue; }
      const staffId = await staffOf(r.staff_name);
      if (!staffId) { fail(i, 'スタッフ名がありません'); continue; }
      const inT = normTime(r.clock_in);
      const at = t => {
        // 出勤より前の時刻は、日をまたいだ翌日として扱う
        const next = inT && t < inT ? new Date(new Date(`${date}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10) : date;
        return `${next}T${t}:00+09:00`;
      };
      const punches = [['in', r.clock_in], ['break_start', r.break_start], ['break_end', r.break_end], ['out', r.clock_out]]
        .map(([kind, v]) => [kind, normTime(v)]).filter(([, t]) => t).map(([kind, t]) => ({ provider_id: pid, staff_id: staffId, kind, punched_at: at(t), source: 'manual', created_by: BY, note: '前のサービスから取り込み' }));
      if (!punches.length) { fail(i, '時刻が読めません'); continue; }
      const { data: dup } = await supabase.from('provider_attendance_punches').select('id').eq('provider_id', pid).eq('staff_id', staffId).eq('kind', 'in').eq('punched_at', punches[0].punched_at).is('voided_at', null).limit(1);
      if (dup?.length) { counts.skipped++; continue; }
      const { error } = await supabase.from('provider_attendance_punches').insert(punches);
      if (error) fail(i, error.message); else counts.created++;
    }
  }

  return Response.json({ ok: true, ...counts, errors });
}

export const POST = withAudit(__POST);
