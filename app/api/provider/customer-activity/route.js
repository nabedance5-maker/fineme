// GET /api/provider/customer-activity?user_id=... | ?manual_id=...
// 顧客情報ポップアップに出す「回数券・予約・グループレッスン・カード登録の有無」をまとめて返す
// （でお要望2026-10-16：顧客情報の中で回数券・グループレッスンの予約・通常の予約を見られるように、
//  チケットの編集もそこで、クレカは登録されているかどうかだけ見えるように）。
//
// 非会員（manual）は reservations に紐付け列が無いため、予約は「お名前の完全一致」または
// 「登録済み電話番号の一致」で拾う（どちらで一致したかを返し、画面にも明示する）。
// 回数券は customer_packages が会員(user_id)専用のため、非会員は空。
// カード登録の有無：Finemeに残るのはオンライン入会でカードを登録した会員プランのみ
// （回数券購入・デポジットは都度払いでカードを保存しない）。番号は扱わない。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { isListedCustomer } from '@/lib/customer-accounts';
import { loadPackageReviews, reviewOf } from '@/lib/package-review';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

async function getProvider(request) {
  const auth = request.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return null;
  const { data: { user }, error } = await supabase.auth.getUser(auth.replace('Bearer ', ''));
  if (error || !user) return null;
  const { data } = await supabase.from('providers').select('id, slug').eq('email', user.email).single();
  return data || null;
}

const RES_COLS = 'id, user_id, user_name, user_contact, service_name, price, reserved_date, start_time, confirmed_date, confirmed_time, status, class_id, slot_id, package_id, booking_mode, deposit_status, created_at';
const digits = s => String(s || '').replace(/\D/g, '');

function reservationView(r, classNameOf) {
  return {
    id: r.id,
    date: r.confirmed_date || r.reserved_date || null,
    time: (r.confirmed_time || r.start_time || '').slice(0, 5) || null,
    status: r.status,
    menu: r.service_name || null,
    price: r.price ?? null,
    class_name: r.class_id ? (classNameOf[r.class_id] || 'グループレッスン') : null,
    paid_by_package: !!r.package_id,
    deposit_status: r.deposit_status || null,
    booking_mode: r.booking_mode || null,
  };
}

// 月額プランの月ごとの支払い状況（でお要望 2026-10-23：顧客情報で、月ごとに支払い済みかが表で分かるように）。
// 入会した月から今月まで（解約した方は解約した月まで・直近12か月）を1か月ずつ並べ、
// 月会費の請求記録（provider_membership_payments。Stripeの請求ごとに1行）から状態を決める。
const ym = d => String(d || '').slice(0, 7);
function monthsBetween(from, to) {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
  return out.slice(-12);
}
async function membershipPayments(providerId, mems) {
  if (!mems.length) return [];
  const planIds = [...new Set(mems.map(m => m.plan_id).filter(Boolean))];
  const [{ data: plans }, { data: pays }] = await Promise.all([
    planIds.length ? supabase.from('provider_membership_plans').select('id, name, monthly_price').in('id', planIds) : { data: [] },
    supabase.from('provider_membership_payments').select('membership_id, amount, status, period_start, paid_at, failure_message, created_at').eq('provider_id', providerId).in('membership_id', mems.map(m => m.id)),
  ]);
  const planOf = Object.fromEntries((plans || []).map(p => [p.id, p]));
  const jst = d => (d ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date(d)) : null);
  const thisMonth = ym(jst(new Date()));
  const RANK = { paid: 4, failed: 3, open: 2, void: 1 };
  return mems.map(m => {
    const start = ym(m.enrollment_date || jst(m.approved_at) || jst(m.created_at)) || thisMonth;
    const endDay = m.status === 'cancelled' ? jst(m.cancelled_at || m.cancel_at) : null;
    const end = endDay && ym(endDay) < thisMonth ? ym(endDay) : thisMonth;
    const mine = (pays || []).filter(p => p.membership_id === m.id);
    const pausedFrom = ym(jst(m.paused_at));
    const pausedTo = m.pause_until ? ym(m.pause_until) : null;
    const months = (start <= end ? monthsBetween(start, end) : []).map(month => {
      const rows = mine.filter(p => ym(p.period_start || jst(p.paid_at) || jst(p.created_at)) === month).sort((a, b) => (RANK[b.status] || 0) - (RANK[a.status] || 0));
      const top = rows[0];
      let state = top ? top.status : 'none';
      if (!top && pausedFrom && month >= pausedFrom && (!pausedTo || month < pausedTo)) state = 'paused';
      return { month, state, amount: top?.amount ?? null, paid_at: top?.paid_at || null, failure: top?.status === 'failed' ? top.failure_message : null };
    }).reverse();
    return {
      id: m.id,
      plan: planOf[m.plan_id]?.name || '月額プラン',
      monthly_price: planOf[m.plan_id]?.monthly_price ?? null,
      status: m.status,
      payment_status: m.payment_status || null,
      enrollment_date: m.enrollment_date || jst(m.approved_at),
      cancelled_at: m.cancelled_at || null,
      paused: !!m.paused_at,
      months,
    };
  });
}

