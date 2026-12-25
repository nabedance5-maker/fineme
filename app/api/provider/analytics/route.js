// GET /api/provider/analytics → 分析画面（今日の行動リスト・KPI・ファネル）
// 集計定義は lib/provider-analytics.js。来店の数え方は接客の引き出しと同じ
// （来店済み予約＋カルテ来店記録、同じ日は1来店）。全プランで出す（ゲートは後で調整可能）。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { memberAuth } from '@/lib/provider-members';
import { ACTIVE_STATUSES, customerKey, effDate, jstDateOf, jstToday } from '@/lib/service-memo';
import { computeAnalytics } from '@/lib/provider-analytics';
import { loadPackageReviews, reviewKindOf } from '@/lib/package-review';
import { removedUserIds } from '@/lib/customer-removals';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });
const PAGE = 1000;
const MAX_ROWS = 30000;

async function fetchAll(build) {
  const rows = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await build().order('id', { ascending: true }).range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

export async function GET(request) {
  const auth = await memberAuth(request);
  if (!auth) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const pid = auth.provider.id;
  const today = jstToday();

  let reservations, karte, manuals, packages, staffRows, dormant, recFreq, broadcasts, removed, reviews;
  try {
    [reservations, karte, manuals, packages, staffRows, dormant, recFreq, broadcasts, removed, reviews] = await Promise.all([
      fetchAll(() => supabase.from('reservations')
        .select('id, user_id, user_name, status, staff_id, reserved_date, confirmed_date, counter_date')
        .eq('provider_id', pid).in('status', ACTIVE_STATUSES)),
      fetchAll(() => supabase.from('provider_karte_entries')
        .select('id, user_id, manual_customer_id, staff_id, created_at').eq('provider_id', pid)),
      fetchAll(() => supabase.from('provider_manual_customers')
        .select('id, display_name, linked_user_id').eq('provider_id', pid)),
      fetchAll(() => supabase.from('customer_packages')
        .select('id, user_id, package_name, total_sessions, expires_at, package_type, subscription_status')
        .eq('provider_id', pid)),
      supabase.from('provider_staff').select('id, name').eq('provider_id', pid).then(r => r.data || []),
      supabase.from('provider_dormant_settings').select('no_visit_days').eq('provider_id', pid).maybeSingle().then(r => r.data),
      supabase.from('provider_recommended_frequencies').select('frequency_weeks, frequency_months').eq('provider_id', pid).then(r => r.data || []),
      supabase.from('provider_broadcasts').select('user_ids, created_at').eq('provider_id', pid)
        .gte('created_at', new Date(Date.now() - 14 * 86400000).toISOString()).limit(100).then(r => r.data || []),
      removedUserIds(supabase, pid).catch(() => new Set()),
      loadPackageReviews(supabase, pid),
    ]);
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }

  const staffName = Object.fromEntries(staffRows.map(s => [s.id, s.name]));
  const manualById = Object.fromEntries(manuals.map(m => [m.id, m]));
  const manualIdByUser = {};
  manuals.forEach(m => { if (m.linked_user_id) manualIdByUser[m.linked_user_id] = m.id; });

  const byKey = {};
  const ensure = (key, init) => (byKey[key] ||= { key, user_id: null, manual_id: null, name: null, visits: [], nextBooking: null, packages: [], ...init });

  reservations.forEach(r => {
    if (r.user_id && removed.has(r.user_id)) return;
    const k = customerKey(r);
    if (!k) return;
    const c = ensure(k, { user_id: r.user_id || null, name: r.user_name || null });
    if (r.user_id) { c.user_id = r.user_id; c.manual_id = manualIdByUser[r.user_id] || c.manual_id; }
    if (!c.name && r.user_name) c.name = r.user_name;
    const d = effDate(r);
    if (!d) return;
    if (r.status === 'visited' && d <= today) c.visits.push({ date: d, staff_name: staffName[r.staff_id] || null });
    else if (d >= today && (!c.nextBooking || d < c.nextBooking)) c.nextBooking = d;
  });

  karte.forEach(e => {
    const d = jstDateOf(e.created_at);
    if (!d || d > today) return;
    let key = null, userId = e.user_id || null, manualId = e.manual_customer_id || null;
    if (manualId && manualById[manualId]?.linked_user_id) userId = manualById[manualId].linked_user_id;
    if (userId) { if (removed.has(userId)) return; key = `u:${userId}`; }
    else if (manualId) key = `m:${manualId}`;
    if (!key) return;
    const c = ensure(key, { user_id: userId, manual_id: manualId, name: manualId ? manualById[manualId]?.display_name || null : null });
    if (userId) c.user_id = userId;
    if (manualId) c.manual_id = manualId;
    if (!c.name && manualId) c.name = manualById[manualId]?.display_name || null;
    c.visits.push({ date: d, staff_name: staffName[e.staff_id] || null });
  });

  // 回数券（残りは使用記録から。推測/要確認バッジ付きは印を付けて集計側で分ける）
  const pkgIds = packages.map(p => p.id);
  const usedOf = {};
  for (let i = 0; i < pkgIds.length; i += 200) {
    const { data } = await supabase.from('package_usages').select('customer_package_id, undone_at')
      .in('customer_package_id', pkgIds.slice(i, i + 200));
    (data || []).forEach(u => { if (!u.undone_at) usedOf[u.customer_package_id] = (usedOf[u.customer_package_id] || 0) + 1; });
  }
  packages.forEach(p => {
    if (!p.user_id || removed.has(p.user_id)) return;
    if (p.package_type === 'unlimited' || p.total_sessions == null) return;
    const c = ensure(`u:${p.user_id}`, { user_id: p.user_id, manual_id: manualIdByUser[p.user_id] || null });
    c.packages.push({
      name: p.package_name || '回数券',
      remaining: Math.max(0, p.total_sessions - (usedOf[p.id] || 0)),
      expires_at: p.expires_at ? String(p.expires_at).slice(0, 10) : null,
      review: reviewKindOf(reviews, { manual_id: manualIdByUser[p.user_id] || null, user_id: p.user_id }),
    });
  });

  // 名前（店舗登録の氏名 → 会員情報 → 手動顧客名 → 予約名）
  const userIds = [...new Set(Object.values(byKey).map(c => c.user_id).filter(Boolean))];
  const nameOf = {};
  for (let i = 0; i < userIds.length; i += 200) {
    const part = userIds.slice(i, i + 200);
    const [{ data: profs }, { data: cps }] = await Promise.all([
      supabase.from('profiles').select('id, display_name, last_name, first_name').in('id', part),
      supabase.from('provider_customer_profiles').select('user_id, last_name, first_name').eq('provider_id', pid).in('user_id', part),
    ]);
    (profs || []).forEach(p => { nameOf[p.id] = [p.last_name, p.first_name].filter(Boolean).join(' ') || p.display_name; });
    (cps || []).forEach(p => { const n = [p.last_name, p.first_name].filter(Boolean).join(' '); if (n) nameOf[p.user_id] = n; });
  }
  Object.values(byKey).forEach(c => {
    if (c.user_id && nameOf[c.user_id]) c.name = nameOf[c.user_id];
    else if (!c.name && c.manual_id) c.name = manualById[c.manual_id]?.display_name || null;
  });

  const recentNudgeKeys = new Set();
  broadcasts.forEach(b => (b.user_ids || []).forEach(uid => recentNudgeKeys.add(`u:${uid}`)));

  const freqDays = recFreq
    .map(r => (r.frequency_months ? r.frequency_months * 30 : r.frequency_weeks ? r.frequency_weeks * 7 : null))
    .filter(Boolean);
  const cycleDays = freqDays.length ? Math.min(...freqDays) : 56;

  const customers = Object.values(byKey);
  const result = computeAnalytics(customers, {
    today, cycleDays, noVisitDays: dormant?.no_visit_days || 90, recentNudgeKeys,
  });

  // 来店履歴が無く判定できない顧客（移行直後など）は分母に入れず人数だけ注記する
  const noHistory = customers.filter(c => !c.visits.length).length
    + manuals.filter(m => !m.linked_user_id && !byKey[`m:${m.id}`]).length;

  return Response.json({ ...result, noHistory, generatedAt: new Date().toISOString() });
}
