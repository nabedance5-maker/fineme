import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { whereMirrorPurchase, MIRROR_PRICE, MIRROR_PURCHASE_DEFINITION } from '@/lib/mirror-metrics';
import { isDemoEmail } from '@/lib/demo';

// 運営ダッシュボードの集計。デモ店舗（providers.is_demo=true）と、デモ用アカウント
// （@demo.fineme.me。デモ店舗のログインと架空のお客様32人）の分は、実在の店舗・
// 会員ではないため集計に入れない（2026-12-18 ユーザー要望。運営の顧客一覧
// /api/admin/customers でデモ顧客を除外したのと同じ扱い）。
// provider_inquiries（掲載相談フォーム）はデモと紐づく経路がないため対象外。

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

function checkAdminKey(request) {
  const key = request.headers.get('x-admin-key');
  return key === process.env.ADMIN_API_KEY;
}

// デモ用アカウントの user id 一覧。auth.users はメールで直接引けないため
// ページを順に見る（lib/customer-accounts.js の findUserByEmail と同じ方式）。
async function getDemoUserIds(supabase) {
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

export async function GET(request) {
  if (!checkAdminKey(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = getSupabase();
  const now = new Date();
  const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

  let demoUserIds;
  try {
    demoUserIds = await getDemoUserIds(supabase);
  } catch (e) {
    // デモ分を引けないまま集計すると架空の数が混ざるため、黙って返さない
    return NextResponse.json({ error: `デモアカウントの取得に失敗しました: ${e.message}` }, { status: 500 });
  }
  const hasDemoUsers = demoUserIds.length > 0;
  const demoCount = (query) => hasDemoUsers
    ? query
    : Promise.resolve({ count: 0, error: null });

  const [
    profilesTotal,
    profilesThisMonth,
    profilesDemo,
    profilesDemoThisMonth,
    diagTotal,
    diagThisMonth,
    diagDemo,
    diagDemoThisMonth,
    providersAll,
    mirrorTotal,
    mirrorDemo,
    mirrorPaid,
    mirrorPaidDemo,
    inquiriesPending,
    storiesPending,
    storiesDemoPending,
    stepDoneProfiles,
  ] = await Promise.all([
    supabase.from('profiles').select('id', { count: 'exact', head: true }),
    supabase.from('profiles').select('id', { count: 'exact', head: true }).gte('created_at', thisMonthStart),
    demoCount(supabase.from('profiles').select('id', { count: 'exact', head: true }).in('id', demoUserIds)),
    demoCount(supabase.from('profiles').select('id', { count: 'exact', head: true }).in('id', demoUserIds).gte('created_at', thisMonthStart)),
    supabase.from('diagnosis_results').select('id', { count: 'exact', head: true }),
    supabase.from('diagnosis_results').select('id', { count: 'exact', head: true }).gte('created_at', thisMonthStart),
    demoCount(supabase.from('diagnosis_results').select('id', { count: 'exact', head: true }).in('user_id', demoUserIds)),
    demoCount(supabase.from('diagnosis_results').select('id', { count: 'exact', head: true }).in('user_id', demoUserIds).gte('created_at', thisMonthStart)),
    supabase.from('providers').select('id, main_category, entity_type, created_at, is_demo'),
    supabase.from('mirror_sessions').select('id', { count: 'exact', head: true }),
    demoCount(supabase.from('mirror_sessions').select('id', { count: 'exact', head: true }).in('user_id', demoUserIds)),
    // 購入の定義は週次レポートと共通（lib/mirror-metrics.js）。以前は paid フラグで数えていて、
    // 運営者本人の無料・サブスク等の解放まで「購入」と売上に入っていた（32件・¥16,000表示）
    whereMirrorPurchase(supabase.from('mirror_sessions').select('id', { count: 'exact', head: true })),
    demoCount(whereMirrorPurchase(supabase.from('mirror_sessions').select('id', { count: 'exact', head: true }).in('user_id', demoUserIds))),
    supabase.from('provider_inquiries').select('id', { count: 'exact', head: true }).neq('status', 'done'),
    supabase.from('stories').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    // 体験談はデモ店舗宛て・デモアカウント投稿のどちらでもデモ分として引く
    // （デモ店舗の id は providers の取得後にしか分からないため、ここでは
    // デモアカウント分だけ数え、店舗分は下で別に引く）
    demoCount(supabase.from('stories').select('id', { count: 'exact', head: true }).eq('status', 'pending').in('user_id', demoUserIds)),
    supabase.from('profiles').select('id, step_done').not('step_done', 'is', null),
  ]);

  const allProviders = providersAll.data || [];
  const providerQueryError = providersAll.error?.message || null;
  const demoProviderIds = allProviders.filter(p => p.is_demo === true).map(p => p.id);
  const providers = allProviders.filter(p => p.is_demo !== true);
  const regular = providers.filter(p => p.entity_type == null || p.entity_type === 'provider');
  const affiliate = providers.filter(p => p.entity_type === 'affiliate');
  const providersThisMonth = providers.filter(p => p.created_at >= thisMonthStart).length;

  const byCategory = {};
  regular.forEach(p => {
    if (p.main_category) byCategory[p.main_category] = (byCategory[p.main_category] || 0) + 1;
  });

  // デモ店舗宛ての審査待ち体験談（デモアカウント投稿分と重なる行は二重に引かない）
  let storiesDemoStorePending = 0;
  if (demoProviderIds.length > 0) {
    let q = supabase.from('stories').select('id', { count: 'exact', head: true })
      .eq('status', 'pending').in('provider_id', demoProviderIds);
    if (hasDemoUsers) q = q.or(`user_id.is.null,user_id.not.in.(${demoUserIds.join(',')})`);
    const { count } = await q;
    storiesDemoStorePending = count ?? 0;
  }

  // Navi利用状況（step_doneに1件以上あるユーザー。デモアカウントは除く）
  const demoUserIdSet = new Set(demoUserIds);
  const stepDoneRows = (stepDoneProfiles.data || []).filter(p => !demoUserIdSet.has(p.id));
  const naviUsers = stepDoneRows.filter(p => p.step_done && Object.keys(p.step_done).length > 0).length;
  const totalStepsDone = stepDoneRows.reduce((sum, p) => sum + (p.step_done ? Object.keys(p.step_done).length : 0), 0);
  const avgStepsDone = naviUsers > 0 ? Math.round(totalStepsDone / naviUsers * 10) / 10 : 0;

  const minus = (total, demo) => Math.max(0, (total.count ?? 0) - (demo.count ?? 0));
  const mirrorPaidCount = minus(mirrorPaid, mirrorPaidDemo);

  return NextResponse.json({
    users: {
      total: minus(profilesTotal, profilesDemo),
      thisMonth: minus(profilesThisMonth, profilesDemoThisMonth),
    },
    meScan: {
      total: minus(diagTotal, diagDemo),
      thisMonth: minus(diagThisMonth, diagDemoThisMonth),
    },
    providers: {
      total: providers.length,
      thisMonth: providersThisMonth,
      regular: regular.length,
      affiliate: affiliate.length,
      byCategory,
      queryError: providerQueryError,
    },
    mirror: {
      total: minus(mirrorTotal, mirrorDemo),
      paid: mirrorPaidCount,
      revenue: mirrorPaidCount * MIRROR_PRICE,
      definition: MIRROR_PURCHASE_DEFINITION,
    },
    navi: {
      users: naviUsers,
      avgStepsDone,
    },
    inquiriesPending: inquiriesPending.count ?? 0,
    storiesPending: Math.max(0, (storiesPending.count ?? 0) - (storiesDemoPending.count ?? 0) - storiesDemoStorePending),
  });
}
