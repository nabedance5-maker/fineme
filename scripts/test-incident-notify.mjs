// 障害時の店舗通知の判定（lib/incident-notify.js の decideNotice）の単体テスト。
// 店舗への一時停止メールは down が20分以上続いた場合だけ送り、
// マーカーだけで戻った場合は復旧メールも送らないことを確かめる。
//
// 実行：node scripts/test-incident-notify.mjs
import assert from 'node:assert/strict';
import {
  decideNotice,
  notifyProvidersOfIncident,
  INCIDENT_SUBJECT,
  RECOVERY_SUBJECT,
  DOWN_MARKER_SUBJECT,
  CLEAR_MARKER_SUBJECT,
} from '../lib/incident-notify.js';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const T0 = Date.parse('2026-12-18T00:00:00Z');
const at = (subject, offsetMs) => ({ subject, created_at: new Date(T0 + offsetMs).toISOString() });

let passed = 0;
const check = (name, actual, expected) => {
  assert.equal(actual, expected, name);
  passed++;
  console.log(`ok - ${name}`);
};

// 初回down検知：店舗へは送らず、内部マーカーだけ記録する
check('初回downはマーカーのみ', decideNotice([], true, T0), 'marker');
// 10分後もまだdown：20分未満なので店舗へ送らない
check('down10分では送らない', decideNotice([at(DOWN_MARKER_SUBJECT, 0)], true, T0 + 10 * MIN), null);
// 20分後もdown：店舗へ一時停止を知らせる
check('down20分で店舗へ通知', decideNotice([at(DOWN_MARKER_SUBJECT, 0)], true, T0 + 20 * MIN), 'incident');
// 店舗へ知らせ済みでdown継続：24時間までは再送しない
check('通知済みdown継続は再送しない',
  decideNotice([at(DOWN_MARKER_SUBJECT, 0), at(INCIDENT_SUBJECT, 20 * MIN)], true, T0 + 2 * HOUR), null);
// 24時間おきの再通知は維持
check('24時間で再通知',
  decideNotice([at(DOWN_MARKER_SUBJECT, 0), at(INCIDENT_SUBJECT, 20 * MIN)], true, T0 + 20 * MIN + 24 * HOUR), 'incident');

// マーカーだけで店舗未通知のまま復旧：復旧メールは送らず、終了マーカーだけ記録する
check('未通知のまま復旧は終了マーカーのみ', decideNotice([at(DOWN_MARKER_SUBJECT, 0)], false, T0 + 10 * MIN), 'clear');
// 終了マーカー記録後は平常時は何もしない
check('終了後は平常時は何もしない',
  decideNotice([at(DOWN_MARKER_SUBJECT, 0), at(CLEAR_MARKER_SUBJECT, 10 * MIN)], false, T0 + 20 * MIN), null);
// 次の障害では古いマーカーを使わず、検知からやり直す（即通知しない）
check('次の障害はマーカーからやり直し',
  decideNotice([at(DOWN_MARKER_SUBJECT, 0), at(CLEAR_MARKER_SUBJECT, 10 * MIN)], true, T0 + 30 * MIN), 'marker');

// 店舗へ知らせた障害が復旧：復旧メールを送る（48時間以内）
check('通知済み障害の復旧は復旧メール',
  decideNotice([at(DOWN_MARKER_SUBJECT, 0), at(INCIDENT_SUBJECT, 20 * MIN)], false, T0 + 3 * HOUR), 'recovery');
// 復旧メール送信後は平常時は何もしない
check('復旧通知後は平常時は何もしない',
  decideNotice([at(INCIDENT_SUBJECT, 20 * MIN), at(RECOVERY_SUBJECT, 3 * HOUR)], false, T0 + 4 * HOUR), null);
// 復旧後に新しい障害：マーカーからやり直し、20分の猶予がある
check('復旧後の新しい障害はマーカーから',
  decideNotice([at(INCIDENT_SUBJECT, 20 * MIN), at(RECOVERY_SUBJECT, 3 * HOUR)], true, T0 + 4 * HOUR), 'marker');

