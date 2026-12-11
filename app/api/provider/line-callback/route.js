// GET /api/provider/line-callback
//
// ⚠️ 2026-12-11 以降、通常フローではここに来ない。
// このURLは LINE Developers の Callback URL に登録されておらず、
// 店舗のLINE連携が Invalid redirect_uri で弾かれていた（「正常に処理できませんでした」）。
// 連携は登録済みの /api/auth/line-callback に合流させている（state.provider_id で分岐）。
// このルートは、Callback URL に本URLを登録している環境のための後方互換として残す。
// LINE LoginのOAuthコールバック → user_id取得 → providersテーブルに保存
import { getSupabase } from '@/lib/supabase';
import { verifyState } from '@/lib/oauth-state';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

const SITE_URL = 'https://fineme.me';

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const errorParam = searchParams.get('error');

  // LINEがエラーを返した場合（ユーザーがキャンセルなど）
  if (errorParam) {
    return Response.redirect(`${SITE_URL}/provider/dashboard?line_error=cancelled`);
  }

  if (!code || !state) {
    return Response.redirect(`${SITE_URL}/provider/dashboard?line_error=invalid`);
  }

  // state の署名と期限を確かめ、provider_id を取り出す（lib/oauth-state.js。2026-11-11 セキュリティ点検：
  // 署名の無い state を受け付けていたため、他の店舗の予約通知を自分のLINEにつなげられた）
  const decoded = verifyState(state);
  const providerId = decoded && !decoded.expired ? decoded.provider_id : null;
  if (!providerId) {
    return Response.redirect(`${SITE_URL}/provider/dashboard?line_error=invalid_state`);
  }

  // LINE APIでアクセストークンを取得
  const callbackUrl = `${SITE_URL}/api/provider/line-callback`;
  let lineUserId;
  try {
    const tokenRes = await fetch('https://api.line.me/oauth2/v2.1/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: callbackUrl,
        client_id: process.env.LINE_LOGIN_CHANNEL_ID || '',
        client_secret: process.env.LINE_LOGIN_CHANNEL_SECRET || '',
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) throw new Error('no access token');

    // プロフィールからuser_idを取得
    const profileRes = await fetch('https://api.line.me/v2/profile', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const profile = await profileRes.json();
    lineUserId = profile.userId;
    if (!lineUserId) throw new Error('no userId');
  } catch (e) {
    console.error('[line-callback]', e);
    return Response.redirect(`${SITE_URL}/provider/dashboard?line_error=api_failed`);
  }

  // Supabaseのproviderレコードを更新
  const { error } = await supabase
    .from('providers')
    .update({ line_user_id: lineUserId })
    .eq('id', providerId);

  if (error) {
    console.error('[line-callback] supabase error', error);
    return Response.redirect(`${SITE_URL}/provider/dashboard?line_error=db_failed`);
  }

  // 成功 → ダッシュボードに戻る
  return Response.redirect(`${SITE_URL}/provider/dashboard?line_connected=1`);
}
