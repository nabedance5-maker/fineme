// お客様の紐付け（Fineme未登録 → 会員）と、会員の統合（お店が作っただけのアカウント → 本人のアカウント）。2026-12-04
// 書き込みは supabase-customer-merge.sql の関数（1つのトランザクション。途中で失敗したら全部元に戻る）で行う。
// 呼び出し元のAPIが、ログインした店舗（providerId）と、お客様がその店舗のお客様であることを確かめてから呼ぶこと。
// 返すのは件数と、その店舗に入っている予約の日付・メニューだけ。
import { getSupabase } from '@/lib/supabase';

const db = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });
const digits = v => String(v || '').replace(/\D/g, '');
const squash = v => String(v || '').replace(/[\s　]/g, '');
const head = { count: 'exact', head: true };
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MESSAGES = {
  NOT_FOUND: ['お客様が見つかりません', 404],
  ALREADY_LINKED: ['すでに別の会員と紐付いています', 409],
  SAME: ['同じお客様です', 400],
  NOT_PLACEHOLDER: ['どちらもお客様ご本人が使っているアカウントのため、お店ではまとめられません', 409],
  BAD_TARGET: ['まとめる先は、お客様ご本人が使っているFinemeアカウントを選んでください', 400],
  HAS_BILLING: ['月額プラン・ロッカー・カードの登録など、お支払いにつながる契約があるため、ここではまとめられません', 409],
};
function fail(error) {
  const k = Object.keys(MESSAGES).find(m => String(error?.message || '').includes(m));
  if (!k) console.error('[customer-merge]', error?.message);
  const [message, status] = k ? MESSAGES[k] : ['保存できませんでした。時間をおいてもう一度お試しください', 500];
  return { ok: false, error: message, status };
}

// お店で登録したお客様に入っていそうな、手入力の予約（reservations に未登録のお客様の列が無いため、お名前・電話番号で探す）
async function guestReservations(providerId, manual, phone) {
  const { data } = await db.from('reservations').select('id, user_name, user_contact, service_name, reserved_date, confirmed_date, start_time, confirmed_time, status')
    .eq('provider_id', providerId).is('user_id', null).order('reserved_date', { ascending: false }).limit(1000);
  const name = squash(manual.display_name);
  const ph = digits(phone);
  const rows = (data || []).map(r => ({ r, byPhone: ph.length >= 10 && digits(r.user_contact).includes(ph), byName: !!name && squash(r.user_name) === name })).filter(x => x.byPhone || x.byName);
  if (!rows.length) return [];
  // 同じお名前のお客様がほかにもいる時は、名前だけの一致は最初から選ばない（別の方の予約を見せてしまわないように）
  const [{ data: others }, { data: profs }] = await Promise.all([
    db.from('provider_manual_customers').select('id, display_name').eq('provider_id', providerId).is('linked_user_id', null).neq('id', manual.id),
    db.from('provider_customer_profiles').select('user_id, last_name, first_name').eq('provider_id', providerId).not('user_id', 'is', null),
  ]);
  const sameName = (others || []).some(o => squash(o.display_name) === name)
    || (profs || []).filter(p => squash(`${p.last_name || ''}${p.first_name || ''}`) === name && p.user_id !== manual.into).length > 0;
  return rows.slice(0, 100).map(({ r, byPhone }) => {
    // 予約の連絡先に別の電話番号が入っている時は、別の方かもしれないので選ばない
    const other = !byPhone && ph.length >= 10 && digits(r.user_contact).length >= 10;
    return {
      id: r.id, date: r.confirmed_date || r.reserved_date || null, time: (r.confirmed_time || r.start_time || '').slice(0, 5) || null,
      menu: r.service_name || null, status: r.status, by: byPhone ? 'phone' : 'name', checked: byPhone || (!sameName && !other),
    };
  });
}

