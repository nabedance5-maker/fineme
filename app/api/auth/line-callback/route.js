// GET /api/auth/line-callback?code=xxx&state=xxx
// LINE Login OAuth2.0 コールバック（ユーザー認証・新規登録共通）
import { getSupabase } from '@/lib/supabase';
import { verifyState } from '@/lib/oauth-state';
import { lineOnlyEmail, resolveLineLoginAccount, checkLineLink } from '@/lib/line-account';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });
// 戻り先・セッション確立ページは www に統一する（2026-12-12 店舗指摘：LINEでログインだけエラー）。
// 以前はここだけ apex（fineme.me）で、Supabase の magic link の戻り先（redirectTo）も apex だった。
// メール登録・パスワード再設定の戻り先は www で統一されており、Supabase 側の許可リストも www 前提のため、
// apex の redirectTo は許可外として Site URL に差し替えられ、セッション確立ページに着かず
// session_not_found になっていた。apex は www へ 301 されるため、URLハッシュのトークンも
// ブラウザによっては引き継がれない。
const BASE_URL = 'https://www.fineme.me';
// LINE Developers に登録済みの Callback URL。認可リクエストとトークン交換で完全一致が必須のため、
// 登録済みの apex のまま変えない（店舗連携がこのURLで成功している。変えると Invalid redirect_uri になる）
const LINE_REDIRECT_URI = 'https://fineme.me/api/auth/line-callback';

// profiles.line_user_id が一致するアカウントを、auth側のメールアドレス付きで集める
async function accountsWithLine(lineUserId) {
  const { data: rows } = await supabase
    .from('profiles')
    .select('id')
    .eq('line_user_id', lineUserId)
    .limit(10);
  const accounts = [];
  for (const row of rows || []) {
    const { data: u } = await supabase.auth.admin.getUserById(row.id);
    if (u?.user) accounts.push({ id: row.id, email: u.user.email || '' });
  }
  return accounts;
}

