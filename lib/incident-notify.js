// 障害時の店舗通知（2026-12-18 でお指示）。
// ログイン・データの入口が止まった時、登録店舗へメールで知らせ、復旧時にも知らせる。
// ただし店舗への一時停止の知らせは、downが20分以上続いた場合だけ送る
// （2026-12-18 でお指示：検知時はまず自動再起動を試すため、再起動で戻る障害では
// 店舗へ知らせない）。初回検知の時刻は内部マーカー（店舗には届かない内部宛メール）
// として送信履歴に記録し、その時刻から20分経っても止まっていたら店舗へ送る。
//
// 設計上の制約：障害の最中はDB（Supabase）から店舗の宛先も送信履歴も読めない。
// そのため宛先は、平常時にResendの連絡先（Audience）へ同期しておき、
// 「もう知らせたか」はResendの送信履歴（件名と日時）で判定する。どちらもDBの外にある。
//
// 対外説明は「サイトのセキュリティチェックのため一時停止中」で統一し、
// 内部の事情（基盤名・原因）は店舗向け文面に入れない（2026-12-14 でお指示）。

export const INCIDENT_SUBJECT = '【Fineme】一時停止のお知らせ';
export const RECOVERY_SUBJECT = '【Fineme】復旧のお知らせ';
// 内部マーカー：店舗向けではない。初回down検知と、その障害の終了を送信履歴に残すためだけに、
// 内部アドレス宛に送る（店舗の連絡先には送らない）。
export const DOWN_MARKER_SUBJECT = '【Fineme内部】障害検知マーカー（店舗向けではありません）';
export const CLEAR_MARKER_SUBJECT = '【Fineme内部】障害終了マーカー（店舗向けではありません）';
const AUDIENCE_NAME = 'Fineme登録店舗（障害通知用）';
const FROM = 'Fineme <noreply@fineme.me>';
const RESEND_API = 'https://api.resend.com';

// 同じ種類の知らせを繰り返さない間隔。障害が長引いた場合だけ、1日おきに改めて知らせる。
const RENOTIFY_MS = 24 * 3600 * 1000;
// 復旧の知らせは、直近48時間以内に一時停止を知らせていた場合だけ送る
const RECOVERY_WINDOW_MS = 48 * 3600 * 1000;
// 店舗へ一時停止を知らせるのは、初回down検知から20分以上止まり続けた場合だけ。
// 監視は10分ごとなので、初回検知→10分後（まだ送らない）→20分後（送る）が通常の流れ。
export const DOWN_NOTIFY_DELAY_MS = 20 * 60 * 1000;
// 検知マーカーの鮮度。これより古いマーカーは「前回の障害の残り」とみなして使わない
// （復旧を観測できなかった場合に、次の障害で即座に店舗へ送ってしまう誤判定を防ぐ。
// downが続いていれば20分時点で店舗へ送れているはずで、60分を超えて未通知なのは
// 監視の欠落か送信失敗なので、安全側に倒して検知をやり直す）。
const MARKER_STALE_MS = 60 * 60 * 1000;

export function incidentEmailText() {
return [
'店舗様各位',
'',
'現在、サイトのセキュリティチェックのため一時停止中です。',
'ログインや予約の受付ができない場合があります。',
'',
'ご迷惑をおかけし、申し訳ございません。',
'復旧次第、改めてメールでお知らせいたします。',
'',
'Fineme運営',
].join('\n');
}

export function recoveryEmailText() {
return [
'店舗様各位',
'',
'一時停止しておりましたFinemeは、復旧いたしました。',
'通常どおりご利用いただけます。',
'',
'ご迷惑をおかけし、申し訳ございませんでした。',
'',
'Fineme運営',
].join('\n');
}

