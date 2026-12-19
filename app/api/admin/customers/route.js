// GET /api/admin/customers?provider_id=&q= → 全店舗（または1店舗）の顧客一覧（運営用）
// 会員（New Me Log連携・予約・入会・回数券・カルテ・基本情報・店舗LINE連携のいずれかで
// 店舗とつながっている方）と非会員（店舗が手入力）を同じ形で返す。
// 店舗側メンバー一覧（/api/provider/customers）と同じ母集団にする。以前はNew Me Log
// （user_service_logs）だけを見ていたため、無料体験の予約だけ・LINE連携だけの方が
// 運営の顧客管理に出てこなかった（2026-12-18 店舗報告）。会員番号は店舗内連番で、
// 未採番の顧客はこの取得時に採番する（店舗側の一覧と同じ採番ロジック・lib/customer-numbers.js）。
// デモ店舗（providers.is_demo=true）の架空顧客は運営の一覧には出さない（2026-12-18 ユーザー要望）。
// どの店舗にも紐づいていないアカウント（kind='unlinked'）も一覧に出す（2026-12-19 ユーザー要望）。
// 店舗紐付き会員・非会員顧客の紐付け用アカウント・デモアカウント（@demo.fineme.me）は
// 二重表示しない。店舗で絞り込んだ場合は未連携は出さない。
// 並びは登録の新しい順（会員=店舗と最初につながった日時、非会員=created_at、
// 未連携=profiles.created_at）を各行の created_at に入れて返す。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { ensureCustomerNumbers } from '@/lib/customer-numbers';
import { isDemoEmail } from '@/lib/demo';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });
const ADMIN_KEY = process.env.ADMIN_API_KEY || '';
const MAX_ROWS = 1000;

function checkAdmin(request) {
  const key = request.headers.get('x-admin-key') || request.headers.get('x-internal-key');
  return key && key === ADMIN_KEY;
}

// デモ用アカウントの user id 一覧（/api/admin/stats と同じ方式）。
// auth.users はメールで直接引けないためページを順に見る。
async function getDemoUserIds() {
  const ids = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const users = data?.users || [];
    users.forEach(u => { if (isDemoEmail(u.email)) ids.push(u.id); });
    if (users.length < 1000) break;
  }
  return ids;
}

