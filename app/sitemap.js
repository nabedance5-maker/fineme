export const revalidate = 86400;

import { getSupabase } from '@/lib/supabase';
import { SHOP_GUIDE_BASE, PARTNER_GUIDE_BASE } from '@/lib/biz-guide';
import { getGuides } from '@/lib/biz-guide-store';

const BASE_URL = 'https://www.fineme.me';

const STATIC_PAGES = [
  { url: '/', priority: 1.0, changeFrequency: 'daily' },
  { url: '/search', priority: 0.9, changeFrequency: 'daily' },
  { url: '/diagnosis', priority: 0.9, changeFrequency: 'weekly' },
  { url: '/lp/mirror', priority: 0.9, changeFrequency: 'weekly' },
  { url: '/mirror', priority: 0.8, changeFrequency: 'weekly' },
  { url: '/feature', priority: 0.8, changeFrequency: 'daily' },
  { url: '/provider/join', priority: 0.8, changeFrequency: 'monthly' },
  { url: '/sales-partner', priority: 0.7, changeFrequency: 'monthly' },
  { url: '/ai-support', priority: 0.6, changeFrequency: 'monthly' },
  // 店舗運営者・営業パートナー候補向けのガイド（AI検索で拾われる受け皿・2026-11-02）
  { url: SHOP_GUIDE_BASE, priority: 0.7, changeFrequency: 'weekly' },
  { url: PARTNER_GUIDE_BASE, priority: 0.6, changeFrequency: 'weekly' },
  { url: '/about', priority: 0.6, changeFrequency: 'monthly' },
  { url: '/terms', priority: 0.4, changeFrequency: 'monthly' },
  { url: '/privacy', priority: 0.4, changeFrequency: 'monthly' },
  { url: '/tokusho', priority: 0.4, changeFrequency: 'monthly' },
  // Belle（女性向けトラック）。旧サイトマップに1件も含まれていなかった（2026-10-01発見・修正）
  { url: '/belle', priority: 1.0, changeFrequency: 'daily' },
  { url: '/belle/diagnosis', priority: 0.9, changeFrequency: 'weekly' },
  { url: '/belle/lp/mirror', priority: 0.9, changeFrequency: 'weekly' },
  { url: '/belle/journal', priority: 0.8, changeFrequency: 'daily' },
];

// DBが落ちている間もビルド・再生成を止めない（2026-12-18：Supabase障害中に
// 本番デプロイのビルドが失敗し、紹介パートナー通知の反映が止まった）。
// 取得に失敗・タイムアウトしたら固定ページ分だけのサイトマップを返す。
function withTimeout(promise, ms = 8000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('sitemap db timeout')), ms)),
  ]);
}

export default async function sitemap() {
  const staticUrls = STATIC_PAGES.map(p => ({
    url: `${BASE_URL}${p.url}`,
    lastModified: new Date(),
    priority: p.priority,
    changeFrequency: p.changeFrequency,
  }));

  try {
  const supabase = getSupabase();

  // ガイド記事（固定分＋週1でAIが足した分）
  const [shopGuides, partnerGuides] = await withTimeout(Promise.all([getGuides('shop'), getGuides('partner')]));
  const guideUrls = [
    ...shopGuides.map((a) => ({ url: `${BASE_URL}${SHOP_GUIDE_BASE}/${a.slug}`, lastModified: a.updated ? new Date(a.updated) : new Date(), priority: 0.7, changeFrequency: 'monthly' })),
    ...partnerGuides.map((a) => ({ url: `${BASE_URL}${PARTNER_GUIDE_BASE}/${a.slug}`, lastModified: a.updated ? new Date(a.updated) : new Date(), priority: 0.6, changeFrequency: 'monthly' })),
  ];

  const [providersRes, affiliatesRes, featuresRes] = await withTimeout(Promise.all([
    // providers に status の列は無い（公開は published。2026-12-01 まで毎回エラーで店舗ページがサイトマップに入っていなかった）
    supabase.from('providers').select('slug, updated_at').eq('published', true).or('admin_hidden.eq.false,admin_hidden.is.null'),
    supabase.from('affiliates').select('slug, updated_at').eq('is_active', true),
    // track を含めて取得する（含めないと女性向けBelle記事が/feature/配下の
    // 誤ったURLでサイトマップに登録されてしまう・2026-10-01発見・修正）
    supabase.from('features').select('slug, updated_at, track').eq('status', 'published'),
  ]));

  const providerUrls = (providersRes.data || []).map(p => ({
    url: `${BASE_URL}/provider/${p.slug}`,
    lastModified: p.updated_at ? new Date(p.updated_at) : new Date(),
    priority: 0.8,
    changeFrequency: 'weekly',
  }));

  const affiliateUrls = (affiliatesRes.data || []).map(a => ({
    url: `${BASE_URL}/affiliate/${a.slug}`,
    lastModified: a.updated_at ? new Date(a.updated_at) : new Date(),
    priority: 0.7,
    changeFrequency: 'weekly',
  }));

  const featureUrls = (featuresRes.data || []).map(f => ({
    url: f.track === 'belle' ? `${BASE_URL}/belle/journal/${f.slug}` : `${BASE_URL}/feature/${f.slug}`,
    lastModified: f.updated_at ? new Date(f.updated_at) : new Date(),
    priority: 0.75,
    changeFrequency: 'monthly',
  }));

  return [...staticUrls, ...guideUrls, ...providerUrls, ...affiliateUrls, ...featureUrls];
  } catch (e) {
    console.error('[sitemap] DB取得に失敗、固定ページのみで生成:', e?.message);
    return staticUrls;
  }
}
