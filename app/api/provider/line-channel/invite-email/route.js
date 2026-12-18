// GET/POST /api/provider/line-channel/invite-email → LINE連携案内メールの一斉送信（2026-12-18）
// ステップ2（お客様用QR）の箇所から、店主がURLをコピーして配信画面に貼る手作業をなくす。
// 宛先はサーバー側で自動で絞る：この店舗とつながっているお客様のうち、お店のLINEと未連携で、
// 実在のメールアドレスがあり、配信停止しておらず、直近7日以内に同じ案内を受け取っていない方だけ。
// 送信は既存の一斉配信（provider_broadcasts＋deliverBroadcast）に乗せ、配信履歴に残す。
export const dynamic = 'force-dynamic';
export const maxDuration = 300;
import { getSupabase} from '@/lib/supabase';
import { withAudit} from '@/lib/activity-log';
import { memberAuth} from '@/lib/provider-members';
import { planLockedResponse} from '@/lib/plan-features';
import { providerCustomerIds, deliverBroadcast, extractLinks, MAX_RECIPIENTS} from '@/lib/broadcast';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p];}});
export const SEGMENT_LABEL = 'LINE連携案内（LINE未連携のお客様）';
const RECENT_DAYS = 7;

async function authProvider(request) {
const a = await memberAuth(request);
if (!a) return { res: Response.json({ error: 'Unauthorized'}, { status: 401})};
const { data: p} = await supabase.from('providers').select('id, name, slug, plan').eq('id', a.provider.id).single();
if (!p) return { res: Response.json({ error: 'Unauthorized'}, { status: 401})};
const locked = planLockedResponse(p, 'line_channel');
if (locked) return { res: locked};
// ステップ1（トークン確認済み＋LIFF ID）が終わっていない店には出さない（QRと同じ条件）
const { data: ch} = await supabase.from('provider_line_channels').select('verified_at, liff_id').eq('provider_id', p.id).maybeSingle();
if (!ch?.verified_at ||!ch?.liff_id) return { res: Response.json({ error: 'ステップ1の設定が終わると使えます', code: 'step1_incomplete'}, { status: 409})};
return { provider: p, user: a.user};
}

async function emailMap() {
const map = new Map();
for (let page = 1; page <= 20; page++) {
const { data, error} = await supabase.auth.admin.listUsers({ page, perPage: 1000});
if (error ||!data?.users?.length) break;
data.users.forEach(u => { if (u.email &&!u.email.endsWith('@line.fineme.me')) map.set(u.id, u.email);});
if (data.users.length < 1000) break;
}
return map;
}

async function computeTargets(provider) {
const [customers, { data: links}, { data: optouts}, emails] = await Promise.all([
providerCustomerIds(supabase, provider),
supabase.from('provider_customer_line_links').select('user_id, store_line_user_id').eq('provider_id', provider.id).limit(10000),
supabase.from('provider_broadcast_optouts').select('user_id').eq('provider_id', provider.id),
emailMap(),
]);
const linked = new Set((links || []).filter(l => l.store_line_user_id).map(l => l.user_id));
const optout = new Set((optouts || []).map(o => o.user_id));

// 直近7日以内に同じ案内を送ったお客様は外す（二重送信防止）
const since = new Date(Date.now() - RECENT_DAYS * 86400000).toISOString();
const { data: recent} = await supabase.from('provider_broadcasts').select('id')
.eq('provider_id', provider.id).eq('segment_label', SEGMENT_LABEL).gte('created_at', since).limit(50);
const recentIds = new Set();
if (recent?.length) {
const { data: rec} = await supabase.from('provider_broadcast_recipients').select('user_id')
.in('broadcast_id', recent.map(r => r.id)).eq('status', 'sent').limit(50000);
(rec || []).forEach(r => r.user_id && recentIds.add(r.user_id));
}

const ids = [];
let excludedRecent = 0;
customers.forEach(id => {
if (linked.has(id) || optout.has(id) ||!emails.has(id)) return;
if (recentIds.has(id)) { excludedRecent++; return;}
ids.push(id);
});
return { ids: ids.slice(0, MAX_RECIPIENTS), excludedRecent, total: ids.length};
}

function draft(provider) {
const url = `https://www.fineme.me/l/${provider.slug}`;
return {
subject: `LINE連携のお願い`,
body_text: [
'いつもご利用ありがとうございます。',
`${provider.name}です。`,
'',
'予約の確認や次回のお知らせを、お店のLINEからお送りできるようになりました。',
'下のリンクを開いてFinemeにログインしていただくと（はじめての方は登録から）、連携が終わります。',
'',
url,
'',
'連携が終わると、ご予約の確認やお知らせがLINEで届くようになります。',
'お手すきの際に、よろしくお願いいたします。',
].join('\n'),
url,
};
}

export async function GET(request) {
const a = await authProvider(request);
if (a.res) return a.res;
const t = await computeTargets(a.provider);
return Response.json({
target_count: t.ids.length,
excluded_recent: t.excludedRecent,
recent_days: RECENT_DAYS,
...draft(a.provider),
});
}

async function __POST(request) {
const a = await authProvider(request);
if (a.res) return a.res;
const b = await request.json().catch(() => ({}));
const subject = String(b.subject || '').trim().slice(0, 120);
const body = String(b.body_text || '').trim();
if (!subject) return Response.json({ error: '件名を入れてください'}, { status: 400});
if (!body) return Response.json({ error: '本文を入れてください'}, { status: 400});
if (body.length > 4000) return Response.json({ error: '本文は4,000文字以内にしてください'}, { status: 400});

// 宛先は送信時にもサーバー側で再計算する（画面表示後に連携・配信停止した方へ送らない）
const t = await computeTargets(a.provider);
if (!t.ids.length) return Response.json({ error: '送る相手がいません（LINE未連携でメールアドレスがあるお客様がいないか、直近で案内済みです）'}, { status: 400});

const { data: row, error} = await supabase.from('provider_broadcasts').insert({
provider_id: a.provider.id, channel: 'email', subject, body_text: body,
segment_label: SEGMENT_LABEL, user_ids: t.ids, links: extractLinks(body),
status: 'sending', scheduled_at: new Date().toISOString(), started_at: new Date().toISOString(),
created_by: a.user.fineme_member?.name || 'オーナー', target_count: t.ids.length,
}).select().single();
if (error) return Response.json({ error: '保存できませんでした'}, { status: 500});
try {
const r = await deliverBroadcast(supabase, row);
return Response.json({ ok: true, id: row.id, excluded_recent: t.excludedRecent,...r});
} catch (e) {
console.error('[line-invite-email]', e?.message);
await supabase.from('provider_broadcasts').update({ status: 'failed'}).eq('id', row.id);
return Response.json({ error: '送信できませんでした。時間をおいてもう一度お試しください'}, { status: 500});
}
}
export const POST = withAudit(__POST);