// LINE専用アカウント（別アカウントとして作られてしまった分）の記録を、
// メールアカウント側へ寄せる。連携手続きでは「ログイン済み本人」と「LINE本人」の
// 両方を確認できているため、同一人物として統合してよい。
// 課金に直結する記録（月額プラン・回数券・カード等）は決済側と食い違わせないため移さない。
// 失敗した項目はログに残し、連携自体は止めない。
async function mergeLineOnlyAccount(fromId, toId) {
  const move = async (label, fn) => {
    try {
      const { error } = await fn();
      if (error) console.error(`[line-callback] merge ${label} failed:`, error.message);
    } catch (e) {
      console.error(`[line-callback] merge ${label} failed:`, e?.message);
    }
  };
  // 店舗LINE連携：連携先に無い店舗分だけ移す（既にある店舗は連携先を優先）
  await move('provider_customer_line_links', async () => {
    const { data: src } = await supabase.from('provider_customer_line_links').select('provider_id, store_line_user_id, linked_at').eq('user_id', fromId);
    if (!src?.length) return {};
    const { data: dst } = await supabase.from('provider_customer_line_links').select('provider_id').eq('user_id', toId);
    const have = new Set((dst || []).map(r => r.provider_id));
    const rows = src.filter(r => !have.has(r.provider_id)).map(r => ({ ...r, user_id: toId }));
    if (!rows.length) return {};
    return supabase.from('provider_customer_line_links').insert(rows);
  });
  await move('reservations', () => supabase.from('reservations').update({ user_id: toId }).eq('user_id', fromId));
  await move('user_service_logs', () => supabase.from('user_service_logs').update({ user_id: toId }).eq('user_id', fromId));
  // 診断結果は1人1行（unique）のため、連携先に無い時だけ移す
  await move('diagnosis_results', async () => {
    const { data: dst } = await supabase.from('diagnosis_results').select('id').eq('user_id', toId).limit(1);
    if (dst?.length) return {};
    return supabase.from('diagnosis_results').update({ user_id: toId }).eq('user_id', fromId);
  });
  // 元アカウントのLINE紐付けを外し、今後のLINEログインが連携先に一意に決まるようにする
  await move('profiles.line_user_id', () => supabase.from('profiles').update({ line_user_id: null, updated_at: new Date().toISOString() }).eq('id', fromId));
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const stateParam = searchParams.get('state');
  const errorParam = searchParams.get('error');

  if (errorParam) {
    // 連携モード（店舗・マイページ・スタッフ）でキャンセル等になった時は、元の画面へ戻す。
    // 以前は一律 /login に飛ばしていたため、連携の途中なのか分からなかった（2026-12-11）
    const st = stateParam ? verifyState(stateParam) : null;
    if (st && !st.expired) {
      if (st.provider_id) return Response.redirect(`${BASE_URL}/provider/dashboard?line_error=cancelled`);
      if (st.link_user_id) return Response.redirect(`${BASE_URL}/mypage/profile?line_error=cancelled`);
      if (st.link_staff_token) return Response.redirect(`${BASE_URL}/staff-shift/${encodeURIComponent(st.link_staff_token)}?line_error=cancelled`);
    }
    return Response.redirect(`${BASE_URL}/login?line_error=${encodeURIComponent(errorParam)}`);
  }
  if (!code || !stateParam) {
    return Response.redirect(`${BASE_URL}/login?line_error=missing_params`);
  }

  // state の署名と期限（10分）を確かめる（lib/oauth-state.js。2026-11-11 セキュリティ点検：
  // 署名の無い state を受け付けていたため、他人のアカウントにLINEを結びつけられた）
  const stateData = verifyState(stateParam);
  if (!stateData) return Response.redirect(`${BASE_URL}/login?line_error=invalid_state`);
  if (stateData.expired) {
    const back = stateData.provider_id ? `${BASE_URL}/provider/dashboard`
      : stateData.link_user_id ? `${BASE_URL}/mypage/profile`
      : stateData.link_staff_token ? `${BASE_URL}/staff-shift/${encodeURIComponent(stateData.link_staff_token)}`
      : null;
    return Response.redirect(back ? `${back}?line_error=state_expired` : `${BASE_URL}/login?line_error=state_expired`);
  }
  // 連携モード（店舗・マイページ・スタッフ）の失敗は、ログイン画面ではなく元の画面へ戻す
  // （2026-12-12点検：途中で失敗すると /login に飛び、連携が終わったのか分からなかった）
  const linkBack = stateData.provider_id ? `${BASE_URL}/provider/dashboard`
    : stateData.link_user_id ? `${BASE_URL}/mypage/profile`
    : stateData.link_staff_token ? `${BASE_URL}/staff-shift/${encodeURIComponent(stateData.link_staff_token)}`
    : null;
  const failBack = code2 => Response.redirect(linkBack ? `${linkBack}?line_error=${code2}` : `${BASE_URL}/login?line_error=${code2}`);
  const rawNext = typeof stateData.next === 'string' ? stateData.next : '';
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') && !rawNext.startsWith('/\\') ? rawNext : '';
  const channelId = process.env.LINE_LOGIN_CHANNEL_ID;
  const channelSecret = process.env.LINE_LOGIN_CHANNEL_SECRET;
  if (!channelId || !channelSecret) {
    return failBack('server_config');
  }

  // code → LINE access token 交換
  let lineAccessToken;
  try {
    const tokenRes = await fetch('https://api.line.me/oauth2/v2.1/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: LINE_REDIRECT_URI,
        client_id: channelId,
        client_secret: channelSecret,
      }),
    });
    if (!tokenRes.ok) throw new Error(`token_error:${tokenRes.status}:${(await tokenRes.text().catch(() => '')).slice(0, 200)}`);
    const tokenData = await tokenRes.json();
    lineAccessToken = tokenData.access_token;
    if (!lineAccessToken) throw new Error('no_token');
  } catch (e) {
    console.error('[line-callback] token exchange failed:', e?.message);
    return failBack('token_exchange_failed');
  }

  // LINE プロフィールから userId・displayName 取得
  let lineUserId, lineDisplayName;
  try {
    const profileRes = await fetch('https://api.line.me/v2/profile', {
      headers: { Authorization: `Bearer ${lineAccessToken}` },
    });
    if (!profileRes.ok) throw new Error(`profile_error:${profileRes.status}`);
    const p = await profileRes.json();
    lineUserId = p.userId;
    lineDisplayName = p.displayName || '';
    if (!lineUserId) throw new Error('no_user_id');
  } catch (e) {
    console.error('[line-callback] profile fetch failed:', e?.message);
    return failBack('profile_fetch_failed');
  }

  // ── 連携モード ──
  // マイページからの「LINEで連携する」はここに合流する（state.link_user_id あり）。
  // 専用の /api/me/line-callback を使うと Callback URL の登録がもう1本必要になり、
  // 登録漏れで Invalid redirect_uri になるため、登録済みのこのURLに相乗りさせている。
  // スタッフのシフト用リンクからの「LINEで通知を受け取る」（state.link_staff_token あり）
  if (stateData.link_staff_token) {
    const back = `${BASE_URL}/staff-shift/${encodeURIComponent(stateData.link_staff_token)}`;
    const { data: staffRow, error: staffErr } = await supabase
      .from('provider_staff')
      .update({ line_user_id: lineUserId })
      .eq('shift_access_token', stateData.link_staff_token)
      .select('id')
      .maybeSingle();
    if (staffErr || !staffRow) return Response.redirect(`${back}?line_error=save_failed`);
    return Response.redirect(`${back}?line_connected=1`);
  }

  // 店舗のLINE通知連携（state.provider_id）。専用Callback URL未登録で認可画面で弾かれていたため、
  // 登録済みのこのURLに相乗りさせる（2026-12-11 店舗指摘）
  if (stateData.provider_id) {
    const { data: provRow, error: provError } = await supabase
      .from('providers')
      .update({ line_user_id: lineUserId })
      .eq('id', stateData.provider_id)
      .select('id')
      .maybeSingle();
    if (provError || !provRow) {
      console.error('[line-callback] provider link error:', provError);
      return Response.redirect(`${BASE_URL}/provider/dashboard?line_error=db_update_failed`);
    }
    return Response.redirect(`${BASE_URL}/provider/dashboard?line_connected=1`);
  }

  if (stateData.link_user_id) {
    // 他の実メールアカウントに連携済みのLINEは奪えない（同一LINE＝1アカウントに一意化する）
    const existing = await accountsWithLine(lineUserId);
    const check = checkLineLink(existing, stateData.link_user_id, lineUserId);
    if (!check.ok) {
      console.error('[line-callback] link conflict: LINE already linked to another account');
      return Response.redirect(`${BASE_URL}/mypage/profile?line_error=account_conflict`);
    }
    let { data: linkedRow, error: linkError } = await supabase
      .from('profiles')
      .update({ line_user_id: lineUserId, updated_at: new Date().toISOString() })
      .eq('id', stateData.link_user_id)
      .select('id')
      .maybeSingle();
    if (!linkError && !linkedRow) {
      ({ error: linkError } = await supabase
        .from('profiles')
        .insert({ id: stateData.link_user_id, line_user_id: lineUserId, display_name: lineDisplayName, updated_at: new Date().toISOString() }));
    }
    if (linkError) {
      console.error('[line-callback] link error:', linkError);
      return Response.redirect(`${BASE_URL}/mypage/profile?line_error=db_update_failed`);
    }
    // 別アカウントとして作られていたLINE専用アカウントの記録をこちらへ寄せる
    for (const src of check.mergeFrom.filter(a => String(a.email || '').toLowerCase() === lineOnlyEmail(lineUserId))) {
      await mergeLineOnlyAccount(src.id, stateData.link_user_id);
    }
    return Response.redirect(`${BASE_URL}/mypage/profile?line_connected=1`);
  }

  // LINE ユーザー専用メールアドレス（Supabase auth の識別子として使用）。
  // Supabase はメールアドレスを小文字で保存するため、照合も小文字で行う
  const lineEmail = lineOnlyEmail(lineUserId);

  // 入るアカウントを決める（lib/line-account.js）。
  // マイページでLINEを連携したメールアカウントがあれば、そちらに入る。
  // 連携はログイン済み本人のBearer＋署名state＋LINE認可で成立しており、
  // 同一人物の確認が取れているため（2026-12-12 根本修正。以前はLINE専用アカウントにしか
  // 入れず、メール登録済みの人が別アカウントになって店舗連携が反映されなかった）。
  let userId;
  let loginEmail = lineEmail;
  try {
    const accounts = await accountsWithLine(lineUserId);
    const resolved = resolveLineLoginAccount(accounts, lineUserId);
    if (resolved.kind === 'conflict') {
      console.error('[line-callback] LINE linked to multiple email accounts');
      return Response.redirect(`${BASE_URL}/login?line_error=account_conflict`);
    }
    if (resolved.account) {
      userId = resolved.account.id;
      loginEmail = resolved.account.email;
      // LINE専用アカウントが別に残っていたら、記録をこちらへ寄せて一意化する
      if (resolved.kind === 'linked') {
        for (const src of resolved.lineOnlyAccounts) {
          if (src.id !== userId) await mergeLineOnlyAccount(src.id, userId);
        }
      }
    }

    if (!userId) {
      // まず作成を試みる（既存なら error になる）
      const { data: newUser, error: createError } = await supabase.auth.admin.createUser({
        email: lineEmail,
        email_confirm: true,
        user_metadata: { display_name: lineDisplayName, line_user_id: lineUserId },
      });

      if (createError) {
        // 既存ユーザーの場合 → email が一致するユーザーをページ検索（小文字どうしで比べる）
        let found = null;
        let page = 1;
        while (!found && page <= 200) {
          const { data: pg } = await supabase.auth.admin.listUsers({ page, perPage: 50 });
          if (!pg?.users?.length) break;
          found = pg.users.find(u => String(u.email || '').toLowerCase() === lineEmail) || null;
          if (pg.users.length < 50) break;
          page++;
        }
        if (!found) {
          console.error('[line-callback] user lookup failed:', createError?.message);
          return Response.redirect(`${BASE_URL}/login?line_error=user_lookup_failed`);
        }
        userId = found.id;
      } else {
        userId = newUser.user.id;
        await supabase
          .from('profiles')
          .upsert({ id: userId, line_user_id: lineUserId, display_name: lineDisplayName, updated_at: new Date().toISOString() }, { onConflict: 'id' });
      }
    }

    if (userId) {
      await supabase
        .from('profiles')
        .update({ line_user_id: lineUserId, updated_at: new Date().toISOString() })
        .eq('id', userId)
        .is('line_user_id', null);
    }
  } catch (e) {
    console.error('[line-callback] user create/lookup failed:', e?.message);
    return Response.redirect(`${BASE_URL}/login?line_error=user_create_failed`);
  }

  // Supabase magic link を生成してセッションを確立させる
  const redirectTo = next
    ? `${BASE_URL}/auth/line-session?next=${encodeURIComponent(next)}`
    : `${BASE_URL}/auth/line-session`;

  let actionLink;
  try {
    const { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({
      type: 'magiclink',
      email: loginEmail,
      options: { redirectTo },
    });
    if (linkError || !linkData?.properties?.action_link) throw new Error(`link_error:${linkError?.message || 'no_action_link'}`);
    actionLink = linkData.properties.action_link;
    // 2026-12-18：一般ユーザー2人が「エラー」になったが、DB上はアカウント作成も
    // サインイン（last_sign_in_at更新）も済んでいた。つまり失敗はその後段、
    // Supabaseのverify→URLハッシュのトークンをブラウザ側が拾ってセッション化する
    // ところで起きている（LINEアプリ内ブラウザ等でハッシュが引き継がれない／
    // detectSessionInUrlが拾えない）。そこでverifyを経由せず、hashed_tokenを
    // ハッシュで直接セッション確立ページへ渡し、ページ側でverifyOtpを明示実行する。
    // ハッシュはサーバーへ送られないため、トークンがアクセスログに残らない。
    const hashedToken = linkData.properties.hashed_token;
    if (hashedToken) {
      return Response.redirect(`${redirectTo}#token_hash=${encodeURIComponent(hashedToken)}&type=magiclink`);
    }
  } catch (e) {
    console.error('[line-callback] session link failed:', e?.message);
    return Response.redirect(`${BASE_URL}/login?line_error=session_create_failed`);
  }

  return Response.redirect(actionLink);
}
