// GET  /api/provider/suggestions → あなたのお店への提案（今出すものを1件。無ければ null）
// POST /api/provider/suggestions { key, action: 'dismiss' | 'later' } → 「今はやらない」（二度と出さない）／「あとで」（2週間出さない）
// 2026-11-30 初回利用評価 A-3。候補と条件は lib/store-suggestions.js、数字は lib/setup-status.js（初期設定と同じ判定）。
// お店はログインの印から決める（URL・bodyの店舗IDは受け取らない）。スタッフのログインには出さない（設定はオーナー・店長の仕事）。
// 返すのは提案の文と行き先だけ。お客様の個人情報は読まない・返さない。設定は変えない。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { memberAuth } from '@/lib/provider-members';
import { loadSetupState } from '@/lib/setup-status';
import { pickSuggestion, SUGGESTION_KEYS, SNOOZE_DAYS } from '@/lib/store-suggestions';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });
const head = { count: 'exact', head: true };

async function auth(request) {
  const a = await memberAuth(request);
  if (!a) return { res: Response.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (a.user.fineme_member?.role === 'staff') return { staff: true };
  return { pid: a.provider.id };
}

export async function GET(request) {
  const a = await auth(request);
  if (a.res) return a.res;
  if (a.staff) return Response.json({ suggestion: null });
  const st = await loadSetupState(supabase, a.pid);
  if (!st) return Response.json({ error: 'お店が見つかりません' }, { status: 404 });
  // 数え方（理由に出す数字。2026-11-30）
  //   resv30   ：直近30日に届いた予約（届いた日で数える。キャンセル・お断り・期限切れは除く）
  //   visited30：直近30日に来店した件数（来店した日で数える。概況の「来店完了数」と同じ：来店の記録日→確定日→予約日の順）
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const sinceDate = new Date(Date.now() + 9 * 3600000 - 30 * 86400000).toISOString().slice(0, 10);
  const [resv, visited] = await Promise.all([
    supabase.from('reservations').select('id', head).eq('provider_id', a.pid).gte('created_at', since)
      .not('status', 'in', '(cancelled,rejected,expired)'),
    supabase.from('reservations').select('id', head).eq('provider_id', a.pid).eq('status', 'visited')
      .or(`visited_at.gte."${since}",and(visited_at.is.null,confirmed_date.gte.${sinceDate}),and(visited_at.is.null,confirmed_date.is.null,reserved_date.gte.${sinceDate})`),
  ]);
  const m = {
    status: st.status,
    answers: st.answers,
    resv30: resv?.count || 0,
    visited30: visited?.count || 0,
    ageDays: st.provider.created_at ? Math.floor((Date.now() - new Date(st.provider.created_at).getTime()) / 86400000) : 0,
    reviewUrl: !!String(st.provider.google_review_url || '').trim(),
    canUse: st.canUse,
  };
  return Response.json({ suggestion: pickSuggestion(m, st.onboarding?.suggestion_state || {}) });
}

export async function POST(request) {
  const a = await auth(request);
  if (a.res) return a.res;
  if (a.staff) return Response.json({ error: '提案の操作は、オーナーか店長のログインで行ってください' }, { status: 403 });
  const body = await request.json().catch(() => ({}));
  if (!SUGGESTION_KEYS.includes(body.key)) return Response.json({ error: '提案が見つかりません' }, { status: 400 });
  if (!['dismiss', 'later'].includes(body.action)) return Response.json({ error: '操作が分かりません' }, { status: 400 });
  const { data: ob } = await supabase.from('provider_onboarding').select('suggestion_state').eq('provider_id', a.pid).maybeSingle();
  const state = { ...(ob?.suggestion_state || {}) };
  const now = new Date();
  state[body.key] = body.action === 'dismiss'
    ? { dismissed_at: now.toISOString() }
    : { snooze_until: new Date(now.getTime() + SNOOZE_DAYS * 86400000).toISOString() };
  // 知らない提案のキーは残さない
  Object.keys(state).forEach(k => { if (!SUGGESTION_KEYS.includes(k)) delete state[k]; });
  const { error } = await supabase.from('provider_onboarding').upsert({ provider_id: a.pid, suggestion_state: state, updated_at: now.toISOString() }, { onConflict: 'provider_id' });
  if (error) return Response.json({ error: '保存できませんでした' }, { status: 500 });
  return Response.json({ ok: true });
}
