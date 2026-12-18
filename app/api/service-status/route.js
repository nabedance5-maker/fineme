// GET /api/service-status
// 管理画面・ログイン画面のお知らせ帯用。ログインとデータの入口が応答するかだけを返す。
// 障害の最中でもこのAPI自体は動く（DBには触らず、入口へ直接確かめる）。
// 内部の事情は返さない。状態は ok / maintenance の2つだけ（2026-12-18 でお指示）。
export const dynamic = 'force-dynamic';

let cache = { at: 0, status: 'ok' };

async function probe(url, headers) {
  try {
    const r = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch {
    return false;
  }
}

export async function GET() {
  const now = Date.now();
  if (now - cache.at < 60000) {
    return Response.json({ status: cache.status }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let status = 'ok';
  if (base && key) {
    const [auth, data] = await Promise.all([
      probe(`${base}/auth/v1/health`, { apikey: key }),
      probe(`${base}/rest/v1/providers?select=id&limit=1`, { apikey: key, Authorization: `Bearer ${key}` }),
    ]);
    if (!auth || !data) status = 'maintenance';
  }
  cache = { at: now, status };
  return Response.json({ status }, { headers: { 'Cache-Control': 'no-store' } });
}
