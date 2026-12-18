// GET /api/admin/providers/[id]/line-diagnostics
// 運営用：店舗LINE連携済みアカウントと、LINEログイン用連携の状態を突き合わせる診断。
// 「メンバー一覧ではLINE連携済みなのにLINEログインできない」問い合わせの切り分け用。
// 店舗連携（provider_customer_line_links）とログイン用連携（profiles.line_user_id）は別物で、
// 後者が無い／別アカウント（LINE専用）に付いていると、その症状になる。
// 個人情報は最小限：メールは種別（実メール／LINE専用／仮）とドメインだけ返し、LINE userIdは返さない。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { isRealEmail } from '@/lib/line-account';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });
const ADMIN_KEY = process.env.ADMIN_API_KEY || '';

function checkAdmin(request) {
  const key = request.headers.get('x-admin-key') || request.headers.get('x-internal-key');
  return key && key === ADMIN_KEY;
}

function emailKind(email) {
  const e = String(email || '').toLowerCase();
  if (!e.includes('@')) return 'none';
  if (e.endsWith('@line.fineme.me')) return 'line_only';
  if (e.endsWith('.invalid')) return 'provisional';
  return 'real';
}

async function describeAccount(userId) {
  const [{ data: profile }, { data: auth }] = await Promise.all([
    supabase.from('profiles').select('id, display_name, line_user_id, created_at, updated_at').eq('id', userId).maybeSingle(),
    supabase.auth.admin.getUserById(userId),
  ]);
  const email = auth?.user?.email || '';
  return {
    user_id: userId,
    display_name: profile?.display_name || null,
    profile_created_at: profile?.created_at || null,
    auth_created_at: auth?.user?.created_at || null,
    last_sign_in_at: auth?.user?.last_sign_in_at || null,
    email_kind: emailKind(email),
    email_domain: email.includes('@') ? email.split('@')[1] : null,
    has_login_link: !!profile?.line_user_id,
    is_real_email: isRealEmail(email),
  };
}

export async function GET(request, props) {
  if (!checkAdmin(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const { id } = await props.params;

  const { data: provider } = await supabase.from('providers').select('id, slug, name, email').eq('id', id).maybeSingle();
  if (!provider) return Response.json({ error: 'provider not found' }, { status: 404 });

  const { data: links, error } = await supabase
    .from('provider_customer_line_links')
    .select('user_id, linked_at')
    .eq('provider_id', id)
    .order('linked_at', { ascending: true })
    .limit(200);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const linkedAccounts = [];
  for (const link of links || []) {
    linkedAccounts.push({ linked_at: link.linked_at, ...(await describeAccount(link.user_id)) });
  }

  // LINEログインで作られた可能性のある直近のLINE専用アカウント（重複の切り分け用）
  const { data: lineProfiles } = await supabase
    .from('profiles')
    .select('id, display_name, created_at')
    .not('line_user_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(30);
  const recentLoginLinked = [];
  for (const p of lineProfiles || []) {
    const desc = await describeAccount(p.id);
    recentLoginLinked.push(desc);
  }

  return Response.json({
    provider: { id: provider.id, slug: provider.slug, name: provider.name },
    store_linked_accounts: linkedAccounts,
    recent_login_linked_accounts: recentLoginLinked,
  });
}
