import { getSupabase } from './supabase';

// DB障害時に静的生成が長く止まってビルドが落ちないよう、取得に上限を付ける
// （2026-12-18：Supabase障害中に本番デプロイのビルドが失敗した）。
function withTimeout(promise, ms = 6000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('articles db timeout')), ms)),
  ]);
}

// track を必ず指定する。省略時は男性トラック。
// 指定しないと Belle 記事（track='belle'）が男性ユーザーの New Me Map に混ざる。
export async function getAllArticles(track = 'fineme') {
  try {
    const { data, error } = await withTimeout(getSupabase()
      .from('features')
      .select('id, slug, title, description, summary, category, thumbnail, reading_time, status, published_at, updated_at')
      .eq('status', 'published')
      .eq('track', track)
      .order('published_at', { ascending: false }));
    if (error) return [];
    return data || [];
  } catch { return []; }
}

export async function getArticle(slug) {
  try {
    const { data, error } = await withTimeout(getSupabase()
      .from('features')
      .select('*')
      .eq('slug', slug)
      .eq('status', 'published')
      .single());
    if (error) return null;
    return data || null;
  } catch { return null; }
}
