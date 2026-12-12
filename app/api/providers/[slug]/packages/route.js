// GET /api/providers/[slug]/packages - 掲載者の回数券・パッケージ一覧（公開用・オンライン購入向け）
// でお要望2026-09-27：決済機能（Phase 6）第一弾。'subscription'（月額自動付与）は
// カード保存＋サブスク作成が別建てで必要になり今回のスコープ外のため除外する。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { planAllows } from '@/lib/feature-flags';
import { hasActivePlan } from '@/lib/package-visibility';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

export async function GET(request, { params }) {
  const { slug } = await params;

  const { data: provider } = await supabase
    .from('providers')
    .select('id, plan, stripe_connect_id, stripe_connect_status')
    .eq('slug', slug)
    .eq('published', true)
    .eq('admin_hidden', false)
    .single();
  if (!provider) return Response.json({ error: 'Not found' }, { status: 404 });
  // プランを下げたお店は回数券を売らない（2026-11-17 渡邉判断。持っているチケットはそのまま使える）
  if (!planAllows(provider, 'customer_packages')) return Response.json([]);

  // オンライン決済の受け皿（Stripe Connect）が整っていない店舗も、回数券は一覧には出す（買うボタンは出さない）。
  // 以前は1件も返さず、店舗が作った回数券が公開ページに出ないと見えていた（今野さんの店舗 2026-10-27）
  const online = !!provider.stripe_connect_id && provider.stripe_connect_status === 'active';

  // members_only（プラン契約者限定。2026-12-12 店舗指摘）を含むため全カラム取る。
  // カラム未適用のDBでは members_only が無い＝従来どおり全員に表示される
  const { data, error } = await supabase
    .from('service_packages')
    .select('*')
    .eq('provider_id', provider.id)
    .eq('active', true)
    .neq('package_type', 'subscription')
    .order('created_at', { ascending: false });

  if (error) return Response.json({ error: error.message }, { status: 500 });
  let list = data || [];
  if (list.some(p => p.members_only)) {
    // 契約者限定の回数券は、月額プラン契約中のお客様にだけ見せる（非会員・未契約者には出さない）
    const authHeader = request.headers.get('Authorization');
    let userId = null;
    if (authHeader?.startsWith('Bearer ')) {
      const { data: { user } = {} } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''));
      userId = user?.id || null;
    }
    if (!(await hasActivePlan(supabase, provider.id, userId))) {
      list = list.filter(p => !p.members_only);
    }
  }
  return Response.json(list.map(p => ({
    id: p.id, name: p.name, total_sessions: p.total_sessions, price: p.price,
    validity_days: p.validity_days, package_type: p.package_type,
    combo_ticket_sessions: p.combo_ticket_sessions, members_only: !!p.members_only, online,
  })));
}
