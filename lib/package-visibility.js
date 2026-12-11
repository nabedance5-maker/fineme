// 回数券の表示範囲（2026-12-12 店舗指摘：「プラン契約している人限定の回数券を、
// 非会員さんに表示できないようにしたい」）。
// service_packages.members_only=true の回数券は、その店舗の月額プランに契約中
// （status='active'・休会中でない）のお客様にだけ表示し、購入もその方だけに限る。
// members_only カラムが未適用のDBでは undefined になるため、従来どおり全員に表示される
// （SQL適用後に店舗がチェックを付けられるようになる。supabase-package-members-only.sql）。

export async function hasActivePlan(db, providerId, userId) {
  if (!providerId || !userId) return false;
  const { data } = await db
    .from('provider_memberships')
    .select('id')
    .eq('provider_id', providerId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .is('paused_at', null)
    .not('plan_id', 'is', null)
    .limit(1);
  return (data || []).length > 0;
}

export const MEMBERS_ONLY_MESSAGE = 'この回数券は、月額プランにご契約中の方限定です';
