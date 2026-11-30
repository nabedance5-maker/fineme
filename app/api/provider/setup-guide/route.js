// GET  /api/provider/setup-guide → 初期設定ガイドの手順と、それぞれ終わっているか（お店の実データから判定）
// POST /api/provider/setup-guide { action: 'skip' | 'unskip', key } → その手順を「あとでやる」にする・戻す
// POST /api/provider/setup-guide { action: 'hide' | 'show' } → ガイドを閉じる・もう一度出す
// POST /api/provider/setup-guide { action: 'wizard', key } → ウィザードのいまの手順を覚える（次に開いた時にそこから再開。2026-11-30）
// POST /api/provider/setup-guide { action: 'wizard_finish' } → ウィザードを最後まで進めた（終わったかどうかの判定はしない。判定は実データだけ）
// 2026-11-26 渡邉要望。手順の定義は lib/setup-guide.js。
// ログインしたお店の分だけを数える（店舗はログインの印から決める。URLやbodyの店舗IDは受け取らない）。
// 返すのは件数の有無と手順の文言だけで、お客様の名前などの個人情報は返さない。スタッフのログインにはガイドを出さない。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { memberAuth } from '@/lib/provider-members';
import { SETUP_STEP_KEYS } from '@/lib/setup-guide';
import { loadSetupState } from '@/lib/setup-status';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

async function auth(request) {
  const a = await memberAuth(request);
  if (!a) return { res: Response.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (a.user.fineme_member?.role === 'staff') return { staff: true };
  return { pid: a.provider.id };
}

export async function GET(request) {
  const a = await auth(request);
  if (a.res) return a.res;
  if (a.staff) return Response.json({ hidden: true, steps: [] });
  const st = await loadSetupState(supabase, a.pid);
  if (!st) return Response.json({ error: 'お店が見つかりません' }, { status: 404 });
  const { onboarding: ob, steps } = st;
  return Response.json({
    steps,
    hidden: !!ob?.setup_hidden_at,
    onboarded: !!ob?.completed_at,
    // ウィザード（2026-11-30）：いまの手順だけ。完了の判定は steps[].status（実データ）が正
    wizard: {
      step: SETUP_STEP_KEYS.includes(ob?.setup_wizard_step) ? ob.setup_wizard_step : null,
      started: !!ob?.setup_wizard_started_at,
      finished: !!ob?.setup_wizard_finished_at,
    },
    done: steps.filter(s => s.status === 'done').length,
    total: steps.length,
  });
}

export async function POST(request) {
  const a = await auth(request);
  if (a.res) return a.res;
  if (a.staff) return Response.json({ error: '初期設定は、オーナーか店長のログインで行ってください' }, { status: 403 });
  const body = await request.json().catch(() => ({}));
  const { data: ob } = await supabase.from('provider_onboarding').select('setup_skipped').eq('provider_id', a.pid).maybeSingle();
  const now = new Date().toISOString();
  let patch;
  if (body.action === 'skip' || body.action === 'unskip') {
    if (!SETUP_STEP_KEYS.includes(body.key)) return Response.json({ error: '手順が見つかりません' }, { status: 400 });
    const cur = new Set(ob?.setup_skipped || []);
    if (body.action === 'skip') cur.add(body.key); else cur.delete(body.key);
    patch = { setup_skipped: [...cur].filter(k => SETUP_STEP_KEYS.includes(k)) };
  } else if (body.action === 'hide') patch = { setup_hidden_at: now };
  else if (body.action === 'show') patch = { setup_hidden_at: null };
  else if (body.action === 'wizard') {
    if (!SETUP_STEP_KEYS.includes(body.key)) return Response.json({ error: '手順が見つかりません' }, { status: 400 });
    const { data: cur } = await supabase.from('provider_onboarding').select('setup_wizard_started_at').eq('provider_id', a.pid).maybeSingle();
    patch = { setup_wizard_step: body.key, setup_wizard_finished_at: null, ...(cur?.setup_wizard_started_at ? {} : { setup_wizard_started_at: now }) };
  } else if (body.action === 'wizard_finish') patch = { setup_wizard_step: null, setup_wizard_finished_at: now };
  else return Response.json({ error: '操作が分かりません' }, { status: 400 });
  // 行が無いお店（はじめの質問に答えていない）でも保存できるよう upsert。completed_at は触らない（はじめの質問が出なくならないように）
  const { error } = await supabase.from('provider_onboarding').upsert({ provider_id: a.pid, ...patch, updated_at: now }, { onConflict: 'provider_id' });
  if (error) return Response.json({ error: '保存できませんでした' }, { status: 500 });
  return Response.json({ ok: true });
}
