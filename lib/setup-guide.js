// 初期設定ガイド（2026-11-26 渡邉要望：「導入してすぐの初期設定が一番面倒。パッパッパッとこれをやりましょうと案内して、
// いつでもスキップしてすぐ作業に入れるように」）。
// 終わったかどうかは、お店の実データ（メニューの件数・営業時間・顧客の件数など）から毎回判定する。チェックを手で付けさせない。
// どの手順を出すかは、はじめの質問（lib/onboarding.js）の答えで決める。答えていなければ、どのお店にも要る手順だけ。
// 画面は app/provider/dashboard/SetupGuide.js（上の帯）と SetupWizard.js（順番に進めるウィザード）、判定に使う数字は /api/provider/setup-guide が集める。
// 2026-11-30 初回利用評価：
//   - phase：'launch'＝ページの公開と予約受付までに要るもの（ウィザードの前半・必須）／'later'＝公開後でよいもの（ウィザードの後半。
//     お店の状態が合ってきたら lib/store-suggestions.js が「あなたのお店への提案」として出す）
//   - parts：ウィザードで開く画面（tab）と、その画面で光らせる場所（focus＝CSSセレクタ）。1つの手順が2つの画面にまたがる時は2つ

export const SETUP_STEPS = [
  {
    key: 'profile', tab: 'profile', minutes: 3, phase: 'launch',
    title: 'お店の写真とキャッチコピーを入れる',
    why: '公開ページと予約ページの一番上に出ます。お客様が予約する前に見る場所です',
    how: ['「プロフィール」で写真を1枚選び（お店のロゴか、オーナーの写真がおすすめ）、下の「保存する」を押す', '「アピール設定」の「キャッチコピー」に、どんなお客様にどんなことをするお店かを一言で書き、保存する'],
    parts: [
      { tab: 'profile', focus: '#photo-upload-btn', label: '写真（プロフィール）', hint: '写真を選んだら、画面の一番下の「保存する」を押してください' },
      { tab: 'appeal-settings', focus: '#appeal-profile-form [name="catchphrase"]', label: 'キャッチコピー（アピール設定）', hint: '一言書いたら、この画面の「保存する」を押してください' },
    ],
    done: s => !!(s.photo && s.catchphrase),
  },
  {
    key: 'location', tab: 'profile', minutes: 2, phase: 'launch',
    // 説明は実際の画面の言葉どおりに（2026-11-30 再評価：説明と実際の操作が合っていなかった）
    parts: [{ tab: 'profile', focus: '#profile-no-fixed-address', label: '所在地（プロフィール）', hint: '住所があるお店は、都道府県・市区町村・番地を入れてください。固定のお店が無い時は、光っている「固定の住所がない」にチェックを入れてください（都道府県の＊が消え、住所は入れなくても大丈夫になります）。どちらも最後に画面の一番下の「保存する」を押します' }],
    title: 'お店の住所を入れる',
    why: '番地まで入れると地図の位置が正しくなり、近くにお住まいのお客様へのおすすめに使われます',
    how: ['住所があるお店：「所在地・アクセス」で、都道府県・市区町村・番地以下（住所詳細）を入れる', '固定のお店が無いお店（レンタルルーム・出張・オンラインのみ）：「固定の住所がない」にチェックを入れる（都道府県の＊が消え、住所は任意になります）', '画面の一番下の「保存する」を押す（住所を入れた時は、地図の位置を自動で出します）'],
    done: s => (s.address && s.located) || s.noFixedAddress,
  },
  {
    key: 'menus', tab: 'service', minutes: 5, phase: 'launch',
    parts: [{ tab: 'service', focus: '#btn-add-service', label: 'メニュー', hint: '「＋ 個別メニュー」から、よく出るメニューを2〜3個入れてください' }],
    title: 'メニューと所要時間を登録する',
    why: 'お客様が予約できる時間の長さと、売上の記録に使われます',
    how: ['「＋ 個別メニュー」を押す（グループレッスンは「＋ グループレッスン」）', 'メニュー名・料金・所要時間を入れて保存する', 'よく出るメニューから2〜3個入れれば十分です（前のサービスのメニュー一覧のCSVがあれば「データ」からまとめて入れられます）'],
    done: s => s.services > 0,
  },
  {
    key: 'hours', tab: 'business-hours', minutes: 2, phase: 'launch',
    parts: [{ tab: 'business-hours', focus: '#bh2-save-btn', label: '営業時間', hint: '曜日ごとの時刻を入れて「営業時間を保存」を押してください' }],
    title: '営業時間と定休日を決める',
    why: '予約を受けられる時間と、公開ページの「営業中」の表示に使われます',
    how: ['曜日ごとに開店と閉店の時刻を入れる（同じなら「全曜日に反映」）', '定休日は休みにする', '「営業時間を保存」を押す'],
    done: s => s.businessHours,
  },
  {
    // 'slots' は予約カレンダーの下に借りて開く入口のため、ウィザードでは同じ画面をそのまま開く店舗設定側の入口（booking-settings）を使う
    key: 'booking', tab: 'booking-settings', minutes: 3, phase: 'launch',
    parts: [{ tab: 'booking-settings', focus: '#bu-options', label: '予約の受け方', hint: '受ける方法を選び、画面の一番下の「変更を保存する」を押してください' }],
    title: '予約の受け方を決める',
    why: 'スタッフ・部屋・人数のどれで予約を受けるかを決めると、予約できる時間が自動で計算されます',
    how: ['「受付の方法」で、スタッフで受ける・部屋や席で受ける・両方・人数で受けるのどれかを選ぶ', '迷ったら、パーソナルジムや美容室は「スタッフで受ける」', '画面の一番下の「変更を保存する」を押す'],
    show: a => !a || !a.booking || a.booking === 'instant',
    done: s => s.bookingSet,
  },
  {
    key: 'staff', tab: 'staff', minutes: 3, phase: 'launch',
    parts: [{ tab: 'staff', focus: '#btn-add-staff', label: 'スタッフ', hint: '「＋ 追加」から、指名を受けるスタッフを登録してください' }],
    title: 'スタッフを登録する',
    why: '指名予約・シフト・担当ごとの売上やリピートの記録に使われます',
    how: ['「＋ 追加」を押す', '名前と役職を入れる（写真と紹介はあとからでも大丈夫です）', '指名を受けるスタッフは「予約時の指名候補に出す」にチェックを入れて保存する'],
    show: a => !!a && !!a.staffSize && a.staffSize !== 'solo',
    done: s => s.staff > 0,
  },
  {
    key: 'publish', tab: 'publish', minutes: 1, phase: 'launch',
    parts: [{ tab: 'publish', focus: '#tab-publish .publish-toggle', label: '公開設定', hint: '公開ページを確かめてから、スイッチをオンにしてください' }],
    title: '公開ページを確かめて公開する',
    why: '公開すると、お客様が予約ページから予約できるようになります',
    how: ['「公開ページを確認」で、お客様から見える画面を開いて確かめる', '問題なければ「公開設定」のスイッチをオンにする（ご契約の手続きが済んでいると公開できます）'],
    done: s => s.published,
  },
  {
    key: 'customers', tab: 'data', minutes: 5, phase: 'later',
    parts: [{ tab: 'data', focus: '#tab-data .dim', label: 'データの取り込み', hint: 'CSVを選ぶと、AIが顧客・回数券・来店履歴に振り分けます。CSVが無ければ「顧客」からも入れられます' }],
    title: '今のお客様の情報を移す',
    why: '前のサービスやエクセルのお客様の一覧を入れておくと、初日からカルテ・来店の記録・声かけが使えます',
    how: ['前のサービスやエクセルから、お客様の一覧をCSVで書き出す', '「他のサービスからの乗り換え」でそのファイルを選ぶ（中身がまとまっていても、AIが顧客・回数券・来店履歴などに振り分けます）', '確認画面を見て「取り込む」を押す（CSVが無ければ「顧客管理」から1人ずつでも入れられます）'],
    done: s => s.customers > 0,
  },
  {
    key: 'packages', tab: 'packages', minutes: 3, phase: 'later',
    parts: [{ tab: 'packages', focus: '#tk-add-btn', label: 'チケット・回数券', hint: 'まず「＋ チケットを作る」で予約に使う券を作ってください' }],
    title: '回数券・コースの種類を作る',
    why: '今のお客様の残り回数を移しておくと、来店のたびに自動で減っていきます',
    how: ['まず「＋ チケットを作る」で、予約に使う券を作る', '次に「回数券」で、何回分をいくらで売るかを決めて「作成する」を押す', 'お客様の残り回数は、CSVの取り込みか「購入を記録する」で入れられます'],
    show: a => !!a && (a.operations || []).some(o => o === 'tickets' || o === 'monthly'),
    feature: 'customer_packages',
    done: s => s.packages > 0,
  },
  {
    key: 'payments', tab: 'packages', minutes: 5, stripe: true, phase: 'later',
    parts: [{ tab: 'packages', focus: '#pkg-not-ready [data-stripe-connect-start]', label: 'カード決済の受け取り', hint: '「カード決済の受け取りを設定する（Stripe）」を押すと、決済サービスの画面に移ります' }],
    title: 'カード決済の受け取りを設定する',
    why: '回数券・月額プラン・事前決済の代金を、お店の口座で受け取れるようになります',
    how: ['「カード決済の受け取りを設定する（Stripe）」を押す', '決済サービス（Stripe）の画面で、お店の情報と振込先の口座を入れる', '終わると管理画面に戻ってきます'],
    show: a => !!a && (a.operations || []).some(o => o === 'tickets' || o === 'monthly' || o === 'retail'),
    feature: 'payment_mediation',
    done: s => s.payments,
  },
  {
    key: 'line', tab: 'line-channel', minutes: 10, phase: 'later',
    parts: [{ tab: 'line-channel', focus: '#lcs-steps', label: 'LINE連携', hint: 'ステップ1の手順を上から順に進めてください。終わったら、同じ画面の「LINE連携の全体像」でステップ2・3へ進めます。コピーする値はボタン1つでコピーできます' }],
    title: 'お店のLINEをつなぐ（LINE連携のステップ1）',
    why: 'LINE連携は3ステップです。これはステップ1（お店の設定）で、終わるとステップ2（お客様に連携してもらうQRコード）・ステップ3（お客様情報の紐付け）に進めます',
    how: ['お店のLINE公式アカウントの管理画面を開いておく', 'この画面の手順どおりに、チャネルアクセストークンとLIFF IDを貼り付け、「保存して確認する」を押す', '「テスト送信する」で届くか確かめる', '続けて、同じ画面の「LINE連携の全体像」からステップ2（お客様用のQRコード）・ステップ3（紐付け）へ進む'],
    feature: 'line_channel',
    done: s => s.line && s.lineLiff,
  },
];

// 手順の一覧（表示順）。プランで使えない手順・オフにした機能の手順は出さない
export function buildSetupSteps(status, answers, { skipped = [], canUse = () => true } = {}) {
  return SETUP_STEPS
    .filter(st => (st.show ? st.show(answers) : true) && (!st.feature || canUse(st.feature)))
    .map(st => {
      const done = !!st.done(status || {});
      return {
        key: st.key, tab: st.tab, title: st.title, why: st.why, how: st.how, minutes: st.minutes, stripe: !!st.stripe,
        phase: st.phase || 'launch', parts: st.parts || [{ tab: st.tab }],
        status: done ? 'done' : skipped.includes(st.key) ? 'skipped' : 'todo',
      };
    });
}

export const SETUP_STEP_KEYS = SETUP_STEPS.map(s => s.key);