// 送信履歴から、次に何をすべきかを決める（純関数・テスト対象）。
// history: [{ subject, created_at}]（新しい順でも古い順でもよい）
// down: いま止まっているか
// 返り値: 'incident'（店舗へ一時停止） | 'recovery'（店舗へ復旧）
//         | 'marker'（内部マーカー記録） | 'clear'（内部終了マーカー記録） | null
export function decideNotice(history, down, now = Date.now()) {
const times = (subject) => (history || [])
.filter(e => e && e.subject === subject)
.map(e => Date.parse(e.created_at))
.filter(t => Number.isFinite(t));
const lastIncident = Math.max(0,...times(INCIDENT_SUBJECT));
const lastRecovery = Math.max(0,...times(RECOVERY_SUBJECT));
const lastMarker = Math.max(0,...times(DOWN_MARKER_SUBJECT));
const lastClear = Math.max(0,...times(CLEAR_MARKER_SUBJECT));

// 店舗へ一時停止を知らせ済みで、まだ復旧も終了も知らせていない障害が続いているか
const episodeOpen = lastIncident > lastRecovery && lastIncident > lastClear;
// いまの障害の検知マーカーとして使えるか（前回の障害の残りや古すぎるものは使わない）
const markerActive = lastMarker > lastClear && lastMarker > lastRecovery
&& lastMarker > lastIncident && now - lastMarker <= MARKER_STALE_MS;

if (down) {
if (episodeOpen) {
// 障害が続いている間は24時間おきにだけ改めて知らせる
return now - lastIncident >= RENOTIFY_MS ? 'incident' : null;
}
// 店舗へはまだ知らせていない。初回検知をマーカーに記録し、
// 20分以上止まり続けた場合だけ店舗へ知らせる
if (!markerActive) return 'marker';
return now - lastMarker >= DOWN_NOTIFY_DELAY_MS ? 'incident' : null;
}
// 復旧：直近に一時停止を知らせていて、まだ復旧を知らせていない場合だけ店舗へ知らせる。
// 48時間を過ぎていたら復旧メールは送らず、終了マーカーだけ記録して障害を閉じる
// （閉じないと、次の障害で24時間経過とみなされ、20分の猶予なしに即通知してしまう）。
if (episodeOpen) return now - lastIncident <= RECOVERY_WINDOW_MS ? 'recovery' : 'clear';
// マーカーだけで店舗未通知のまま戻った場合は、復旧メールも送らない。
// 終了マーカーを記録して、次の障害で古いマーカーを誤って使わないようにする。
if (markerActive) return 'clear';
return null;
}

async function resend(path, { method = 'GET', body} = {}, fetchImpl = fetch) {
const key = process.env.RESEND_API_KEY;
if (!key) throw new Error('RESEND_API_KEY が未設定');
const r = await fetchImpl(`${RESEND_API}${path}`, {
method,
headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json'},
body: body? JSON.stringify(body): undefined,
signal: AbortSignal.timeout(15000),
});
const data = await r.json().catch(() => ({}));
if (!r.ok) throw new Error(`Resend ${method} ${path} ${r.status}: ${JSON.stringify(data).slice(0, 200)}`);
return data;
}

// 障害通知用の連絡先一覧（Audience）を用意する。無ければ作る。
async function ensureAudience(fetchImpl) {
const list = await resend('/audiences', {}, fetchImpl);
const found = (list.data || []).find(a => a.name === AUDIENCE_NAME);
if (found) return found.id;
const created = await resend('/audiences', { method: 'POST', body: { name: AUDIENCE_NAME}}, fetchImpl);
return created.id;
}

async function listContacts(audienceId, fetchImpl) {
const data = await resend(`/audiences/${audienceId}/contacts`, {}, fetchImpl);
return data.data || [];
}

const validEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || '').trim())
&&!/@demo\.fineme\.me$/i.test(String(e).trim());

// 平常時に、登録店舗の通知先をResendの連絡先へ同期する。
// 障害が起きてからではDBから宛先を読めないため、ここが生命線。
// providers: [{ email, notify_emails}]（status=active の店舗）
export async function syncProviderContacts(providers, fetchImpl = fetch) {
const wanted = new Set();
for (const p of providers || []) {
const list = (p?.notify_emails || []).filter(Boolean);
(list.length? list: [p?.email]).forEach(e => {
if (validEmail(e)) wanted.add(String(e).trim().toLowerCase());
});
}
// 店舗が1件も取れていない時は、連絡先を空にしない（取得失敗と区別できないため）
if (!wanted.size) return { synced: 0, skipped: 'no-providers'};

const audienceId = await ensureAudience(fetchImpl);
const contacts = await listContacts(audienceId, fetchImpl);
const existing = new Map(contacts.map(c => [String(c.email).toLowerCase(), c]));

let added = 0, removed = 0;
for (const email of wanted) {
if (existing.has(email)) continue;
await resend(`/audiences/${audienceId}/contacts`, {
method: 'POST',
body: { email, unsubscribed: false},
}, fetchImpl);
added++;
}
for (const [email, contact] of existing) {
if (wanted.has(email)) continue;
await resend(`/audiences/${audienceId}/contacts/${contact.id}`, { method: 'DELETE'}, fetchImpl);
removed++;
}
return { synced: wanted.size, added, removed};
}

