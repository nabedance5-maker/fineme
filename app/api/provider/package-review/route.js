// POST /api/provider/package-review → 回数券の推測・要確認バッジの確定（バッジを消す）
// { action:'confirm', manual_id? | user_id? | customer_package_id? }
// { action:'confirm_with_remaining', manual_id? | user_id?, customer_package_id?, remaining_sessions,
//   service_package_id? | package_name? }
//   残り回数を入れて確定する。要確認で回数券が未入力なら、お店が設定した回数券
//   （service_package_id）を選ぶか、名前（package_name）を明示的に入力した場合だけ
//   その種類で回数券を作成してから、推測・既存回数券なら種類と残り回数を直してから、
//   バッジを消す。勝手な名前の回数券は作らない。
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
      .select('id, user_id, package_id, package_name, ticket_id, package_type, total_sessions').eq('id', b.customer_package_id).eq('provider_id', a.provider.id).maybeSingle();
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
        .select('id, user_id, package_id, package_name, ticket_id, package_type, total_sessions').eq('id', review.customer_package_id).eq('provider_id', a.provider.id).maybeSingle();
      pkg = cp || null;
      if (pkg) userId = userId || pkg.user_id;
    }
    // 回数券の種類：お店が設定した定義（service_package_id）か、明示入力された名前だけを使う
    let def = null;
    if (b.service_package_id) {
      const { data: sp } = await supabase.from('service_packages')
        .select('id, name, total_sessions, package_type, ticket_id, validity_days, expires_on')
        .eq('id', b.service_package_id).eq('provider_id', a.provider.id).maybeSingle();
      if (!sp) return Response.json({ error: '選んだ回数券が見つかりません' }, { status: 404 });
      if (!['fixed_count', 'combo'].includes(sp.package_type || 'fixed_count')) {
        return Response.json({ error: '残り回数で確定できるのは回数制の回数券だけです' }, { status: 400 });
      }
      def = sp;
    }
    const explicitName = typeof b.package_name === 'string' ? b.package_name.trim().slice(0, 60) : '';
    if (pkg) {
      if (pkg.package_type === 'unlimited') return Response.json({ error: '通い放題は回数を持たないため修正できません' }, { status: 400 });
      const { count: used } = await supabase.from('package_usages').select('id', { count: 'exact', head: true }).eq('customer_package_id', pkg.id).is('undone_at', null);
      const patch = { total_sessions: (used || 0) + remaining };
      // 種類を変えて確定できる（推測入力で種類自体が違っていた場合）
      if (def && def.id !== pkg.package_id) {
        patch.package_id = def.id; patch.package_name = def.name;
        patch.ticket_id = def.ticket_id || null; patch.package_type = def.package_type || 'fixed_count';
      } else if (!def && explicitName && explicitName !== pkg.package_name) {
        patch.package_id = null; patch.package_name = explicitName; patch.ticket_id = null;
      }
      const { error } = await supabase.from('customer_packages')
        .update(patch).eq('id', pkg.id).eq('provider_id', a.provider.id);
      if (error) return Response.json({ error: '残り回数を保存できませんでした' }, { status: 500 });
    } else {
      // 要確認で回数券が未入力：種類が指定されていない回数券は勝手に作らない
      if (!def && !explicitName) {
        return Response.json({ error: 'お店で設定した回数券を選ぶか、回数券の名前を入力してください' }, { status: 400 });
      }
      if (!userId && manualId) {
        const r = await ensureManualLinked(a.provider.id, manualId).catch(e => ({ error: e.message }));
        if (r.error || !r.userId) return Response.json({ error: r.error || 'お客様を準備できませんでした' }, { status: 400 });
        userId = r.userId;
      }
      if (!userId) return Response.json({ error: 'お客様を指定してください' }, { status: 400 });
      const purchasedAt = new Date();
      const expiresAt = def?.expires_on
        ? new Date(`${def.expires_on}T23:59:59`)
        : (def?.validity_days ? new Date(purchasedAt.getTime() + def.validity_days * 86400000) : null);
      const { data: created, error } = await supabase.from('customer_packages').insert({
        provider_id: a.provider.id, user_id: userId,
        package_id: def?.id || null, package_name: def ? def.name : explicitName,
        ticket_id: def?.ticket_id || null,
        package_type: def?.package_type || 'fixed_count', total_sessions: remaining,
        purchased_at: purchasedAt.toISOString(),
        expires_at: expiresAt ? expiresAt.toISOString() : null,
        source: def ? 'package' : 'manual',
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