export async function GET(request) {
  const provider = await getProvider(request);
  if (!provider) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const userId = sp.get('user_id');
  const manualId = sp.get('manual_id');

  let reservations = [];
  let matchedBy = null;
  let packages = [];
  let hasCard = false;
  let cardSource = null;
  let memberships = [];
  let pendingMemberships = []; // 確定前（カード登録待ち・確定待ち）の入会
  let accountHasEmail = null;

  if (userId) {
    const [resRes, pkgRes, memRes] = await Promise.all([
      supabase.from('reservations').select(RES_COLS).eq('provider_id', provider.id).eq('user_id', userId).order('reserved_date', { ascending: false }).limit(200),
      supabase.from('customer_packages').select('id, package_id, ticket_id, package_name, package_type, total_sessions, purchased_at, expires_at, subscription_status, next_grant_at').eq('provider_id', provider.id).eq('user_id', userId).order('purchased_at', { ascending: false }),
      supabase.from('provider_memberships').select('id, status, created_by_store, plan_id, payment_status, enrollment_date, approved_at, created_at, paused_at, pause_until, cancel_at, cancelled_at, stripe_payment_method_id').eq('provider_id', provider.id).eq('user_id', userId).or('status.neq.draft,created_by_store.eq.true'), // お客様が途中でやめた下書きは除く。店頭で始めたカード登録待ちは含める
    ]);
    reservations = resRes.data || [];
    const pkgs = pkgRes.data || [];
    // この店舗とつながりの無い会員IDを指定された場合は何も返さない
    if (!reservations.length && !pkgs.length && !(memRes.data || []).length) {
      const { count } = provider.slug
        ? await supabase.from('user_service_logs').select('id', { count: 'exact', head: true }).eq('provider_slug', provider.slug).eq('user_id', userId)
        : { count: 0 };
      const { count: noteCount } = await supabase.from('provider_customer_notes').select('user_id', { count: 'exact', head: true }).eq('provider_id', provider.id).eq('user_id', userId);
      // お店がメールアドレスで追加しただけ（基本情報だけでつながっている）のお客様も含める（2026-10-22）
      if (!count && !noteCount && !(await isListedCustomer(provider, userId))) return Response.json({ error: 'お客様が見つかりません' }, { status: 404 });
    }
    if (pkgs.length) {
      const { data: usages } = await supabase.from('package_usages').select('id, customer_package_id, used_at, undone_at').in('customer_package_id', pkgs.map(p => p.id));
      const byPkg = {};
      (usages || []).filter(u => !u.undone_at).forEach(u => { (byPkg[u.customer_package_id] = byPkg[u.customer_package_id] || []).push(u); });
      packages = pkgs.map(p => {
        const used = (byPkg[p.id] || []).sort((a, b) => new Date(b.used_at) - new Date(a.used_at));
        const unlimited = p.package_type === 'unlimited';
        const expired = p.expires_at ? new Date(p.expires_at) < new Date() : false;
        const remaining = unlimited ? null : p.total_sessions - used.length;
        return {
          ...p,
          used_sessions: used.length,
          remaining_sessions: remaining,
          last_usage_id: used[0]?.id || null,
          last_used_at: used[0]?.used_at || null,
          expired,
          used_up: !unlimited && remaining <= 0,
        };
      });
    }
    memberships = await membershipPayments(provider.id, (memRes.data || []).filter(m => ['active', 'cancelled'].includes(m.status)));
    pendingMemberships = (memRes.data || []).filter(m => ['draft', 'pending_approval'].includes(m.status) && (m.status !== 'draft' || m.created_by_store))
      .map(m => ({ id: m.id, status: m.status, created_by_store: !!m.created_by_store, plan_id: m.plan_id, enrollment_date: m.enrollment_date }));
    if (pendingMemberships.length) {
      const { data: pl } = await supabase.from('provider_membership_plans').select('id, name').in('id', pendingMemberships.map(x => x.plan_id).filter(Boolean));
      const nameOf = Object.fromEntries((pl || []).map(x => [x.id, x.name]));
      pendingMemberships = pendingMemberships.map(x => ({ ...x, plan: nameOf[x.plan_id] || '月額プラン' }));
    }
    // 届かないアドレス（店頭だけのお客様用に作ったアカウント）か。そのアカウントには入会のリンクを送っても、お客様は別のアカウントで申し込んでしまい、同じ人が2人できる
    try { const { data: au } = await supabase.auth.admin.getUserById(userId); accountHasEmail = !!au?.user?.email && !au.user.email.endsWith('.invalid'); } catch { accountHasEmail = null; }
    const withCard = (memRes.data || []).filter(m => m.stripe_payment_method_id);
    hasCard = withCard.length > 0;
    cardSource = hasCard ? 'オンライン入会で登録' : null;
  } else if (manualId) {
    const { data: manual } = await supabase.from('provider_manual_customers').select('id, display_name, linked_user_id').eq('id', manualId).eq('provider_id', provider.id).maybeSingle();
    if (!manual) return Response.json({ error: 'お客様が見つかりません' }, { status: 404 });
    const { data: prof } = await supabase.from('provider_customer_profiles').select('phone').eq('provider_id', provider.id).eq('manual_customer_id', manualId).maybeSingle();
    const phone = digits(prof?.phone);
    const { data: guestRows } = await supabase.from('reservations').select(RES_COLS).eq('provider_id', provider.id).is('user_id', null).order('reserved_date', { ascending: false }).limit(1000);
    const name = (manual.display_name || '').replace(/\s/g, '');
    reservations = (guestRows || []).filter(r => {
      const byName = name && (r.user_name || '').replace(/\s/g, '') === name;
      const byPhone = phone.length >= 10 && digits(r.user_contact).includes(phone);
      return byName || byPhone;
    });
    matchedBy = phone.length >= 10 ? 'お名前または電話番号が一致する予約' : 'お名前が一致する予約';
    // 紐付け済みの非会員顧客は、回数券も会員側アカウントに付いているので一緒に見せる
    if (manual.linked_user_id) {
      const { data: pkgs } = await supabase.from('customer_packages')
        .select('id, package_id, ticket_id, package_name, package_type, total_sessions, purchased_at, expires_at, subscription_status, next_grant_at')
        .eq('provider_id', provider.id).eq('user_id', manual.linked_user_id).order('purchased_at', { ascending: false });
      if (pkgs?.length) {
        const { data: usages } = await supabase.from('package_usages').select('id, customer_package_id, used_at, undone_at').in('customer_package_id', pkgs.map(x => x.id));
        const byPkg = {};
        (usages || []).filter(u => !u.undone_at).forEach(u => { (byPkg[u.customer_package_id] = byPkg[u.customer_package_id] || []).push(u); });
        packages = pkgs.map(x => {
          const used = (byPkg[x.id] || []).sort((a, b) => new Date(b.used_at) - new Date(a.used_at));
          const unlimited = x.package_type === 'unlimited';
          const remaining = unlimited ? null : x.total_sessions - used.length;
          return { ...x, used_sessions: used.length, remaining_sessions: remaining,
            last_usage_id: used[0]?.id || null, last_used_at: used[0]?.used_at || null,
            expired: x.expires_at ? new Date(x.expires_at) < new Date() : false,
            used_up: !unlimited && remaining <= 0 };
        });
      }
    }
  } else {
    return Response.json({ error: 'user_id または manual_id が必要です' }, { status: 400 });
  }

  const classIds = [...new Set(reservations.map(r => r.class_id).filter(Boolean))];
  const { data: classes } = classIds.length ? await supabase.from('provider_classes').select('id, name').in('id', classIds) : { data: [] };
  const classNameOf = Object.fromEntries((classes || []).map(c => [c.id, c.name]));

  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
  const views = reservations.map(r => reservationView(r, classNameOf));
  const isUpcoming = v => v.date && v.date >= today && ['pending', 'approved', 'counter_proposed'].includes(v.status);
  const sortAsc = (a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`);
  const sortDesc = (a, b) => -sortAsc(a, b);

  const normal = views.filter(v => !v.class_name);
  const lessons = views.filter(v => v.class_name);

  // 回数券の推測・要確認バッジ（店舗側のみ。お客様本人には見せない）
  const reviewItems = await loadPackageReviews(supabase, provider.id);
  let manualLinkedUserId = null;
  let resolvedManualId = manualId || null;
  if (manualId) {
    const { data: m2 } = await supabase.from('provider_manual_customers')
      .select('linked_user_id').eq('id', manualId).eq('provider_id', provider.id).maybeSingle();
    manualLinkedUserId = m2?.linked_user_id || null;
  } else if (userId) {
    // 回数券を持つ推測顧客は会員側の行として開かれるが、バッジは非会員顧客IDを
    // キーに保存されているため、紐付け非会員顧客を逆引きしないとバナーが出ない
    const { data: m2 } = await supabase.from('provider_manual_customers')
      .select('id').eq('provider_id', provider.id).eq('linked_user_id', userId).maybeSingle();
    resolvedManualId = m2?.id || null;
  }
  let packageReview = reviewOf(reviewItems, { manual_id: resolvedManualId, user_id: userId || manualLinkedUserId });
  if (!packageReview) {
    // 回数券IDでもバッジを引けるフォールバック
    for (const p of packages) {
      packageReview = reviewOf(reviewItems, { customer_package_id: p.id });
      if (packageReview) break;
    }
  }
  packages = packages.map(x => ({
    ...x,
    review: packageReview && packageReview.kind === 'estimated'
      && (!packageReview.customer_package_id || packageReview.customer_package_id === x.id)
      ? { kind: 'estimated', note: packageReview.note, source_url: packageReview.source_url }
      : null,
  }));

  // 要確認・推測バナーで「お店が設定した回数券」から選べるよう、定義一覧も返す
  let packageDefinitions = [];
  if (packageReview) {
    const { data: defs } = await supabase.from('service_packages')
      .select('id, name, total_sessions, package_type, ticket_id, validity_days, expires_on, price, active')
      .eq('provider_id', provider.id).order('created_at', { ascending: false });
    packageDefinitions = (defs || []).filter(x => x.active !== false);
  }

  return Response.json({
    package_review: packageReview,
    package_definitions: packageDefinitions,
    memberships,
    pending_memberships: pendingMemberships,
    account_has_email: accountHasEmail,
    has_card: hasCard,
    card_source: cardSource,
    packages,
    reservations: {
      upcoming: normal.filter(isUpcoming).sort(sortAsc),
      past: normal.filter(v => !isUpcoming(v)).sort(sortDesc).slice(0, 30),
    },
    lessons: {
      upcoming: lessons.filter(isUpcoming).sort(sortAsc),
      past: lessons.filter(v => !isUpcoming(v)).sort(sortDesc).slice(0, 30),
    },
    matched_by: matchedBy,
  });
}
