// POST /api/provider/package-review → 回数券の推測・要確認バッジの確定（バッジを消す）
// { action:'confirm', manual_id? | user_id? | customer_package_id? }
// 回数券が不明だったお客様に正しい回数券を付け直した後や、内容を確認できた時に使う。
// 推測バッジ付き回数券そのものの確定は PATCH /api/provider/customer-packages/[id]
// {confirm_review:true} でもできる。お客様本人には見せない店舗側の目印。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { withAudit } from '@/lib/activity-log';
import { memberAuth } from '@/lib/provider-members';
import { confirmPackageReview } from '@/lib/package-review';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

async function __POST(request) {
  const a = await memberAuth(request);
  if (!a) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  if (b.action !== 'confirm') return Response.json({ error: '操作の種類が正しくありません' }, { status: 400 });
  if (!b.manual_id && !b.user_id && !b.customer_package_id) {
    return Response.json({ error: 'お客様を指定してください' }, { status: 400 });
  }
  // 指定されたお客様・回数券がこの店舗のものか確かめる
  let manualId = null;
  let userId = b.user_id || null;
  if (b.manual_id) {
    const { data: m } = await supabase.from('provider_manual_customers')
      .select('id, linked_user_id').eq('id', b.manual_id).eq('provider_id', a.provider.id).maybeSingle();
    if (!m) return Response.json({ error: 'お客様が見つかりません' }, { status: 404 });
    manualId = m.id;
    userId = userId || m.linked_user_id;
  }
  if (b.customer_package_id) {
    const { data: cp } = await supabase.from('customer_packages')
      .select('id, user_id').eq('id', b.customer_package_id).eq('provider_id', a.provider.id).maybeSingle();
    if (!cp) return Response.json({ error: '回数券が見つかりません' }, { status: 404 });
    userId = userId || cp.user_id;
  }
  if (userId && !manualId) {
    const { data: m } = await supabase.from('provider_manual_customers')
      .select('id').eq('provider_id', a.provider.id).eq('linked_user_id', userId).maybeSingle();
    manualId = m?.id || null;
  }
  const prev = await confirmPackageReview(supabase, a.provider.id, {
    manual_id: manualId, user_id: userId,
    customer_package_id: b.customer_package_id || null, confirmed_by: '店舗',
  });
  return Response.json({ ok: true, cleared: prev });
}
export const POST = withAudit(__POST);