function matches(kw, name, no, providerName) {
  if (!kw) return true;
  if ((name || '').toLowerCase().includes(kw) || (providerName || '').toLowerCase().includes(kw)) return true;
  if (no == null) return false;
  const digits = kw.replace(/^(no\.?|#|会員番号)\s*/i, '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  return /^\d+$/.test(digits) && String(no).includes(digits.replace(/^0+(?=\d)/, ''));
}

export async function GET(request) {
  if (!checkAdmin(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const providerId = searchParams.get('provider_id') || '';
  const kw = (searchParams.get('q') || '').trim().toLowerCase();

  let provQuery = supabase.from('providers').select('id, slug, name').order('name')
    .or('is_demo.is.null,is_demo.eq.false');
  if (providerId) provQuery = provQuery.eq('id', providerId);
  const { data: providers, error: provErr } = await provQuery;
  if (provErr) return Response.json({ error: provErr.message }, { status: 500 });
  if (!providers?.length) return Response.json({ providers: [], customers: [], truncated: false });

  const slugs = providers.map(p => p.slug).filter(Boolean);
  const ids = providers.map(p => p.id);

  const [
    { data: logs, error: logErr }, { data: manuals, error: manErr },
    { data: reservations }, { data: memberships }, { data: packages },
    { data: kartes }, { data: custProfiles }, { data: lineLinks },
  ] = await Promise.all([
    supabase.from('user_service_logs')
      .select('user_id, provider_slug, last_visit, created_at')
      .in('provider_slug', slugs)
      .eq('active', true)
      .limit(20000),
    supabase.from('provider_manual_customers')
      .select('id, provider_id, display_name, memo, linked_user_id, created_at')
      .in('provider_id', ids)
      .order('created_at', { ascending: true })
      .limit(20000),
    supabase.from('reservations')
      .select('provider_id, user_id, user_name, created_at')
      .in('provider_id', ids).not('user_id', 'is', null).limit(20000),
    supabase.from('provider_memberships')
      .select('provider_id, user_id, last_name, first_name, created_at')
      .in('provider_id', ids).neq('status', 'draft').limit(20000),
    supabase.from('customer_packages')
      .select('provider_id, user_id, created_at')
      .in('provider_id', ids).not('user_id', 'is', null).limit(20000),
    supabase.from('provider_karte_entries')
      .select('provider_id, user_id, created_at')
      .in('provider_id', ids).not('user_id', 'is', null).limit(20000),
    supabase.from('provider_customer_profiles')
      .select('provider_id, user_id, created_at')
      .in('provider_id', ids).not('user_id', 'is', null).limit(20000),
    supabase.from('provider_customer_line_links')
      .select('provider_id, user_id, linked_at')
      .in('provider_id', ids).limit(20000),
  ]);
  if (logErr) return Response.json({ error: logErr.message }, { status: 500 });
  if (manErr) return Response.json({ error: manErr.message }, { status: 500 });

  // 店舗×会員ごとに集約（同じ会員が複数ログを持ちうる）
  const memberByProvider = {};
  (logs || []).forEach(l => {
    if (!l.user_id) return;
    const prov = (memberByProvider[l.provider_slug] = memberByProvider[l.provider_slug] || {});
    const t = new Date(l.created_at).getTime();
    const cur = prov[l.user_id] || { firstSeen: t, lastVisit: null };
    if (t < cur.firstSeen) cur.firstSeen = t;
    if (l.last_visit && (!cur.lastVisit || l.last_visit > cur.lastVisit)) cur.lastVisit = l.last_visit;
    prov[l.user_id] = cur;
  });

  // New Me Log以外でつながっている会員も同じ集約に入れる（店舗側一覧と母集団を揃える）
  const slugById = Object.fromEntries(providers.map(p => [p.id, p.slug]));
  const fallbackNames = {};
  const touch = (providerId, userId, at, name) => {
    const slug = slugById[providerId];
    if (!slug || !userId) return;
    const prov = (memberByProvider[slug] = memberByProvider[slug] || {});
    const t = at ? new Date(at).getTime() : Date.now();
    const cur = prov[userId] || { firstSeen: t, lastVisit: null };
    if (t < cur.firstSeen) cur.firstSeen = t;
    prov[userId] = cur;
    if (name && !fallbackNames[userId]) fallbackNames[userId] = name;
  };
  (reservations || []).forEach(x => touch(x.provider_id, x.user_id, x.created_at, x.user_name));
  (memberships || []).forEach(x => touch(x.provider_id, x.user_id, x.created_at,
    [x.last_name, x.first_name].filter(Boolean).join(' ') || null));
  (packages || []).forEach(x => touch(x.provider_id, x.user_id, x.created_at));
  (kartes || []).forEach(x => touch(x.provider_id, x.user_id, x.created_at));
  (custProfiles || []).forEach(x => touch(x.provider_id, x.user_id, x.created_at));
  (lineLinks || []).forEach(x => touch(x.provider_id, x.user_id, x.linked_at));

  const allUserIds = [...new Set(Object.values(memberByProvider).flatMap(m => Object.keys(m)))];
  const nameMap = {};
  for (let i = 0; i < allUserIds.length; i += 500) {
    const { data: profiles } = await supabase.from('profiles').select('id, display_name').in('id', allUserIds.slice(i, i + 500));
    (profiles || []).forEach(p => { nameMap[p.id] = p.display_name; });
  }

  const manualByProvider = {};
  (manuals || []).forEach(m => { (manualByProvider[m.provider_id] = manualByProvider[m.provider_id] || []).push(m); });

  const customers = [];
  for (const p of providers) {
    const members = memberByProvider[p.slug] || {};
    const userIds = Object.keys(members).sort((a, b) => members[a].firstSeen - members[b].firstSeen);
    const manualList = manualByProvider[p.id] || [];
    const manualIds = manualList.filter(m => !m.linked_user_id).map(m => m.id);
    let numbers = { user: {}, manual: {} };
    try { numbers = await ensureCustomerNumbers(supabase, p.id, { userIds, manualIds }); } catch { /* 番号が振れなくても一覧は返す */ }

    userIds.forEach(uid => {
      customers.push({
        kind: 'member', key: `m:${p.id}:${uid}`,
        provider_id: p.id, provider_name: p.name,
        user_id: uid, name: nameMap[uid] || fallbackNames[uid] || '(名前未設定)',
        member_number: numbers.user[uid] ?? null,
        last_visit: members[uid].lastVisit,
        created_at: new Date(members[uid].firstSeen).toISOString(),
      });
    });
    manualList.forEach(m => {
      customers.push({
        kind: 'manual', key: `n:${m.id}`,
        provider_id: p.id, provider_name: p.name,
        manual_id: m.id, name: m.display_name,
        member_number: m.linked_user_id ? null : (numbers.manual[m.id] ?? null),
        linked_user_id: m.linked_user_id || null,
        memo: m.memo || null,
        created_at: m.created_at || null,
      });
    });
  }

  // 店舗未連携アカウント（全店舗表示のときだけ）。
  // 店舗紐付き会員として出ている人と、非会員顧客の紐付け用アカウント、デモは除く。
  if (!providerId) {
    let demoUserIds;
    try {
      demoUserIds = await getDemoUserIds();
    } catch (e) {
      // デモを除外できないまま未連携を出すと架空顧客が混ざるため、一覧自体を止める
      return Response.json({ error: e.message || 'demo lookup failed' }, { status: 500 });
    }
    const shownIds = new Set(allUserIds);
    (manuals || []).forEach(m => { if (m.linked_user_id) shownIds.add(m.linked_user_id); });
    demoUserIds.forEach(id => shownIds.add(id));

    const allProfiles = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await supabase.from('profiles')
        .select('id, display_name, created_at')
        .order('created_at', { ascending: false })
        .range(from, from + 999);
      if (error) return Response.json({ error: error.message }, { status: 500 });
      allProfiles.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    allProfiles.forEach(pr => {
      if (shownIds.has(pr.id)) return;
      customers.push({
        kind: 'unlinked', key: `u:${pr.id}`,
        provider_id: null, provider_name: '店舗未連携',
        user_id: pr.id, name: pr.display_name || '(名前未設定)',
        member_number: null,
        last_visit: null,
        created_at: pr.created_at || null,
      });
    });
  }

  const filtered = customers
    .filter(c => matches(kw, c.name, c.member_number, c.provider_name))
    // 登録の新しい順（created_at がない行は最後）
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))
      || (a.name || '').localeCompare(b.name || '', 'ja'));
  const counts = { member: 0, manual: 0, unlinked: 0 };
  customers.forEach(c => { if (counts[c.kind] != null) counts[c.kind]++; });
  return Response.json({
    providers: providers.map(p => ({ id: p.id, name: p.name })),
    customers: filtered.slice(0, MAX_ROWS),
    total: filtered.length,
    counts,
    truncated: filtered.length > MAX_ROWS,
  });
}
