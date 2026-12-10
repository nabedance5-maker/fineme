// 無料モニター店舗の募集。導入事例をつくるため5店限定で募集する。
//   - 第1期（2026-11-16〜2026-12-15）：プレミアムプランを3か月無料（2026-11-25 渡邉判断で11/30から延長・全国一律。2026-11-26 渡邉判断でBからCに変更）
//   - 第2期（2026-12-16〜2026-12-31）：プレミアムプランを1か月無料（2026-11-30 渡邉判断で切り替え）
// 募集を終える・延ばす・条件を変える時はここだけ直せばよい：
//   - enabled を false にすると、/provider/join・トップページ・申込ページ・提案ページの告知がすべて消える
//   - PHASES の until（日本時間のその日の23:59:59まで）ごとに、無料の月数と締切の表示が切り替わる。最後の until を過ぎると告知が消える
//   - legacyWording：第1期の表記（「12月15日締切」）を締切まで変えずに残すための印。第2期からは「募集は12月31日まで」の形に統一（無料期間の終わりと読み違えないように）
// 応募は掲載相談フォーム（/provider/inquiry?plan=monitor）で受ける（2026-11-16 Googleフォームから切り替え）。
// 営業パートナーの紹介コード（?ref= / クッキー）がそのまま引き継がれ、アカウント作成時にお店の紹介者になる
// ＝モニター後に有料になった時の紹介報酬が自動で紐づく。
// 無料の月数は「応募した日」の期の月数（第1期に応募して12/16以降に受け入れたお店も3か月）。monitorMonthsFor を使う
const PHASES = [
  { until: '2026-12-15', months: 3, legacyWording: true },
  { until: '2026-12-31', months: 1, legacyWording: false },
];

const endOf = (ymd) => new Date(`${ymd}T23:59:59+09:00`).getTime();

// その時点で募集中の期（募集が終わっていれば最後の期）
export function monitorPhase(now = new Date()) {
  const t = new Date(now).getTime();
  return PHASES.find((p) => t <= endOf(p.until)) || PHASES[PHASES.length - 1];
}

// 応募した日（不明なら今）の期の、無料の月数
export function monitorMonthsFor(appliedAt) {
  const d = appliedAt ? new Date(appliedAt) : new Date();
  return monitorPhase(Number.isNaN(d.getTime()) ? new Date() : d).months;
}

export const MONITOR_CAMPAIGN = {
  enabled: true,
  slots: 5,
  // deadline・months は今の期のもの（参照した時点の日付で決まる）
  get deadline() { return monitorPhase().until; }, // 日本時間（その日の23:59:59まで）
  get months() { return monitorPhase().months; },
  planKey: 'C', // モニター中に使えるプラン（providers.plan に入る値）
  planLabel: 'プレミアム', // planKey と同じプランの lib/provider-plans.js の label（料金はそちらから読む）
  applyPath: '/provider/inquiry?plan=monitor',
};

// 無料のリピート診断（Googleフォーム）。モニター募集とは別に出し続けられるよう、独立して切り替える
// 2026-12-10 ユーザー判断で表示を停止：サイト上で診断が完結せず Googleフォームへの誘導のみで、信頼を損なうため。
// フォーム自体は残置（URLを知る人からの回答は引き続き受け付け、毎朝の回答チェック対象）。
export const REPEAT_CHECK = {
  enabled: false,
  formUrl: 'https://docs.google.com/forms/d/e/1FAIpQLSesgOj-eriMnGoQu8EehSjmqZl_u3NUX9i2w7DY9aYJv-9bBQ/viewform',
};

export function isMonitorOpen(now = new Date()) {
  if (!MONITOR_CAMPAIGN.enabled) return false;
  return now.getTime() <= endOf(PHASES[PHASES.length - 1].until);
}

// 「2026年12月15日」の形（withYear=false なら「12月15日」）
export function monitorDeadlineLabel(withYear = true) {
  const [y, m, d] = monitorPhase().until.split('-').map(Number);
  return withYear ? `${y}年${m}月${d}日` : `${m}月${d}日`;
}

// 告知の短い締切表記。第1期は今までどおり「〜締切」、第2期からは「募集は〜まで」
export function monitorDeadlineShort(withYear = true) {
  const label = monitorDeadlineLabel(withYear);
  return monitorPhase().legacyWording ? `${label}締切` : `募集は${label}まで`;
}
