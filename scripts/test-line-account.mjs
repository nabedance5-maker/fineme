// lib/line-account.js の判定テスト： node scripts/test-line-account.mjs
import assert from 'node:assert';
import { resolveLineLoginAccount, checkLineLink, lineOnlyEmail } from '../lib/line-account.js';

const LINE = 'Uabc123';
const lineOnly = { id: 'line-acct', email: lineOnlyEmail(LINE) };
const mail = { id: 'mail-acct', email: 'user@example.com' };
const mail2 = { id: 'mail-acct2', email: 'other@example.com' };
const placeholder = { id: 'placeholder', email: 'x@noemail.fineme.invalid' };

// 連携済みメールアカウントがあれば、LINE専用アカウントより優先してそちらに入る
assert.equal(resolveLineLoginAccount([lineOnly, mail], LINE).kind, 'linked');
assert.equal(resolveLineLoginAccount([lineOnly, mail], LINE).account.id, 'mail-acct');
// LINE専用のみ
assert.equal(resolveLineLoginAccount([lineOnly], LINE).kind, 'line_only');
// 未登録
assert.equal(resolveLineLoginAccount([], LINE).kind, 'none');
// 複数の実メールアカウントに連携されていたら止める
assert.equal(resolveLineLoginAccount([mail, mail2], LINE).kind, 'conflict');
// 仮アカウントは実メールとして数えない
assert.equal(resolveLineLoginAccount([placeholder, lineOnly], LINE).kind, 'line_only');

// 連携：他の実メールアカウントのLINEは奪えない
assert.equal(checkLineLink([mail], 'target', LINE).ok, false);
// 連携：LINE専用アカウントとの重複は統合前提で許可
const c = checkLineLink([lineOnly], 'target', LINE);
assert.equal(c.ok, true);
assert.equal(c.mergeFrom[0].id, 'line-acct');
// 連携：自分自身との重複は問題なし
assert.equal(checkLineLink([mail], 'mail-acct', LINE).ok, true);

console.log('test-line-account: all passed');
