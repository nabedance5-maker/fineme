import HomeClient from './HomeClient';

export const metadata = {
  alternates: { canonical: 'https://www.fineme.me' },
};

// 店舗向けの無料モニター告知は日付で条件が切り替わる（lib/monitor-campaign.js）。事前に作った HTML を1時間ごとに作り直す（2026-11-30）
export const revalidate = 3600;

export default function Page() {
  return <HomeClient />;
}
