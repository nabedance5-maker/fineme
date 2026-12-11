// POST /api/provider/line-connect（Authorization: Bearer）→ { url }：ログイン中の契約者の店舗にLINE通知をつなぐ、LINEログインのURLを返す
// 2026-11-11 セキュリティ点検：以前は GET ?provider_id=xxx で、URLに書いた店舗IDへLINEを結びつけていた。
// 他の店舗のIDを書けば、その店舗の予約通知（お客様の個人情報を含む）を自分のLINEで受け取れたため、
// 店舗はログインの印から決め、state には署名を付ける。
import { authProvider } from '../consultant/_lib';
import { signState, lineAuthorizeUrl } from '@/lib/oauth-state';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const provider = await authProvider(request);
  if (!provider) return Response.json({ error: 'ログインしてください' }, { status: 401 });
  if (!process.env.LINE_LOGIN_CHANNEL_ID) return Response.json({ error: 'LINE連携の設定がありません' }, { status: 500 });
  const state = signState({ provider_id: provider.id });
  // Callback URL は LINE Developers に登録済みの /api/auth/line-callback に相乗りする
  // （2026-12-11 店舗指摘：専用の /api/provider/line-callback は未登録で、認可画面で
  //  Invalid redirect_uri になり「正常に処理できませんでした」で連携できなかった。
  //  マイページ連携で起きたのと同じ問題。state.provider_id で分岐する）
  // bot_prompt：通知（push）は公式アカウントの友だちにしか届かないため、同意画面で友だち追加も促す
  // （マイページ・スタッフ連携では付けていたが、店舗連携だけ漏れていた。2026-12-12点検）
  return Response.json({ url: lineAuthorizeUrl({ redirectUri: 'https://fineme.me/api/auth/line-callback', state, botPrompt: true }) });
}

// 古い画面からの GET ?provider_id= はもう受け付けない
export async function GET() {
  return Response.redirect('https://fineme.me/provider/dashboard?line_error=retry');
}
