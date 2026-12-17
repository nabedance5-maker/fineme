import HomeClient from './HomeClient';
import { getAllArticles } from '@/lib/articles';

export const metadata = {
  title: { absolute: 'Fineme（ファインミ）｜AI外見診断・清潔感と垢抜けのロードマップ' },
  description: 'そのまま進むのが怖くなった夜に。自信を再設計する、地図と羅針盤。Me Scan（外見磨きタイプ診断）とFineme Mirror（写真AI外見診断）で、清潔感・垢抜けの最初の一手が分かります。',
  keywords: ['AI外見診断', '外見診断', '清潔感', '垢抜け', '眉毛 整える', '外見改善 順番', 'Me Scan', 'Fineme Mirror'],
  alternates: { canonical: 'https://www.fineme.me' },
};

// 店舗向けの無料モニター告知は日付で条件が切り替わる（lib/monitor-campaign.js）。事前に作った HTML を1時間ごとに作り直す（2026-11-30）
export const revalidate = 3600;

export default async function Page() {
  // Journal記事を初期HTMLに出力する（クローラーがJS実行前でも記事タイトルと
  // 内部リンクを読めるように。従来はクライアント取得のみで見出しだけだった）
  const [fineme, belle] = await Promise.all([getAllArticles('fineme'), getAllArticles('belle')]);
  const pick = (list, track) => (list || []).slice(0, 3).map(a => ({ ...a, _track: track }));
  return <HomeClient initialFinemeArticles={pick(fineme, 'fineme')} initialBelleArticles={pick(belle, 'belle')} />;
}