// Resendの送信履歴（直近分）から、一時停止／復旧の知らせと内部マーカーの履歴だけを取り出す
async function noticeHistory(fetchImpl) {
const data = await resend('/emails?limit=100', {}, fetchImpl);
const subjects = [INCIDENT_SUBJECT, RECOVERY_SUBJECT, DOWN_MARKER_SUBJECT, CLEAR_MARKER_SUBJECT];
return (data.data || []).filter(e => subjects.includes(e.subject));
}

// 内部マーカーを記録する。店舗には届かないよう、内部アドレス宛にだけ送る。
// 送信履歴に件名と日時が残ることが目的で、本文は内部向けの説明のみ。
async function recordMarker(kind, fetchImpl) {
const to = process.env.OWNER_EMAIL || process.env.ADMIN_EMAIL || 'contact@fineme.me';
const subject = kind === 'marker' ? DOWN_MARKER_SUBJECT : CLEAR_MARKER_SUBJECT;
const text = kind === 'marker'
? 'ログイン・データの入口の停止を検知しました。店舗への一時停止の知らせは、20分以上続いた場合だけ送ります（このメールは内部記録用で、店舗には送っていません）。'
: '検知していた停止は終了しました（このメールは内部記録用で、店舗には送っていません）。';
await resend('/emails', { method: 'POST', body: { from: FROM, to: [to], subject, text } }, fetchImpl);
return { sent: 1, kind, internal: true };
}

// 障害／復旧の知らせを、同期済みの店舗連絡先へ送る。
// 送るかどうかは送信履歴で判定するため、10分ごとの監視から毎回呼んでよい。
// 履歴が読めない時は送らない（10分ごとに送り続ける事故を防ぐ。次回に再試行される）。
// down は基盤側の公式ステータスではなく、Fineme自身がログイン・データの入口へ
// 実接続して確かめた結果であること（2026-12-18 でお指摘：公式が修正展開完了と
// 言ってもFineme側はタイムアウトが続いていた）。復旧の知らせは、confirmHealthy が
// 渡された場合、その再確認でも実接続が通った時だけ送る（断続的な障害で
// 「復旧しました」と早まって知らせないため）。
export async function notifyProvidersOfIncident(down, fetchImpl = fetch, confirmHealthy = null) {
if (!process.env.RESEND_API_KEY) return { sent: 0, skipped: 'no-resend-key'};
const history = await noticeHistory(fetchImpl);
const kind = decideNotice(history, down);
if (!kind) return { sent: 0, skipped: 'already-notified'};
// 復旧の知らせも終了マーカーも、再確認でも実接続が通った時だけ確定する
// （断続的な障害で「復旧しました」と早まったり、20分の計測を無駄にリセットしたりしないため）
if ((kind === 'recovery' || kind === 'clear') && confirmHealthy && !(await confirmHealthy())) {
return { sent: 0, skipped: 'recovery-unconfirmed', kind };
}
if (kind === 'marker' || kind === 'clear') return recordMarker(kind, fetchImpl);

const audienceId = await ensureAudience(fetchImpl);
const contacts = (await listContacts(audienceId, fetchImpl))
.filter(c =>!c.unsubscribed && validEmail(c.email));
if (!contacts.length) return { sent: 0, skipped: 'no-contacts', kind};

const subject = kind === 'incident'? INCIDENT_SUBJECT: RECOVERY_SUBJECT;
const text = kind === 'incident'? incidentEmailText(): recoveryEmailText();
let sent = 0;
const errors = [];
for (const c of contacts) {
try {
await resend('/emails', { method: 'POST', body: { from: FROM, to: [c.email], subject, text}}, fetchImpl);
sent++;
} catch (e) {
errors.push(`${c.email}: ${e.message}`);
}
}
return { sent, kind, errors};
}
