// POST /api/provider/import/url/analyze { urls: string[]（1〜3件） }
// 店主が貼った公開URL（公式サイト・掲載ページ）から、店舗基本情報・営業時間・メニューの
// 下書きを抽出して返す（2026-12-11 第3段）。ここでは本番設定に何も書かない。
// 確定は /api/provider/import/url/commit。抽出の実体は lib/store-url-import.js。
// 回数上限：店舗ごとに10分に1回・1日5回。記録は監査ログ（provider_activity_logs）への相乗りで、
// このルートの成功応答が withAudit で route_key='provider/import/url/analyze' として残る分を数える
// （DBスキーマ変更なし。URLが全部読めなかった場合も200で返すため、その分も回数に入る）。
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
import { getSupabase } from '@/lib/supabase';
import { memberAuth } from '@/lib/provider-members';
import { withAudit } from '@/lib/activity-log';
import { normalizeUrl } from '@/lib/safe-fetch';
import { analyzeStoreUrls } from '@/lib/store-url-import';
import { DRAFT_FIELD_KEYS } from '@/lib/url-import-normalize';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });
const ROUTE_KEY = 'provider/import/url/analyze';

async function __POST(request) {
  const a = await memberAuth(request);
  if (!a) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (a.user.fineme_member?.role === 'staff') return Response.json({ error: 'URLからの下書き作成は、オーナーか店長のログインで行ってください' }, { status: 403 });
  const pid = a.provider.id;
  const body = await request.json().catch(() => ({}));
  const urls = [];
  for (const raw of (Array.isArray(body.urls) ? body.urls : []).slice(0, 3)) {
    const u = normalizeUrl(raw);
    if (u && !urls.includes(u.toString())) urls.push(u.toString());
  }
  if (!urls.length) return Response.json({ error: 'お店のページのURLを1つ以上貼ってください（http/https のみ）' }, { status: 400 });

  // 回数上限（監査ログの記録を数える。consultant-web の10分制限と同じ考え方＋1日5回）
  const jstMidnight = new Date(Date.now() + 9 * 3600000);
  jstMidnight.setUTCHours(0, 0, 0, 0);
  const dayStart = new Date(jstMidnight.getTime() - 9 * 3600000).toISOString();
  const { data: logs } = await supabase.from('provider_activity_logs')
    .select('occurred_at').eq('provider_id', pid).eq('route_key', ROUTE_KEY)
    .gte('occurred_at', dayStart).order('occurred_at', { ascending: false }).limit(10);
  const recent = logs || [];
  if (recent.length >= 5) {
    return Response.json({ error: 'URLからの下書き作成は1日に5回までです。明日またお試しいただくか、手入力・CSVの取り込みをご利用ください' }, { status: 429 });
  }
  if (recent[0] && Date.now() - new Date(recent[0].occurred_at).getTime() < 10 * 60000) {
    return Response.json({ error: 'URLからの下書き作成は10分に1回までです。少し待ってからお試しください' }, { status: 429 });
  }

  const result = await analyzeStoreUrls(urls, a.provider.name || 'お店');

  // 確認画面で「今の設定値」と並べるため、現在値と登録済みメニュー名も返す
  const [{ data: prov }, { data: services }] = await Promise.all([
    supabase.from('providers').select([...DRAFT_FIELD_KEYS, 'business_hours', 'main_category'].join(', ')).eq('id', pid).single(),
    supabase.from('provider_services').select('name').eq('provider_id', pid).limit(500),
  ]);
  const current = {};
  for (const key of DRAFT_FIELD_KEYS) current[key] = prov?.[key] ?? null;
  current.business_hours = prov?.business_hours || {};
  current.main_category = prov?.main_category || null;

  return Response.json({
    ...result,
    current,
    existing_service_names: (services || []).map(s => s.name),
  });
}

export const POST = withAudit(__POST);