// 一時停止の知らせから48時間超で復旧：復旧メールは送らず終了マーカーで閉じる
check('48時間超の復旧は終了マーカーのみ',
  decideNotice([at(INCIDENT_SUBJECT, 0)], false, T0 + 49 * HOUR), 'clear');
// 終了マーカーで閉じた後の障害は、24時間経過扱いで即通知せずマーカーからやり直す
check('閉じた後の障害は即通知しない',
  decideNotice([at(INCIDENT_SUBJECT, 0), at(CLEAR_MARKER_SUBJECT, 49 * HOUR)], true, T0 + 50 * HOUR), 'marker');

// 復旧を観測できず古くなったマーカー（60分超）は使わず、検知をやり直す
check('古いマーカーは使わない', decideNotice([at(DOWN_MARKER_SUBJECT, 0)], true, T0 + 61 * MIN), 'marker');
// 古いマーカーだけの平常時は、終了マーカーも送らない
check('古いマーカーの平常時は何もしない', decideNotice([at(DOWN_MARKER_SUBJECT, 0)], false, T0 + 61 * MIN), null);

// 履歴が空・平常時は何もしない
check('平常時は何もしない', decideNotice([], false, T0), null);


// --- notifyProvidersOfIncident：マーカーは内部宛のみ、店舗メールは20分継続後だけ ---
process.env.RESEND_API_KEY = 'test-key';
process.env.OWNER_EMAIL = 'owner@example.com';
let history = [];
let sentMails = [];
const fakeFetch = async (url, init = {}) => {
  const path = String(url).replace('https://api.resend.com', '');
  const reply = (data) => ({ ok: true, json: async () => data });
  if (path.startsWith('/emails?')) return reply({ data: history });
  if (path === '/emails' && init.method === 'POST') {
    sentMails.push(JSON.parse(init.body));
    return reply({ id: 'test' });
  }
  if (path === '/audiences') return reply({ data: [{ id: 'aud1', name: 'Fineme登録店舗（障害通知用）' }] });
  if (path === '/audiences/aud1/contacts') return reply({ data: [{ email: 'store@example.com', unsubscribed: false }] });
  throw new Error(`unexpected fetch: ${path}`);
};
const ago = (subject, ms) => ({ subject, created_at: new Date(Date.now() - ms).toISOString() });
const run = async (name, hist, down, confirmHealthy, expectKind, expectTo) => {
  history = hist; sentMails = [];
  const r = await notifyProvidersOfIncident(down, fakeFetch, confirmHealthy);
  assert.equal(r.kind ?? null, expectKind, name);
  assert.deepEqual(sentMails.map(m => m.to), expectTo, name);
  passed++; console.log(`ok - ${name}`);
};

await run('初回downは内部マーカーのみ（店舗に届かない）', [], true, null, 'marker', [['owner@example.com']]);
await run('down10分では何も送らない', [ago(DOWN_MARKER_SUBJECT, 10 * MIN)], true, null, null, []);
await run('down20分で店舗へ一時停止メール', [ago(DOWN_MARKER_SUBJECT, 20 * MIN)], true, null, 'incident', [['store@example.com']]);
await run('未通知のまま復旧は内部終了マーカーのみ', [ago(DOWN_MARKER_SUBJECT, 10 * MIN)], false, async () => true, 'clear', [['owner@example.com']]);
await run('復旧再確認NGなら終了マーカーも送らない', [ago(DOWN_MARKER_SUBJECT, 10 * MIN)], false, async () => false, 'clear', []);
await run('通知済み障害の復旧は店舗へ復旧メール', [ago(INCIDENT_SUBJECT, HOUR)], false, async () => true, 'recovery', [['store@example.com']]);

console.log(`\n${passed} tests passed`);
