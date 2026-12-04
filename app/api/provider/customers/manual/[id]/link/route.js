// GET  /api/provider/customers/manual/[id]/link?user_id= → 紐付けた時に引き継がれる内容（件数と予約の候補）
// POST /api/provider/customers/manual/[id]/link { user_id, reservation_ids } → 非会員のお客様を実際のFineme会員に紐付ける（認証済み）
//
// 「この非会員は実はこのお客様でした」を店舗自身が確認して選ぶ方式（自動照合はしない。
// 電話番号等での自動マッチは誤爆時に他人のカルテが漏れる事故になるため避けた）。
// カルテ・姿勢分析・健診・契約書は元の行（manual_customer_id）のまま残し、会員側の表示で合算する。
// 基本情報・メモ・タグ・会員番号・予約・会計は会員側へ移す（supabase-customer-merge.sql。会員側の値は上書きしない）。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { UUID_RE, previewLinkManual, linkManual } from '@/lib/customer-merge';
import { isListedCustomer } from '@/lib/customer-accounts';
import { withAudit } from '@/lib/activity-log';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

async function getProviderByToken(token) {
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return null;
  const { data } = await supabase.from('providers').select('id, slug').eq('email', user.email).single();
  return data || null;
}

async function context(request, params, userId) {
  const { id } = await params;
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return { res: Response.json({ error: 'Unauthorized' }, { status: 401 }) };
  const provider = await getProviderByToken(authHeader.replace('Bearer ', ''));
  if (!provider?.slug) return { res: Response.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!UUID_RE.test(id) || !UUID_RE.test(userId || '')) return { res: Response.json({ error: 'user_id は必須です' }, { status: 400 }) };

  // なりすまし防止：紐付け先は、この店舗とつながりのある会員（New Me Log・予約・入会・回数券・基本情報・お店のLINE連携のどれか）のみ許可
  if (!(await isListedCustomer(provider, userId))) return { res: Response.json({ error: '指定されたお客様は貴店に紐づく会員として見つかりません' }, { status: 404 }) };
  return { id, provider };
}

export async function GET(request, { params }) {
  const userId = new URL(request.url).searchParams.get('user_id');
  const c = await context(request, params, userId);
  if (c.res) return c.res;
  const r = await previewLinkManual(c.provider.id, c.id, userId);
  return Response.json(r, { status: r.ok ? 200 : r.status });
}

async function __POST(request, { params }) {
  const body = await request.json().catch(() => ({}));
  const c = await context(request, params, body.user_id);
  if (c.res) return c.res;
  const reservationIds = (Array.isArray(body.reservation_ids) ? body.reservation_ids : []).filter(x => UUID_RE.test(x)).slice(0, 100);
  const r = await linkManual(c.provider.id, c.id, body.user_id, { reservationIds });
  return Response.json(r, { status: r.ok ? 200 : r.status });
}

export const POST = withAudit(__POST);
