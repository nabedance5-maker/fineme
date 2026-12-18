// GET /api/staff-shift/[token]/line-connect → スタッフ本人のLINEをFineme公式LINEにつなぐ（LINEログインへ移動）
// シフト希望の提出通知などを店長・シフト作成者のLINEで受け取るため（でお要望2026-10-07）。
// state にはスタッフ専用リンクのトークン（推測不可能）を入れ、/api/auth/line-callback で保存する。
import { getSupabase } from '@/lib/supabase';
import { signState, lineAuthorizeUrl } from '@/lib/oauth-state';

export const dynamic = 'force-dynamic';

export async function GET(request, { params }) {
  const { token } = await params;
  const { data: staff } = await getSupabase().from('provider_staff').select('id').eq('shift_access_token', token).maybeSingle();
  if (!staff) return Response.redirect(`https://fineme.me/staff-shift/${encodeURIComponent(token)}?line_error=invalid`);
  const channelId = process.env.LINE_LOGIN_CHANNEL_ID;
  if (!channelId) return Response.json({ error: 'LINE_LOGIN_CHANNEL_ID が未設定です' }, { status: 500 });

  // state に署名を付ける（lib/oauth-state.js。2026-11-11 セキュリティ点検）
  const state = signState({ link_staff_token: token });
  // bot_prompt（友だち追加オプション）は付けない（理由は /api/me/line-connect のコメント参照。2026-12-18）
  const url = lineAuthorizeUrl({ redirectUri: 'https://fineme.me/api/auth/line-callback', state });
  return Response.redirect(url);
}
