// POST /api/auth/line-session-error
// LINEログインのセッション確立ページで失敗した時に、切り分け用の最小限の情報を
// サーバーログへ残す（2026-12-18：一般ユーザー2人の失敗が、サーバー上は
// サインイン済みなのに画面だけエラー、という形で起きたため）。
// トークン類は受け取らない・記録しない。
export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    console.error('[line-session] client failure:', JSON.stringify({
      code: typeof body.code === 'string' ? body.code.slice(0, 40) : null,
      has_token_hash: !!body.has_token_hash,
      has_access_token: !!body.has_access_token,
      hash_error: typeof body.hash_error === 'string' ? body.hash_error.slice(0, 40) : null,
      ua: (request.headers.get('user-agent') || '').slice(0, 200),
    }));
  } catch {}
  return Response.json({ ok: true });
}
