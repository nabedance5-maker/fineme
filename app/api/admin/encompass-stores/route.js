// GET  /api/admin/encompass-stores … ENCOMPASSメニューボードを使えるお店の一覧（運営用）
// POST /api/admin/encompass-stores … { provider_id, status?, note? } お店に利用許可を付ける／状態を変える
// 2026-12-18：今野くんの新しい店舗アカウント（FN028）に許可が無く「この画面は使えません」になったため、
// SQLを手で流さなくても運営側で許可を付けられるようにした。
import { getSupabase } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const ADMIN_KEY = process.env.ADMIN_API_KEY || '';
const STATUSES = ['trial', 'active', 'paused'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function checkAdmin(request) {
  const key = request.headers.get('x-admin-key') || request.headers.get('x-internal-key');
  return !!ADMIN_KEY && key === ADMIN_KEY;
}

export async function GET(request) {
  if (!checkAdmin(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const sb = getSupabase();
  const { data, error } = await sb
    .from('encompass_stores')
    .select('provider_id, status, note, started_at, created_at, providers(name, slug)')
    .order('created_at', { ascending: true });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data || []);
}

export async function POST(request) {
  if (!checkAdmin(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  let body = {};
  try { body = await request.json(); } catch {}
  const providerId = String(body.provider_id || '');
  const status = STATUSES.includes(body.status) ? body.status : 'trial';
  const note = typeof body.note === 'string' ? body.note.slice(0, 200) : null;
  if (!UUID.test(providerId)) return Response.json({ error: 'provider_id が正しくありません' }, { status: 400 });

  const sb = getSupabase();
  const { data: provider, error: pErr } = await sb.from('providers').select('id, name, slug').eq('id', providerId).maybeSingle();
  if (pErr) return Response.json({ error: pErr.message }, { status: 500 });
  if (!provider) return Response.json({ error: 'お店が見つかりません' }, { status: 404 });

  const row = { provider_id: providerId, status, ...(note !== null ? { note } : {}) };
  const { data, error } = await sb
    .from('encompass_stores')
    .upsert(row, { onConflict: 'provider_id' })
    .select('provider_id, status, note, started_at, created_at')
    .single();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true, store: { name: provider.name, slug: provider.slug }, contract: data });
}
