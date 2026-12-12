// LINEログインで入るアカウントの決め方（2026-12-12 根本修正）。
//
// 以前は、メールで登録したアカウントにマイページでLINEを連携しても、
// 「LINEでログイン」ではLINE専用アカウント（line_<userId>@line.fineme.me）にしか
// 入れなかった。そのため、メール登録済みの人がLINEでログインすると別アカウントになり、
// 店舗LINE連携もそちらに付いて、店側の顧客表示が「お店のLINE 未」のままになる混乱が起きた。
//
// 連携（link_user_id）は、ログイン済み本人のBearerからサーバーが相手を決め、
// 署名付きstateとLINE認可の両方を通った時だけ成立する。つまり「そのアカウントの持ち主」と
// 「そのLINEの持ち主」が同一人物だと確認できているため、連携済みのメールアカウントへ
// LINEログインで入れるのは通常のOAuthアカウント連携と同じで、なりすまし経路にはならない
// （2026-11-25の「連携済みメールアカウントには入れない」判断は、連携開始がURLのuser_id指定で
//  他人に結びつけられた時代の名残。2026-11-11にBearer＋署名stateへ直した時点で前提が変わっている）。
//
// 同じLINEが複数の実メールアカウントに連携されている場合は、どれに入れるか決められないため
// 止める（account_conflict）。LINE専用アカウントとの重複は、実メールアカウントを優先する。

export function lineOnlyEmail(lineUserId) {
  return `line_${lineUserId}@line.fineme.me`.toLowerCase();
}

// 実メールアカウントか（LINE専用・店舗が作った仮アカウントは除く）
export function isRealEmail(email) {
  const e = String(email || '').toLowerCase();
  if (!e.includes('@')) return false;
  if (e.endsWith('@line.fineme.me')) return false;
  if (e.endsWith('.invalid')) return false;
  return true;
}

// accounts: [{ id, email }]（profiles.line_user_id が一致するアカウント一覧）
// 返り値: { kind: 'linked'|'line_only'|'conflict'|'none', account? , realAccounts, lineOnlyAccounts }
export function resolveLineLoginAccount(accounts, lineUserId) {
  const list = Array.isArray(accounts) ? accounts.filter(a => a && a.id) : [];
  const realAccounts = list.filter(a => isRealEmail(a.email));
  const lineOnlyAccounts = list.filter(a => String(a.email || '').toLowerCase() === lineOnlyEmail(lineUserId));
  if (realAccounts.length === 1) return { kind: 'linked', account: realAccounts[0], realAccounts, lineOnlyAccounts };
  if (realAccounts.length > 1) return { kind: 'conflict', realAccounts, lineOnlyAccounts };
  if (lineOnlyAccounts.length >= 1) return { kind: 'line_only', account: lineOnlyAccounts[0], realAccounts, lineOnlyAccounts };
  return { kind: 'none', realAccounts, lineOnlyAccounts };
}

// ログイン済みアカウント（targetId）へLINEを連携してよいか。
// 他の実メールアカウントに既に連携されているLINEは奪えない（conflict）。
// LINE専用アカウントとの重複は、連携時にそちらの記録を寄せる前提で許可する（mergeFrom）。
export function checkLineLink(accounts, targetId, lineUserId) {
  const list = Array.isArray(accounts) ? accounts.filter(a => a && a.id && a.id !== targetId) : [];
  const otherReal = list.filter(a => isRealEmail(a.email));
  if (otherReal.length > 0) return { ok: false, reason: 'account_conflict', otherReal };
  const mergeFrom = list.filter(a => !isRealEmail(a.email));
  return { ok: true, mergeFrom };
}