export async function previewLinkManual(providerId, manualId, userId) {
  const { data: mc } = await db.from('provider_manual_customers').select('id, display_name, memo, linked_user_id').eq('id', manualId).eq('provider_id', providerId).maybeSingle();
  if (!mc) return { ok: false, error: MESSAGES.NOT_FOUND[0], status: 404 };
  if (mc.linked_user_id) return { ok: false, error: mc.linked_user_id === userId ? 'すでにこの会員と紐付いています' : MESSAGES.ALREADY_LINKED[0], status: 409 };
  const by = (t, col = 'manual_customer_id') => db.from(t).select('id', head).eq('provider_id', providerId).eq(col, manualId);
  const [karte, posture, health, docs, inv, pos, { data: prof }, { data: lb }, { data: nums }] = await Promise.all([
    by('provider_karte_entries'), by('provider_posture_entries'), by('provider_health_advice_entries'), by('customer_contract_documents'), by('provider_invoices'), by('provider_pos_transactions', 'customer_manual_id'),
    db.from('provider_customer_profiles').select('phone').eq('provider_id', providerId).eq('manual_customer_id', manualId).maybeSingle(),
    db.from('provider_customer_labels').select('id').eq('provider_id', providerId).eq('manual_id', manualId).maybeSingle(),
    db.from('provider_customer_numbers').select('user_id, manual_customer_id, member_number').eq('provider_id', providerId).or(`user_id.eq.${userId},manual_customer_id.eq.${manualId}`),
  ]);
  const reservations = await guestReservations(providerId, { ...mc, into: userId }, prof?.phone);
  const numOf = k => (nums || []).find(n => n[k])?.member_number ?? null;
  return {
    ok: true, name: mc.display_name,
    counts: {
      packages: 0, // 回数券・チケットは会員のアカウントにだけ付けられる（付けた時点で紐付いている）
      karte: karte.count || 0, posture: posture.count || 0, health: health.count || 0, documents: docs.count || 0, invoices: inv.count || 0, pos: pos.count || 0,
      profile: !!prof, memo: !!mc.memo, labels: !!lb,
    },
    member_number: { manual: numOf('manual_customer_id'), member: numOf('user_id') },
    reservations,
  };
}

// reservationIds は画面でお店が選んだもの。サーバー側でも、候補に入っている予約だけに絞る
export async function linkManual(providerId, manualId, userId, { reservationIds = [], via = null } = {}) {
  let ids = [];
  if (reservationIds.length) {
    const p = await previewLinkManual(providerId, manualId, userId);
    if (!p.ok) return p;
    const allowed = new Set(p.reservations.map(r => r.id));
    ids = reservationIds.filter(x => allowed.has(x));
  }
  const { data, error } = await db.rpc('store_link_manual', { p_provider: providerId, p_manual: manualId, p_user: userId, p_reservations: ids, p_via: via });
  return error ? fail(error) : { ok: true, ...data };
}

// お店が作っただけのアカウント（本人がログインできない）か
export async function placeholderUsers(userIds) {
  const out = new Set();
  for (let i = 0; i < userIds.length; i += 500) {
    const { data } = await db.rpc('store_account_states', { p_users: userIds.slice(i, i + 500) });
    (data || []).forEach(r => { if (r.placeholder) out.add(r.user_id); });
  }
  return out;
}

export async function previewMergeMember(providerId, fromId, intoId) {
  if (fromId === intoId) return { ok: false, error: MESSAGES.SAME[0], status: 400 };
  const ph = await placeholderUsers([fromId, intoId]);
  if (!ph.has(fromId)) return { ok: false, error: MESSAGES.NOT_PLACEHOLDER[0], status: 409, reason: 'both_real' };
  if (ph.has(intoId)) return { ok: false, error: MESSAGES.BAD_TARGET[0], status: 400 };
  const by = (t, col = 'user_id') => db.from(t).select('*', head).eq('provider_id', providerId).eq(col, fromId);
  const [packages, reservations, karte, posture, health, documents, invoices, pos, { data: nums }, { data: linked }] = await Promise.all([
    by('customer_packages'), by('reservations'), by('provider_karte_entries'), by('provider_posture_entries'), by('provider_health_advice_entries'),
    by('customer_contract_documents'), by('provider_invoices'), by('provider_pos_transactions', 'customer_user_id'),
    db.from('provider_customer_numbers').select('user_id, member_number').eq('provider_id', providerId).in('user_id', [fromId, intoId]),
    db.from('provider_manual_customers').select('id').eq('provider_id', providerId).eq('linked_user_id', fromId),
  ]);
  // 登録前に書いたカルテ（手動のお客様に付いたまま合わせて表示しているもの）も件数に入れる
  const mids = (linked || []).map(m => m.id);
  const extra = mids.length ? (await db.from('provider_karte_entries').select('id', head).eq('provider_id', providerId).in('manual_customer_id', mids)).count || 0 : 0;
  const num = id => (nums || []).find(n => n.user_id === id)?.member_number ?? null;
  return {
    ok: true,
    counts: { packages: packages.count || 0, reservations: reservations.count || 0, karte: (karte.count || 0) + extra, posture: posture.count || 0, health: health.count || 0, documents: documents.count || 0, invoices: invoices.count || 0, pos: pos.count || 0 },
    member_number: { manual: num(fromId), member: num(intoId) },
  };
}

export async function mergeMember(providerId, fromId, intoId) {
  const { data, error } = await db.rpc('store_merge_member', { p_provider: providerId, p_from: fromId, p_to: intoId });
  return error ? fail(error) : { ok: true, ...data };
}
