// GET  /api/provider/customers/[user_id]/merge?into= → まとめた時に移る内容（件数）
// POST /api/provider/customers/[user_id]/merge { into } → お店が作っただけのアカウントの記録を、本人のアカウントへまとめる（このお店の分だけ）
// 2026-12-04：チケットを付ける時などにお店が作ったアカウントと、後からお客様が自分で作ったアカウントが2人並んだ時のため。
// 本人が使っているアカウント同士は、お店の操作ではまとめない（supabase-customer-merge.sql でも弾く）。
// 店舗はログインの印から決め、どちらもこのお店のお客様であることを確かめる。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { isListedCustomer } from '@/lib/customer-accounts';
import { UUID_RE, previewMergeMember, mergeMember } from '@/lib/customer-merge';
import { withAudit } from '@/lib/activity-log';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

async function context(request, params, into) {
  const { user_id } = await params;
  const token = request.headers.get('Authorization')?.replace('Bearer ', '');
  if (!token) return { res: Response.json({ error: 'Unauthorized' }, { status: 401 }) };
  const { data: { user } = {}, error } = await supabase.auth.getUser(token);
  if (error || !user) return { res: Response.json({ error: 'Unauthorized' }, { status: 401 }) };
  const { data: provider } = await supabase.from('providers').select('id, slug').eq('email', user.email).single();
  if (!provider) return { res: Response.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (!UUID_RE.test(user_id) || !UUID_RE.test(into || '')) return { res: Response.json({ error: 'まとめる先を選んでください' }, { status: 400 }) };
  for (const uid of [user_id, into]) {
    if (!(await isListedCustomer(provider, uid))) return { res: Response.json({ error: 'お客様が見つかりません' }, { status: 404 }) };
  }
  return { provider, from: user_id };
}

export async function GET(request, { params }) {
  const into = new URL(request.url).searchParams.get('into');
  const c = await context(request, params, into);
  if (c.res) return c.res;
  const r = await previewMergeMember(c.provider.id, c.from, into);
  return Response.json(r, { status: r.ok ? 200 : r.status });
}

async function __POST(request, { params }) {
  const { into } = await request.json().catch(() => ({}));
  const c = await context(request, params, into);
  if (c.res) return c.res;
  const r = await mergeMember(c.provider.id, c.from, into);
  return Response.json(r, { status: r.ok ? 200 : r.status });
}

export const POST = withAudit(__POST);
