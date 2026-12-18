// AIコンサルが管理画面の画面を案内するための正本。
// 画面の表示名・所属カテゴリー（左メニューの大分類）は lib/dashboard-prefs.js の
// TAB_CATALOG / CATEGORY_DEFS が唯一の定義元で、ここではそれを「店舗設定＞チケット・回数券」
// の形に組み立てるだけ。内部キー（packages 等）は店舗への返答に出さない
// （2026-12-18 でお指摘：「チケット・回数券（packages）」と内部名混じりで、場所もリンクも無かった）。
import { TAB_CATALOG, CATEGORY_DEFS } from './dashboard-prefs.js';

const CATEGORY_LABELS = Object.fromEntries(CATEGORY_DEFS.map(c => [c.key, c.label]));

// 主な画面は「そこで何をするか」も渡す（画面名だけだとAIが取り違えるため）
export const SCREEN_PURPOSE = {
  today: '今日の予約・やることの確認',
  stats: '数字の概況',
  calendar: '予約の確認・手入力・変更',
  requests: '届いた予約リクエストの承認・代替提案',
  checkin: '来店したお客様のチェックイン',
  customers: 'お客様一覧と顧客情報。1人ずつの声かけ（LINE・メッセージの送信）、カルテ、担当、回数券の残り確認はここ',
  memberships: '入会手続きの受付・承認',
  'broadcast-email': '絞り込んだお客様へのLINE・メールの一斉配信（日時指定の予約配信、届いた・開いた・リンクを押した人数の確認）',
  'line-channel': 'お店のLINE公式アカウントをFinemeにつなぐ設定だけの画面。お客様へのメッセージ送信はここではしない',
  notices: 'お客様向けのお知らせ掲示',
  surveys: 'アンケートの作成と回答の確認',
  reviews: 'クチコミのお願いの設定と状況',
  scripts: '今日来るお客様ごとの接客メモ・会計時の次回の一言・次回予約',
  'visit-settings': '来店周期の目安や休眠と判断する日数の設定',
  sales: '売上の記録と集計',
  'membership-billing': '月会費の請求・支払い状況の確認',
  invoices: '請求書の発行・管理',
  pos: '店頭での物販・会計、回数券の販売、在庫管理',
  reports: '売上などのレポート',
  profile: '店舗名・住所・写真など店舗の基本情報',
  'business-hours': '営業時間・定休日の設定',
  'booking-settings': '予約の受付時間・受付ルールの設定',
  resources: '部屋・設備の登録と空き管理',
  lockers: 'ロッカーの契約・月額管理',
  staff: 'スタッフの登録・担当メニュー・勤務曜日の設定',
  service: 'メニュー（料金・所要時間）の登録・編集',
  packages: '回数券・チケットの作成・発行と残り回数の確認',
  'membership-plans': '月額プランの作成・料金設定',
  'appeal-settings': '店舗ページのアピール内容の設定',
  'page-design': '店舗ページのデザイン設定',
  widget: '自店サイトに貼る予約ウィジェットの設定',
  landing: 'LP（ランディングページ）の設定',
  stories: 'お客様の体験談の掲載管理',
  publish: '店舗ページの公開・非公開の設定',
  data: '顧客データなどの取り込み・書き出し',
  shift: 'シフトの作成・確定',
  attendance: 'スタッフの打刻・勤怠記録の確認',
  members: '管理画面にログインできる人の招待と通知の設定',
  features: '使う機能のオン・オフ設定',
  'display-settings': '管理画面の表示カスタマイズ',
  'activity-log': '管理画面の操作履歴',
  billing: 'Finemeの利用契約・プラン・カード決済の受け取り・入金スケジュールの設定',
  tutorial: '使い方ガイド・初期設定の手順',
};

export function screenInfo(key) {
  const t = TAB_CATALOG.find(x => x.key === key);
  if (!t) return null;
  const categoryLabel = CATEGORY_LABELS[t.category] || t.category;
  return { key: t.key, label: t.label, category: t.category, categoryLabel, path: `${categoryLabel}＞${t.label}` };
}

// AIへ渡す画面一覧。「内部キー｜所属カテゴリー＞表示名（用途）」の形。
// 内部キーは操作（タスクの tab 指定・画面案内）用で、返答文には出さない前提。
export function tabGuide() {
  return TAB_CATALOG
    .map(t => `${t.key}｜${CATEGORY_LABELS[t.category] || t.category}＞${t.label}${SCREEN_PURPOSE[t.key] ? `（${SCREEN_PURPOSE[t.key]}）` : ''}`)
    .join(' / ');
}

// 返答に内部キーが混ざっていたら取り除く保険（「チケット・回数券（packages）」→「チケット・回数券」）
export function cleanScreenNames(reply) {
  let s = String(reply || '');
  for (const t of TAB_CATALOG) {
    s = s.split(`${t.label}（${t.key}）`).join(t.label);
    s = s.split(`${t.label}(${t.key})`).join(t.label);
    s = s.split(`（${t.key}）`).join('');
    s = s.split(`(${t.key})`).join('');
  }
  return s;
}

// 返答が画面名に触れていたら、その画面へ飛ぶリンク（ボタン）を付ける。
// 表示名の一致を優先し、よくある言い換え（回数券→チケット・回数券）も拾う。
const SCREEN_ALIASES = [
  ['回数券', 'packages'],
  ['シフト', 'shift'],
  ['顧客一覧', 'customers'],
  ['顧客管理', 'customers'],
];

export function navProposalsForReply(reply, excludeTabs = []) {
  const s = String(reply || '');
  const found = [];
  const taken = [];
  const candidates = [
    ...TAB_CATALOG.filter(t => t.key !== 'consultant').map(t => ({ word: t.label, key: t.key })),
    ...SCREEN_ALIASES.map(([word, key]) => ({ word, key })),
  ].sort((a, b) => b.word.length - a.word.length);
  for (const c of candidates) {
    if (found.length >= 2) break;
    if (excludeTabs.includes(c.key) || found.some(f => f.tab === c.key)) continue;
    const i = s.indexOf(c.word);
    if (i < 0) continue;
    if (taken.some(([a, b]) => i < b && i + c.word.length > a)) continue;
    taken.push([i, i + c.word.length]);
    const info = screenInfo(c.key);
    if (info) found.push({ kind: 'nav', tab: info.key, label: info.label, path: info.path });
  }
  return found;
}
