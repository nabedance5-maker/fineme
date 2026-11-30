// あなたのお店への提案（2026-11-30 初回利用評価 A-3）。
// 全部の設定を一律にやらせず、初期設定のウィザードは「公開と予約受付に要る最小限」まで。それ以外（ウィザードの「公開後にやること」など）は、
// お店の状態がその設定に合う段階になったら、理由を一言添えて1件ずつ出す。
//  - 材料はシステムの中の数字だけ（お客様の人数・最近の予約の件数・設定が済んでいるか・はじめの質問の答え）。お客様の個人情報は使わない
//  - 提案に留め、設定は勝手に変えない。押すとウィザードのその手順か、設定画面が開く
//  - 「今はやらない」は二度と出さない。「あとで」は SNOOZE_DAYS 日後まで出さない。状態が満たされたら（設定が済んだら）自然に消える
// 候補と条件はここで決める（AIに毎回考えさせない：理由の数字を正確に出すため・費用と待ち時間をかけないため）。
// 画面は app/provider/dashboard/StoreSuggestion.js、API は /api/provider/suggestions。

export const SNOOZE_DAYS = 14;

// m：数字（status＝lib/setup-status.js の status、answers＝はじめの質問の答え、resv30＝直近30日に入った予約、visited30＝直近30日の来店済み、
//    ageDays＝お店を登録してからの日数、reviewUrl＝クチコミのURLがあるか、canUse(feature)）
export const SUGGESTIONS = [
  {
    key: 'line',
    feature: 'line_channel',
    test: m => !m.status.line && (m.status.customers >= 30 || (m.status.customers >= 10 && (m.answers?.operations || []).includes('line'))),
    text: m => `お客様が${m.status.customers}人になりました。お店のLINEをつなぐと、予約の確認や、しばらく来ていない方への声かけが、お店の名前で自動で届きます`,
    cta: 'LINEをつなぐ', wizard: 'line', tab: 'line-channel',
  },
  {
    key: 'customers',
    test: m => m.status.customers < 5 && (m.resv30 >= 3 || m.ageDays >= 7),
    text: m => m.resv30 >= 3
      ? `この30日に届いた予約が${m.resv30}件あります（キャンセル・お断りを除く）。前のサービスやエクセルのお客様の一覧を取り込むと、昔からのお客様もカルテと声かけの対象になります`
      : '前のサービスやエクセルにお客様の一覧があれば、取り込むと、その日からカルテ・来店の記録・声かけが使えます',
    cta: 'お客様の一覧を取り込む', wizard: 'customers', tab: 'data',
  },
  {
    key: 'packages',
    feature: 'customer_packages',
    test: m => m.status.packages === 0 && (m.visited30 >= 8 || ((m.answers?.operations || []).some(o => o === 'tickets' || o === 'monthly') && m.status.customers >= 5)),
    text: m => m.visited30 >= 8
      ? `この30日で来店が${m.visited30}件ありました。回数券を作ると、次の来店の約束になり、残り回数も来店のたびに自動で減ります`
      : '回数券・コースを作ると、次の来店の約束になり、残り回数も来店のたびに自動で減ります',
    cta: '回数券を作る', wizard: 'packages', tab: 'packages',
  },
  {
    key: 'payments',
    feature: 'payment_mediation',
    test: m => !m.status.payments && m.status.packages > 0,
    text: m => `回数券・コースが${m.status.packages}種類あります。カード決済の受け取りを設定すると、お客様がその場やオンラインでカードで買えるようになります`,
    cta: 'カード決済を設定する', wizard: 'payments', tab: 'packages',
  },
  {
    key: 'reviews',
    feature: 'review_request',
    test: m => !m.reviewUrl && m.visited30 >= 10,
    text: m => `この30日で来店が${m.visited30}件ありました。GoogleクチコミのURLを入れておくと、来店の1〜2日後にクチコミのお願いが自動で届きます`,
    cta: 'クチコミの依頼を設定する', tab: 'reviews',
  },
];

// 出す提案を1件選ぶ（state＝provider_onboarding.suggestion_state）
export function pickSuggestion(m, state = {}, now = Date.now()) {
  for (const s of SUGGESTIONS) {
    if (s.feature && !m.canUse(s.feature)) continue;
    const st = state?.[s.key];
    if (st?.dismissed_at) continue;
    if (st?.snooze_until && new Date(st.snooze_until).getTime() > now) continue;
    if (!s.test(m)) continue;
    return { key: s.key, text: s.text(m), cta: s.cta, wizard: s.wizard || null, tab: s.tab || null };
  }
  return null;
}

export const SUGGESTION_KEYS = SUGGESTIONS.map(s => s.key);
