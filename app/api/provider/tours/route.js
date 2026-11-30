// GET  /api/provider/tours → ログインした人が見終えた画面の案内（コーチマーク）のキー一覧
// POST /api/provider/tours { key } → その案内を見終えた（閉じた・スキップした）と記録する
// 2026-11-30 初回利用評価。案内の中身は lib/coach-tours.js。
// 誰の記録かはログインの印（Bearer）から決める。スタッフのログインは本人ごと（user.id）、お店はメールから決める。
// URL・body の店舗ID・ユーザーIDは受け取らない。返すのは案内のキーだけ。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { memberAuth } from '@/lib/provider-members';
import { COACH_TOUR_KEYS } from '@/lib/coach-tours';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

export async function GET(request) {
  const a = await memberAuth(request);
  if (!a) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const { data, error } = await supabase.from('provider_tour_views').select('tour_key')
    .eq('user_id', a.user.id).eq('provider_id', a.provider.id);
  if (error) return Response.json({ error: '読み込めませんでした' }, { status: 500 });
  return Response.json({ seen: (data || []).map(r => r.tour_key).filter(k => COACH_TOUR_KEYS.includes(k)) });
}

export async function POST(request) {
  const a = await memberAuth(request);
  if (!a) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (!COACH_TOUR_KEYS.includes(body.key)) return Response.json({ error: '案内が見つかりません' }, { status: 400 });
  const { error } = await supabase.from('provider_tour_views').upsert(
    { user_id: a.user.id, provider_id: a.provider.id, tour_key: body.key, seen_at: new Date().toISOString() },
    { onConflict: 'user_id,provider_id,tour_key' },
  );
  if (error) return Response.json({ error: '保存できませんでした' }, { status: 500 });
  return Response.json({ ok: true });
}
