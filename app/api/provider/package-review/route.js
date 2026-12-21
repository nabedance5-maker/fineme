// POST /api/provider/package-review → 回数券の推測・要確認バッジの確定（バッジを消す）
// { action:'confirm', manual_id? | user_id? | customer_package_id? }
// { action:'confirm_with_remaining', manual_id? | user_id?, customer_package_id?, remaining_sessions }
//   残り回数を入れて確定する。要確認で回数券が未入力なら回数券を作成してから、
//   推測・既存回数券なら残り回数をその値に直してから、バッジを消す。
//   作成・更新に失敗したらバッジは残す（サーバー側で一括処理）。
// お客様本人には見せない店舗側の目印。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { withAudit } from '@/lib/activity-log';
import { memberAuth } from '@/lib/provider-members';
import { confirmPackageReview, loadPackageReviews, reviewOf } from '@/lib/package-review';
import { ensureManualLinked } from '@/lib/customer-accounts';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

async function __POST(request) {
  const a = await memberAuth(request);
  if (!a) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  if (!['confirm', 'confirm_with_remaining'].includes(b.action)) return Response.json({ error: '操作の種類が正しくありません' }, { status: 400 });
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
  let pkg = null;
  if (b.customer_package_id) {
    const { data: cp } = await supabase.from('customer_packages')
      .select('id, user_id, package_type, total_sessions').eq('id', b.customer_package_id).eq('provider_id', a.provider.id).maybeSingle();
    if (!cp) return Response.json({ error: '回数券が見つかりません' }, { status: 404 });
    pkg = cp;
    userId = userId || cp.user_id;
  }
  if (userId && !manualId) {
    const { data: m } = await supabase.from('provider_manual_customers')
      .select('id').eq('provider_id', a.provider.id).eq('linked_user_id', userId).maybeSingle();
    manualId = m?.id || null;
  }

  let createdPackageId = null;
  if (b.action === 'confirm_with_remaining') {
    const remaining = Number(b.remaining_sessions);
    if (!Number.isInteger(remaining) || remaining < 0 || remaining > 999) {
      return Response.json({ error: '残り回数は0〜999の整数で入れてください' }, { status: 400 });
    }
    const items = await loadPackageReviews(supabase, a.provider.id);
    const review = reviewOf(items, { manual_id: manualId, user_id: userId, customer_package_id: b.customer_package_id || null });
    if (!review) return Response.json({ error: '推測・要確認の印が見つかりません' }, { status: 404 });
    // 対象の回数券：指定がなければバッジに紐づいた回数券
    if (!pkg && review.customer_package_id) {
      const { data: cp } = await supabase.from('customer_packages')
        .select('id, user_id, package_type, total_sessions').eq('id', review.customer_package_id).eq('provider_id', a.provider.id).maybeSingle();
      pkg = cp || null;
      if (pkg) userId = userId || pkg.user_id;
    }
    if (pkg) {
      if (pkg.package_type === 'unlimited') return Response.json({ error: '通い放題は回数を持たないため修正できません' }, { status: 400 });
      const { count: used } = await supabase.from('package_usages').select('id', { count: 'exact', head: true }).eq('customer_package_id', pkg.id).is('undone_at', null);
      const { error } = await supabase.from('customer_packages')
        .update({ total_sessions: (used || 0) + remaining }).eq('id', pkg.id).eq('provider_id', a.provider.id);
      if (error) return Response.json({ error: '残り回数を保存できませんでした' }, { status: 500 });
    } else {
      // 要確認で回数券が未入力：残り回数分の回数券を作成してから確定する
      if (!userId && manualId) {
        const r = await ensureManualLinked(a.provider.id, manualId).catch(e => ({ error: e.message }));
        if (r.error || !r.userId) return Response.json({ error: r.error || 'お客様を準備できませんでした' }, { status: 400 });
        userId = r.userId;
      }
      if (!userId) return Response.json({ error: 'お客様を指定してください' }, { status: 400 });
      const { data: created, error } = await supabase.from('customer_packages').insert({
        provider_id: a.provider.id, user_id: userId, package_name: '回数券',
        package_type: 'fixed_count', total_sessions: remaining,
        purchased_at: new Date().toISOString(), expires_at: null, source: 'manual',
      }).select('id').single();
      if (error || !created) return Response.json({ error: '回数券を作成できませんでした' }, { status: 500 });
      createdPackageId = created.id;
    }
  }

  const prev = await confirmPackageReview(supabase, a.provider.id, {
    manual_id: manualId, user_id: userId,
    customer_package_id: b.customer_package_id || pkg?.id || null, confirmed_by: '店舗',
  });
  return Response.json({ ok: true, cleared: prev, created_package_id: createdPackageId });
}
export const POST = withAudit(__POST);
