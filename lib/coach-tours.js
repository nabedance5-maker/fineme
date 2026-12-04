// 画面の案内（コーチマーク）の中身（2026-11-30 初回利用評価）。
// 画面を初めて開いた時に、ボタンや場所を1つずつ光らせて吹き出しで説明する。見たかどうかはログインした人ごとに
// provider_tour_views に残す（/api/provider/tours）。使い方タブからいつでも見直せる。
// target は画面の要素（CSSセレクタ）。見つからない・隠れている手順は飛ばす（機能をオフにしているお店など）。
// 表示は app/provider/dashboard/CoachMarks.js。

export const COACH_TOURS = {
  calendar: {
    tab: 'calendar',
    label: '予約カレンダー',
    steps: [
      { target: '#cal-add-btn', title: '予約を入れる', text: 'お電話や店頭で受けた予約は、ここから入れます。日付は下の日付ボタンで選んでから押してください。' },
      { target: '#cal-day-grid', title: '空いているマスからも入れられます', text: '空いているマスをクリックすると、その日時・そのスタッフで予約を追加できます。入っている予約を押すと、内容の確認・変更・来店の記録ができます。' },
      { target: '#cal-day-pills', title: '日付を切り替える', text: '見たい日を押します。遠い日は右上の「日付選択」から一気に飛べます。' },
      { target: '#cal-agenda-popup-btn', title: 'その日の予約一覧', text: 'その日の予約を時間順の一覧で見られます。' },
      { target: '#cal-booking-settings-btn', title: '予約の受付設定', text: '予約を何で受けるか（スタッフ・部屋・人数）、締切、何日先まで受けるかなどを決めます。' },
    ],
  },
  today: {
    tab: 'today',
    label: '今日の業務',
    steps: [
      { target: '#store-suggest', title: '今日の一手', text: 'お店の数字から選んだ「あなたのお店への提案」か、AIコンサルの「今日やること」を1つ出します。押すとその画面が開きます。' },
      { target: '#today-blocks-list', title: '今日やることのまとめ', text: '今日の予約・返答待ちのリクエスト・チェックイン・売上などを1画面にまとめています。カードを押すと、続きの画面が開きます。' },
      { target: '#today-customize-toggle', title: 'この画面を自分用にする', text: '出すカードの選択・並び替え・メモの追加ができます。' },
    ],
  },
  customers: {
    tab: 'customers',
    label: '顧客メンバー',
    steps: [
      { target: '#manual-add-btn', title: 'お客様を追加する', text: '名前だけでも登録できます。前のサービスの一覧がある時は「データの取り込み」からまとめて入れられます。' },
      { target: '#karte-search', title: '探す', text: '名前・電話番号などで探せます。' },
      { target: '#cf-toggle', title: '絞り込み', text: '来店回数・最後に来た日・回数券の残りなどで絞り込み、そのまま声かけやメッセージ配信に使えます。' },
      { target: '#customers-list', title: 'カルテを開く', text: 'お客様の名前を押すと、カルテ（来店の記録・メモ・回数券・会員プラン）が開きます。' },
    ],
  },
  karte: {
    tab: 'customers',
    label: '顧客カルテ',
    // カルテ（お客様の詳細）を初めて開いた時に出す
    trigger: '#customer-detail-modal',
    steps: [
      { target: '#cust-modal-badges', title: 'このお客様の状態', text: '会員かどうか・来店の間隔などがひと目で分かります。' },
      { target: '#cust-modal-labels', title: 'ラベル', text: '「VIP」「要フォロー」など、お店で決めた印を付けられます。絞り込みにも使えます。' },
      { target: '#cust-modal-note-textarea', title: 'お客様についてのメモ', text: '好み・気をつけることなど、いつも見たい情報を書いておく場所です。来店ごとの記録は、下の来店の記録（カルテ）に書きます。' },
      { target: '#cust-modal-latest', title: '来店の記録', text: '来店ごとの施術・提案・次回の予定がここに並びます。' },
    ],
  },
  'broadcast-email': {
    tab: 'broadcast-email',
    label: 'メッセージ配信',
    steps: [
      { target: '#bc-filter', title: '送る相手を選ぶ', text: '全員・会員・しばらく来ていない方など、送る相手を選びます。' },
      { target: '#bc-recipient-count', title: '実際に届く人数', text: 'LINEやメールの登録が無い方には届かないため、顧客の人数より少なくなることがあります。' },
      { target: '#bc-body', title: '本文', text: 'お客様の名前は自動で入ります。' },
      { target: '#bc-when', title: '送る日時', text: '今すぐか、日時を決めて予約できます。' },
      { target: '#bc-send-btn', title: '送る前に確認', text: '押すと確認の画面が出ます。送る相手と本文を確かめてから送信します。' },
    ],
  },
  'line-channel': {
    tab: 'line-channel',
    label: 'LINE連携',
    steps: [
      { target: '.lov-steps', title: 'LINE連携は3ステップ', text: 'お店の設定、お客様の連携、お客様情報の紐付けの3つです。いまどこまで済んだかと、次にやることがここで分かります。' },
      { target: '#lcs-steps', title: 'つなぎ方', text: '①②③⑤が終わると、お客様用のQRコードが出ます。LINE側の操作か、この画面の操作かは色の付いた印で分かります。' },
      { target: '#lc-channel-token', title: 'ここに貼り付けます', text: 'LINEで発行したチャネルアクセストークンを貼り付けて「保存して確認する」を押します。' },
      { target: '#line-channel-status', title: 'つながっているか', text: '「連携済み」と出ていれば、予約の確認や次回のお知らせがお店のLINEから届きます。' },
    ],
  },
};

export const COACH_TOUR_KEYS = Object.keys(COACH_TOURS);
// 使い方タブの「画面の案内をもう一度見る」に並べる順
export const COACH_TOUR_MENU = ['calendar', 'today', 'customers', 'karte', 'broadcast-email', 'line-channel'];
