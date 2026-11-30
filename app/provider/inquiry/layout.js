// 無料モニターの条件（無料の月数・締切）は日付で切り替わる（lib/monitor-campaign.js）。
// このページは事前に作られた HTML を配るため、1時間ごとに作り直して切り替えの日に古い条件が残らないようにする（2026-11-30）
export const revalidate = 3600;

export default function ProviderInquiryLayout({ children }) {
  return children;
}
