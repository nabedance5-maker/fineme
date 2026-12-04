// GET /api/provider/line-channel/progress → LINE連携の3ステップの進み具合（2026-12-04）
// ①お店の公式LINEをつなぐ ②お客様にLINEとFinemeアカウントを連携してもらう ③登録済みのお客様情報を会員と紐付ける
// 店舗はログインの印から決める。返すのは状態と人数だけで、お客様の名前・LINEのIDやトークンは返さない。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { countCustomers } from '@/lib/customer-count';
import { planLockedResponse } from '@/lib/plan-features';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

export async function GET(request) {
  const token = request.headers.get('Authorization')?.replace('Bearer ', '');
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const { data: { user } = {}, error } = await supabase.auth.getUser(token);
  if (error || !user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const { data: p } = await supabase.from('providers').select('id, slug, plan').eq('email', user.email).single();
  if (!p) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  { const locked = planLockedResponse(p, 'line_channel'); if (locked) return locked; }
  const [{ data: ch }, cust] = await Promise.all([
    supabase.from('provider_line_channels').select('verified_at, liff_id').eq('provider_id', p.id).maybeSingle(),
    countCustomers(supabase, { id: p.id, slug: p.slug }),
  ]);
  return Response.json({
    token: !!ch?.verified_at, liff: !!ch?.liff_id, slug: p.slug,
    linked: cust.lineLinked, members: cust.members, unlinked: cust.manual,
  });
}
