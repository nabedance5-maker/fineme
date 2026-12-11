// 他のサービスからの乗り換え：CSVの取り込み（2026-10-30 渡邉要望）。
// 他社のCSVは列も書き方もバラバラなので、AI（/api/provider/import/analyze）が「どの種類のデータか」と
// 「どの列がFinemeのどの項目か」を決め、お店が確認画面で直してから取り込む（/api/provider/import/commit）。
// ここは画面とサーバーで共通の、取り込める種類・項目の定義と、値の整え方。

export const IMPORT_TYPES = {
  customers: {
    label: '顧客',
    help: 'お客様の名前・連絡先・生年月日など',
    fields: [
      ['name', '氏名（姓名がひとつの列）'], ['last_name', '姓'], ['first_name', '名'],
      ['kana', 'フリガナ（ひとつの列）'], ['last_name_kana', 'セイ'], ['first_name_kana', 'メイ'],
      ['phone', '電話番号'], ['email', 'メールアドレス'], ['gender', '性別'], ['birthday', '生年月日'],
      ['postal_code', '郵便番号'], ['prefecture', '都道府県'], ['city', '市区町村'], ['address1', '住所'], ['address2', '建物名など'],
      ['member_number', '前のサービスの会員番号'], ['registered_at', '登録日・入会日'], ['memo', 'メモ・備考'],
      ['emergency_name', '緊急連絡先（名前）'], ['emergency_phone', '緊急連絡先（電話）'],
    ],
    need: [['name', 'last_name']],
  },
  reservations: {
    label: '予約・来店履歴',
    help: 'これからの予約と、過去に来店した記録（日付が今日より前のものは来店履歴になります）',
    fields: [
      ['date', '日付'], ['start_time', '開始時刻'], ['end_time', '終了時刻'], ['datetime', '日時（日付と時刻がひとつの列）'],
      ['customer_name', 'お客様の名前（ひとつの列）'], ['customer_last_name', 'お客様の姓'], ['customer_first_name', 'お客様の名'],
      ['customer_phone', 'お客様の電話番号'], ['customer_email', 'お客様のメール'],
      ['menu_name', 'メニュー・コース名'], ['staff_name', '担当スタッフ'], ['status', '状態（予約・来店・キャンセルなど）'],
      ['price', '金額'], ['memo', 'メモ'],
    ],
    need: [['date', 'datetime'], ['customer_name', 'customer_last_name', 'customer_phone', 'customer_email']],
  },
  tickets: {
    label: '回数券・チケットの残り',
    help: 'お客様ごとの回数券・チケットの残り回数と有効期限',
    fields: [
      ['customer_name', 'お客様の名前（ひとつの列）'], ['customer_last_name', 'お客様の姓'], ['customer_first_name', 'お客様の名'],
      ['customer_phone', 'お客様の電話番号'], ['customer_email', 'お客様のメール'],
      ['ticket_name', '回数券・チケット名'], ['remaining', '残り回数'], ['total', '全体の回数'], ['used', '使った回数'],
      ['purchased_at', '購入日'], ['expires_at', '有効期限'],
    ],
    need: [['customer_name', 'customer_last_name', 'customer_phone', 'customer_email'], ['remaining', 'total']],
  },
  memberships: {
    label: '会員プラン（月額）',
    help: 'お客様ごとの月額プランの契約。カードの引き落としは引き継げないため、お客様のメモに残し、Finemeでの入会のご案内につなげます',
    fields: [
      ['customer_name', 'お客様の名前（ひとつの列）'], ['customer_last_name', 'お客様の姓'], ['customer_first_name', 'お客様の名'],
      ['customer_phone', 'お客様の電話番号'], ['customer_email', 'お客様のメール'],
      ['plan_name', 'プラン名'], ['monthly_fee', '月額'], ['started_at', '開始日・入会日'], ['status', '状態（在籍・休会・退会など）'], ['memo', 'メモ'],
    ],
    need: [['customer_name', 'customer_last_name', 'customer_phone', 'customer_email'], ['plan_name']],
  },
  shifts: {
    label: 'シフト',
    help: 'スタッフごとの勤務予定',
    fields: [['staff_name', 'スタッフ名'], ['date', '日付'], ['start_time', '開始時刻'], ['end_time', '終了時刻']],
    need: [['staff_name'], ['date'], ['start_time'], ['end_time']],
  },
  // メニュー一覧・スタッフ一覧（2026-11-26 渡邉要望：初期設定で入れる物もCSVからまとめて入れられるように）
  services: {
    label: 'メニュー一覧',
    help: 'メニュー・コースの名前と料金・所要時間（同じ名前のメニューがすでにあれば飛ばします）',
    fields: [['name', 'メニュー名'], ['price', '料金'], ['duration', '所要時間（分）'], ['description', 'メニューの説明'], ['category', 'メニューの分類']],
    need: [['name'], ['price']],
  },
  staff: {
    label: 'スタッフ一覧',
    help: 'スタッフの名前・役職・紹介（非公開で作ります。公開と指名は「スタッフ」で選べます）',
    fields: [['name', 'スタッフ名'], ['role', '役職'], ['bio', '紹介文']],
    need: [['name']],
  },
  attendance: {
    label: '勤怠（打刻）',
    help: 'スタッフごとの出勤・退勤・休憩の時刻',
    fields: [['staff_name', 'スタッフ名'], ['date', '日付'], ['clock_in', '出勤時刻'], ['clock_out', '退勤時刻'], ['break_start', '休憩開始'], ['break_end', '休憩終了']],
    need: [['staff_name'], ['date'], ['clock_in']],
  },
};

// 取り込む順番（お客様を先に作ると、回数券・予約の行が同じお客様に付く）
export const IMPORT_ORDER = ['services', 'staff', 'customers', 'tickets', 'memberships', 'reservations', 'shifts', 'attendance'];
// どこにも割り振れなかった列を残せる種類（お客様のメモ・予約のメモ）
export const EXTRA_TARGETS = ['customers', 'reservations', 'memberships'];
export const MAX_IMPORT_PARTS = 4;
export const MAX_EXTRA_COLUMNS = 30;

export const MAX_IMPORT_ROWS = 20000;
export const IMPORT_CHUNK = 300;

// 足りない必須項目（どれか1つでよい組ごと）
export function missingRequired(type, mapping) {
  const def = IMPORT_TYPES[type];
  if (!def) return ['種類'];
  const label = k => def.fields.find(f => f[0] === k)?.[1] || k;
  return def.need.filter(group => !group.some(k => Number.isInteger(mapping?.[k]))).map(group => group.map(label).join('または'));
}

// ── CSV ──
// 文字コードの判定（2026-12-11 第1段）：UTF-16（Excelの「Unicodeテキスト」）はBOMで判定する。
// UTF-8として読めない時はShift_JIS（日本の業務システムに多い）として読むが、
// 「ほぼUTF-8なのに一部だけ壊れている」ファイルをShift_JISとして読むと全体が文字化けしたまま
// 進んでしまうため、その場合は読めないものとして止め、画面で案内する（黙って進めない）。
export function decodeCsvBytes(buf) {
  const bytes = new Uint8Array(buf);
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes).replace(/^﻿/, '');
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes).replace(/^﻿/, '');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, ''); } catch { /* Shift_JISか、一部壊れたUTF-8かを見分ける */ }
  const lossyUtf8 = new TextDecoder('utf-8').decode(bytes);
  const bad = (lossyUtf8.match(/�/g) || []).length;
  const jp = (lossyUtf8.match(/[ぁ-んァ-ヶ一-龠]/g) || []).length;
  // 読める日本語が多く、読めない箇所がごく一部だけ＝UTF-8の一部破損。Shift_JISのファイルは
  // UTF-8として読むと読めない箇所だらけになるので、ここには当てはまらない
  if (jp >= 4 && bad > 0 && bad <= Math.max(2, jp * 0.1)) {
    throw new Error('ファイルの文字コードが一部壊れていて読めませんでした。元のサービスやエクセルから、CSV（UTF-8）で書き出し直して選んでください');
  }
  try { return new TextDecoder('shift_jis', { fatal: true }).decode(bytes); } catch {
    throw new Error('ファイルの文字コードが読めませんでした。CSV（UTF-8）で書き出したファイルを選んでください');
  }
}

export function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  const s = String(text || '');
  // 区切りは1行目の出現数で判定する（タブ／セミコロン／カンマ）
  const firstLine = s.split('\n').find(l => l.trim() !== '') || '';
  const count = ch => (firstLine.match(new RegExp(ch === '\t' ? '\\t' : ch, 'g')) || []).length;
  const delim = count('\t') > count(',') && count('\t') >= count(';') ? '\t' : count(';') > count(',') ? ';' : ',';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(v => v.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(v => v.trim() !== '')) rows.push(row);
  return rows;
}

// ── 値の整え方 ──
const z2h = v => String(v ?? '').replace(/[０-９Ａ-Ｚａ-ｚ：／－＋．，＠]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).replace(/　/g, ' ').trim();
const pad = n => String(n).padStart(2, '0');
const ERA = { R: 2018, 令和: 2018, H: 1988, 平成: 1988, S: 1925, 昭和: 1925 };

// 実在する日付だけを通す（2026/2/30・2026/13/40 は null。DBの英語エラーで
// 行が落ちるのではなく、変換の段階で「読めない」にする：2026-12-11 第1段）
const ymd = (y, mo, d) => {
  y = Number(y); mo = Number(mo); d = Number(d);
  if (!(y >= 1900 && y <= 2200 && mo >= 1 && mo <= 12)) return null;
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return d >= 1 && d <= days ? `${y}-${pad(mo)}-${pad(d)}` : null;
};

// opts.birthday：生年月日では2桁年（26/1/5）を20xx年と決めつけず、読めない扱いにする
// （19xx年生まれの可能性があり、100年ずれた生年月日を黙って入れる方が危ないため）
export function normDate(v, opts = {}) {
  let s = z2h(v);
  if (!s) return null;
  if (/^\d{5}$/.test(s)) { // Excelの日付の番号
    const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  let m = s.match(/^(令和|平成|昭和|[RHS])\s*(\d{1,2}|元)[年./-](\d{1,2})[月./-](\d{1,2})/);
  if (m) return ymd(ERA[m[1]] + (m[2] === '元' ? 1 : Number(m[2])), m[3], m[4]);
  m = s.match(/^(\d{4})[年./-]\s*(\d{1,2})[月./-]\s*(\d{1,2})/);
  if (m) return ymd(m[1], m[2], m[3]);
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return ymd(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return ymd(m[3], m[1], m[2]);
  if (!opts.birthday) { // 2桁年は20xx年として読む（26/1/5 → 2026-01-05）
    m = s.match(/^(\d{2})[./-](\d{1,2})[./-](\d{1,2})/) || s.match(/^(\d{2})年\s*(\d{1,2})月\s*(\d{1,2})日/);
    if (m) return ymd(2000 + Number(m[1]), m[2], m[3]);
  }
  return null;
}

export function normTime(v) {
  const s = z2h(v);
  if (!s) return null;
  // 「9:5」は09:05（分は1〜2桁）。以前は分が消えて09:00になっていた
  let m = s.match(/(午前|午後|AM|PM|am|pm)?\s*(\d{1,2})[:時](\d{1,2})?(半)?(?!\d)/);
  if (m) {
    let h = Number(m[2]); const mi = m[4] ? 30 : Number(m[3] || 0);
    if (/午後|PM|pm/.test(m[1] || '') && h < 12) h += 12;
    if (/午前|AM|am/.test(m[1] || '') && h === 12) h = 0;
    return h <= 30 && mi < 60 ? `${pad(h % 24)}:${pad(mi)}` : null; // 25:00は深夜営業として01:00
  }
  m = s.match(/^(\d{3,4})$/);
  if (m) { const n = m[1].padStart(4, '0'); const h = Number(n.slice(0, 2)), mi = Number(n.slice(2)); return h <= 30 && mi < 60 ? `${pad(h % 24)}:${pad(mi)}` : null; }
  return null;
}

// 「2026/10/30 10:00」のような日時の列
export function normDateTime(v) {
  const s = z2h(v);
  const date = normDate(s);
  const t = s.replace(/^[^\s T]+[\sT]+/, '');
  return { date, time: t !== s ? normTime(t) : null };
}

// 電話番号は国内形式に寄せる（2026-12-11 第1段）：
//  +81 90-… → 090…（国番号の後に0が残っている +81 090-… も090…に）
//  Excelで先頭の0が落ちた携帯・IP電話（70/80/90/50始まりの10桁）は0を補う。
//  固定電話は市外局番が判別できないため補わない。
export function normPhone(v) {
  let d = z2h(v).replace(/[^\d+]/g, '');
  if (d.startsWith('0081')) d = `+81${d.slice(4)}`;
  else if (d.startsWith('01081')) d = `+81${d.slice(5)}`;
  if (d.startsWith('+81')) { const rest = d.slice(3); d = rest.startsWith('0') ? rest : `0${rest}`; }
  else if (/^81[1-9]\d{8,9}$/.test(d)) d = `0${d.slice(2)}`; // +の無い国番号付き
  else if (/^(70|80|90|50)\d{8}$/.test(d)) d = `0${d}`;
  return d.length >= 9 ? d : null;
}
export const normEmail = v => { const s = z2h(v).toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null; };

// 数値：「5000〜8000」のような範囲表記は下限を採用する（以前は数字をつないで50,008,000になっていた）。
// 「1.5」は小数点を保持して丸める（以前は15になっていた）。範囲表記だったかどうかも返す
// （取り込み結果で「範囲表記のため下限を入れました」と件数を出すため）。
export function normIntDetail(v) {
  const s = z2h(v);
  const nums = [...s.matchAll(/(?<![\d,])-?\d[\d,]*(?:\.\d+)?/g)]; // 「5000-8000」の-は範囲の記号として読む
  if (!nums.length) return { value: null, wasRange: false };
  const toNum = t => Number(t.replace(/,/g, ''));
  const first = toNum(nums[0][0]);
  let wasRange = false;
  if (nums.length >= 2) {
    const between = s.slice(nums[0].index + nums[0][0].length, nums[1].index);
    // 2つの数の間が範囲の記号（〜・-・から等）なら範囲表記。税込表示など別の数が並ぶだけの場合は先頭の数を取る
    wasRange = /[〜～~－\-–—]/.test(between) || /から/.test(between);
  }
  const value = wasRange ? Math.min(first, toNum(nums[1][0])) : first;
  return { value: Number.isFinite(value) ? Math.round(value) : null, wasRange };
}
export const normInt = v => normIntDetail(v).value;

// 所要時間を分に換算する（2026-12-11 第1段）：「1時間」→60「1.5時間」→90「90分」→90「1時間30分」→90。
// 以前は数字だけを読んでいたため「1時間」が1分、「1.5時間」が15分になっていた。
export function normDuration(v) {
  let s = z2h(v).replace(/[\s,]/g, '');
  if (!s) return null;
  // 範囲表記（60〜90分／1〜1.5時間）は下限を取る。単位が後ろにしか無い場合は前の数にも付ける
  const range = s.match(/^(.+?)[〜～~-](.+)$/);
  if (range) {
    let [, lo, hi] = range;
    if (!/[時間分hHmM]/.test(lo)) { const unit = hi.match(/(時間|分|[hHmM])/)?.[1]; if (unit) lo += unit; }
    s = lo;
  }
  let m = s.match(/^(\d+(?:\.\d+)?)時間(?:(\d+(?:\.\d+)?)分?|半)?間?$/);
  if (m) return Math.round(Number(m[1]) * 60 + (m[2] ? Number(m[2]) : /半/.test(s) ? 30 : 0)) || null;
  m = s.match(/^(\d+(?:\.\d+)?)[hH](?:(\d+(?:\.\d+)?)[mM]?)?$/);
  if (m) return Math.round(Number(m[1]) * 60 + Number(m[2] || 0)) || null;
  m = s.match(/^(\d+(?:\.\d+)?)(?:分間?|[mM])$/);
  if (m) return Math.round(Number(m[1])) || null;
  m = s.match(/^(\d{1,2}):(\d{1,2})$/); // 1:30 のような書き方
  if (m && Number(m[2]) < 60) return Number(m[1]) * 60 + Number(m[2]) || null;
  return normInt(s); // 単位の無い数は分として読む
}

export function normGender(v) {
  const s = z2h(v).toLowerCase();
  if (!s) return null;
  if (/^(男|男性|m|male|1)$/.test(s)) return 'male';
  if (/^(女|女性|f|female|2)$/.test(s)) return 'female';
  // 「不明」は「その他」ではなく未設定にする（2026-12-11 第1段）
  if (/^(不明|未設定|未回答|無回答|答えたくない|unknown|n\/?a|-|ー|なし)$/.test(s)) return null;
  if (/その他|other|ノンバイナリ|non-?binary|クエスチョニング|^x$|^3$/.test(s)) return 'other';
  return null;
}
export function splitName(full) {
  const s = z2h(full).replace(/\s+/g, ' ');
  if (!s) return [null, null];
  const i = s.indexOf(' ');
  return i > 0 ? [s.slice(0, i), s.slice(i + 1)] : [s, null];
}
// 姓・名・氏名の列から、姓と名とフルネームを決める。割り振りが少しずれていても名前を落とさない
// （2026-10-31 渡邉指摘：「氏」「名」で分かれたCSVで名が入らなかった）。
//  - 姓と名の両方がある：そのまま
//  - 氏名の列と姓だけ：氏名が姓で始まれば残りが名、そうでなければ氏名の列は実は「名」の列
//  - 氏名の列と名だけ：氏名が名で終われば前が姓、そうでなければ氏名の列は実は「姓」の列
//  - 氏名の列だけ：空白で分ける
export function resolveName({ name, last, first }) {
  const t = v => z2h(v).replace(/\s+/g, ' ') || null;
  let [n, l, f] = [t(name), t(last), t(first)];
  const squash = v => String(v || '').replace(/\s/g, '');
  if (n && l && !f) f = squash(n).startsWith(squash(l)) ? (squash(n).slice(squash(l).length) || null) : (squash(n) === squash(l) ? null : n);
  else if (n && f && !l) l = squash(n).endsWith(squash(f)) ? (squash(n).slice(0, -squash(f).length) || null) : (squash(n) === squash(f) ? null : n);
  else if (n && !l && !f) [l, f] = splitName(n);
  const full = l || f ? [l, f].filter(Boolean).join(' ') : n;
  return { last: l, first: f, full };
}

// 見出しだけで確実に分かる姓・名の列（AIの割り振りより優先する）。「氏」「姓」「名」「セイ」「メイ」など
const NAME_HEADERS = [
  ['last_name', /^(氏|姓|苗字|名字|姓漢字|氏漢字|lastname|familyname|surname|sei)$/],
  ['first_name', /^(名|名漢字|下の名前|firstname|givenname|mei)$/],
  ['last_name_kana', /^(セイ|せい|ｾｲ|姓カナ|姓かな|氏カナ|氏かな|姓フリガナ|氏フリガナ|フリガナ姓|フリガナ氏|ふりがな姓|カナ姓|姓ふりがな)$/],
  ['first_name_kana', /^(メイ|めい|ﾒｲ|名カナ|名かな|名フリガナ|フリガナ名|ふりがな名|カナ名|名ふりがな)$/],
];
// 見出しを比べやすくする：「名前（姓）」「お名前_名」は「姓」「名」に。「顧客姓」「会員セイ」も姓・セイに。
// ただし「お客様名」「会員名」はフルネームのことが多いので、名としては扱わない
const headerKey = h => z2h(h).toLowerCase().replace(/[\s_\-・:：()（）\[\]【】「」<>＜＞]/g, '').replace(/^お?名前(?=.)/, '');
export function guessNameColumns(headers, type) {
  const out = {};
  const prefix = type === 'customers' ? '' : 'customer_';
  (headers || []).forEach((h, i) => {
    const k = headerKey(h);
    const bare = k.replace(/^(お客様|お客さま|顧客|会員|利用者)/, '');
    for (const [field, re] of NAME_HEADERS) {
      const f = prefix + field;
      if ((prefix && field.includes('kana')) || f in out) continue;
      if (re.test(k) || (bare !== k && field !== 'first_name' && re.test(bare))) { out[f] = i; break; }
    }
  });
  return out;
}

// 状態の列から：来店済み・キャンセル・それ以外（予約）
export function normStatus(v) {
  const s = z2h(v);
  if (/キャンセル|取消|取り消|cancel|無断/i.test(s)) return 'cancelled';
  if (/来店|来館|完了|済|visited|done|出席|受講/i.test(s)) return 'visited';
  return s ? 'booked' : null;
}

// 1行を、項目名→値 にする（マッピングは 項目名→列番号）
export function pick(row, mapping) {
  const out = {};
  Object.entries(mapping || {}).forEach(([k, idx]) => { if (Number.isInteger(idx) && idx >= 0) out[k] = String(row[idx] ?? '').trim(); });
  return out;
}

// どこにも割り振れなかった列（extras：[{ i: 列番号, label: 見出し }]）を「見出し：値」の行にする。空の値は書かない
export function extraLines(row, extras) {
  return (Array.isArray(extras) ? extras : []).slice(0, MAX_EXTRA_COLUMNS)
    .filter(e => Number.isInteger(e?.i) && e.i >= 0)
    .map(e => [String(e.label || `${e.i + 1}列目`).slice(0, 40), String(row?.[e.i] ?? '').trim().slice(0, 200)])
    .filter(([, v]) => v)
    .map(([l, v]) => `${l}：${v}`)
    .join('\n');
}

// ── 1行の変換（プレビューと実取り込みの共通処理：2026-12-11 第2段）──
// 確認画面のプレビュー・欠落スキャンと、commit（実取り込み）の両方がこれを通る。
// 変換の規則が1か所にしかないので、「プレビューで見えた姿」と「実際に入る姿」が食い違わない。
// 戻り値：{ values: 項目→変換後の値（入らない項目はnull）, raw: 項目→元の値,
//          dropped: [{ field, label, raw, reason }]（値があるのに読めず、入らない項目）,
//          notes: [{ field, label, raw, reason, kind }]（入るが注意が要る項目。
//                  kind: 'range'＝範囲表記の下限を採用／'blank'＝「不明」等で意図的に入れない） }
// 理由は店主向けの日本語で返す（確認画面と取り込み結果にそのまま出す）。
const FIELD_KINDS = {
  customers: { phone: 'phone', emergency_phone: 'phone', email: 'email', gender: 'gender', birthday: 'birthday', registered_at: 'date' },
  reservations: { date: 'date', start_time: 'time', end_time: 'time', datetime: 'datetime', customer_phone: 'phone', customer_email: 'email', status: 'status', price: 'money' },
  tickets: { customer_phone: 'phone', customer_email: 'email', remaining: 'count', total: 'count', used: 'count', purchased_at: 'date', expires_at: 'date' },
  memberships: { customer_phone: 'phone', customer_email: 'email', monthly_fee: 'money', started_at: 'date' },
  shifts: { date: 'date', start_time: 'time', end_time: 'time' },
  services: { price: 'money', duration: 'duration' },
  staff: {},
  attendance: { date: 'date', clock_in: 'time', clock_out: 'time', break_start: 'time', break_end: 'time' },
};
// 保存時の文字数上限（commit側の切り捨てをここに寄せ、プレビューでも同じ姿を見せる）
const FIELD_LIMITS = {
  tickets: { ticket_name: 60 },
  services: { name: 80, description: 1000, category: 40 },
  staff: { name: 40, role: 40, bio: 1000 },
};
const DROP_REASONS = {
  phone: '電話番号として読めません',
  email: 'メールアドレスとして読めません',
  date: '日付として読めません',
  birthday: '生年月日として読めません',
  time: '時刻として読めません',
  datetime: '日時として読めません',
  money: '金額として読めません',
  count: '回数として読めません',
  duration: '所要時間として読めません',
  gender: '性別として読めません',
};
const GENDER_UNKNOWN = /^(不明|未設定|未回答|無回答|答えたくない|unknown|n\/?a|-|ー|なし)$/i;

export function convertRow(type, row, mapping) {
  const def = IMPORT_TYPES[type];
  const raw = pick(row, mapping);
  const values = {};
  const dropped = [];
  const notes = [];
  if (!def) return { values, raw, dropped, notes };
  const labelOf = k => def.fields.find(f => f[0] === k)?.[1] || k;
  const kinds = FIELD_KINDS[type] || {};
  const limits = FIELD_LIMITS[type] || {};
  const drop = (field, reason) => dropped.push({ field, label: labelOf(field), raw: raw[field], reason });
  const undrop = field => { const i = dropped.findIndex(d => d.field === field); if (i >= 0) dropped.splice(i, 1); };

  for (const [field] of def.fields) {
    const v = raw[field];
    if (v === undefined || v === '') { values[field] = null; continue; }
    const kind = kinds[field] || 'text';
    if (kind === 'text') { values[field] = limits[field] ? v.slice(0, limits[field]) : v; continue; }
    if (kind === 'phone') values[field] = normPhone(v);
    else if (kind === 'email') values[field] = normEmail(v);
    else if (kind === 'date') values[field] = normDate(v);
    else if (kind === 'birthday') values[field] = normDate(v, { birthday: true });
    else if (kind === 'time') values[field] = normTime(v);
    else if (kind === 'datetime') values[field] = normDateTime(v);
    else if (kind === 'status') values[field] = normStatus(v);
    else if (kind === 'gender') values[field] = normGender(v);
    else if (kind === 'duration') values[field] = normDuration(v);
    else if (kind === 'money' || kind === 'count') {
      const d = normIntDetail(v);
      values[field] = d.value;
      // 金額のマイナスは入れない（料金は行エラー、予約金額・月額は欠落として見せる）
      if (kind === 'money' && d.value !== null && d.value < 0) values[field] = null;
      else if (d.wasRange && d.value !== null) notes.push({ field, label: labelOf(field), raw: v, reason: '範囲表記のため下限を入れます', kind: 'range' });
    }
    if (values[field] === null || (kind === 'datetime' && !values[field].date && !values[field].time)) {
      if (kind === 'gender' && GENDER_UNKNOWN.test(z2h(v).toLowerCase())) {
        // 「不明」は読めないのではなく、未設定として意図的に入れない（欠落には数えない）
        notes.push({ field, label: labelOf(field), raw: v, reason: '「不明」のため入れません', kind: 'blank' });
      } else if (kind === 'birthday' && /^\d{2}[./-]/.test(z2h(v))) {
        drop(field, '2桁の年は生年月日として読めません（西暦4桁で書いてください）');
      } else {
        drop(field, DROP_REASONS[kind]);
      }
      if (kind === 'datetime') values[field] = null;
    }
  }

  // 派生：姓・名・氏名の解決（割り振りが少しずれていても名前を落とさない。resolveName参照）
  if (type === 'customers') {
    if (values.kana && !values.last_name_kana) [values.last_name_kana, values.first_name_kana] = splitName(values.kana);
    const n = resolveName({ name: raw.name, last: raw.last_name, first: raw.first_name });
    values.name = n.full; values.last_name = n.last; values.first_name = n.first;
  }
  if (['reservations', 'tickets', 'memberships'].includes(type)) {
    const n = resolveName({ name: raw.customer_name, last: raw.customer_last_name, first: raw.customer_first_name });
    values.customer_name = n.full; values.customer_last_name = n.last; values.customer_first_name = n.first;
  }
  // 派生：日時の列から日付・開始時刻を補う（補えた項目は欠落にしない）
  if (type === 'reservations' && values.datetime) {
    if (!values.date && values.datetime.date) { values.date = values.datetime.date; undrop('date'); }
    if (!values.start_time && values.datetime.time) { values.start_time = values.datetime.time; undrop('start_time'); }
  }
  // 派生：回数券の残りは、全体−使った回数でも決まる（決まれば欠落にしない）
  if (type === 'tickets' && values.remaining === null && values.total !== null) {
    values.remaining = values.total - (values.used || 0);
    undrop('remaining');
  }
  return { values, raw, dropped, notes };
}

// 見出し行が無く、1行目からデータが入っているCSVの検出（2026-12-11 第1段）。
// そのまま読むと1人目のデータが見出しとして消えるため、1行目が「データらしい形」
// （電話・メール・日付の形を含む、数字が多い）で見出しらしい語が無ければ true。
// 確認画面で「1行目もデータとして取り込む」を選べるようにする（既定は取り込む）。
const HEADER_WORDS = /名前|氏名|電話|メール|住所|生年月日|誕生日|日付|日時|時刻|料金|金額|価格|メニュー|コース|スタッフ|担当|会員|登録|入会|性別|フリガナ|ふりがな|備考|メモ|郵便|都道府県|市区町村|回数|残り|有効期限|プラン|月額|状態|種別|分類|説明|役職|紹介|出勤|退勤|休憩|シフト|所要時間|緊急|name|phone|tel|email|mail|address|birth|date|time|price|menu|staff|member|gender|kana|memo|note|plan|status|category|duration/i;
const HEADER_EXACT = /^(氏|姓|名|セイ|メイ|ふりがな|カナ|年齢|性別)$/;
export function looksLikeDataRow(row) {
  const cells = (row || []).map(c => String(c ?? '').trim()).filter(Boolean);
  if (!cells.length) return false;
  if (cells.some(c => HEADER_WORDS.test(c) || HEADER_EXACT.test(c))) return false;
  let strong = 0, numeric = 0;
  for (const c of cells) {
    if (normEmail(c)) strong++;
    else if (/^\+?[\d\- ]{9,}$/.test(z2h(c)) && normPhone(c)) strong++; // 電話らしい形
    else if (/[/.\-年月]/.test(c) && normDate(c)) strong++; // 日付らしい形
    else if (/^[¥￥]?[\d,]+(?:\.\d+)?円?$/.test(z2h(c)) || /^\d+(?:\.\d+)?(?:分|時間)/.test(z2h(c))) numeric++;
  }
  return strong >= 1 || numeric >= 2;
}

// ── 既存のお客様との照合（同姓同名の安全化：2026-12-11 第1段）──
// 電話・メールが一致すれば同一人物。氏名だけの一致は、電話・メールが既存と矛盾しない場合に限り
// 統合する（既存側のその項目が空なら矛盾なし）。電話・メールが既存と食い違う行は、
// 同姓同名の別人として新規作成する（メモ等が混ざる誤マージを防ぐ）。
// 電話もメールも無い行を氏名だけで統合するかは allowNameOnly で決める：
//  顧客の行は統合しない（安全側）。予約・回数券・会員プランの行は、氏名が一致するお客様が
//  1人だけなら統合する（来店履歴などは電話・メールが無いことが多く、実務上ほぼ正しいため。
//  件数は取り込み結果に明示する）。
// find は { ref, via }（via: email|phone|name|name_only）か、
// { ref: null, reason }（reason: name_only|name_conflict|ambiguous|null）を返す。
const squashName = s => String(s || '').replace(/[\s　]+/g, '');
export function createCustomerIndex() {
  const records = new Map(); // key → { ref, names:Set, phones:Set, emails:Set }
  const byPhone = new Map(), byEmail = new Map(), byName = new Map();
  const index = (map, k, key) => { if (!k) return; if (!map.has(k)) map.set(k, new Set()); map.get(k).add(key); };
  const recordOf = ref => {
    if (!records.has(ref.key)) records.set(ref.key, { ref, names: new Set(), phones: new Set(), emails: new Set() });
    return records.get(ref.key);
  };
  const addName = (rec, name) => {
    const n = squashName(name);
    if (!n || n === '名前なし') return; // 名前が無い行同士を氏名で結び付けない
    rec.names.add(n); index(byName, n, rec.ref.key);
  };
  // 既存のお客様1人を登録する（同じ ref.key は同じ人としてまとめる）
  const addRecord = (ref, { names = [], phones = [], emails = [] } = {}) => {
    const rec = recordOf(ref);
    names.forEach(n => addName(rec, n));
    phones.forEach(p => { const v = normPhone(p); if (v) { rec.phones.add(v); index(byPhone, v, ref.key); } });
    emails.forEach(e => { const v = normEmail(e); if (v) { rec.emails.add(v); index(byEmail, v, ref.key); } });
    return rec;
  };
  // 新しく作ったお客様を、その後の行からも見つけられるようにする
  const remember = (ref, { phone, email, name } = {}) => addRecord(ref, { names: [name], phones: [phone], emails: [email] });
  // 既存のお客様に空欄補完した電話・メールだけを覚える（食い違う値を別名として覚えない）
  const fillContact = (ref, { phone, email } = {}) => {
    const rec = records.get(ref.key);
    if (!rec) return;
    if (!rec.phones.size && normPhone(phone)) addRecord(ref, { phones: [phone] });
    if (!rec.emails.size && normEmail(email)) addRecord(ref, { emails: [email] });
  };
  const find = ({ phone, email, name } = {}, { allowNameOnly = false } = {}) => {
    const p = normPhone(phone), e = normEmail(email);
    const n = squashName(name) === '名前なし' ? '' : squashName(name);
    const emailKeys = e ? [...(byEmail.get(e) || [])] : [];
    const phoneKeys = p ? [...(byPhone.get(p) || [])] : [];
    if (emailKeys.length && phoneKeys.length) {
      const both = emailKeys.filter(k => phoneKeys.includes(k));
      if (both.length === 1) return { ref: records.get(both[0]).ref, via: 'email' };
      if (!both.length) return { ref: null, reason: 'ambiguous' }; // 電話とメールが別のお客様を指している
      // 両方に一致するお客様が複数：氏名で1人に絞れればその人
      const named = both.filter(k => n && records.get(k).names.has(n));
      return named.length === 1 ? { ref: records.get(named[0]).ref, via: 'email' } : { ref: null, reason: 'ambiguous' };
    }
    const strongKeys = emailKeys.length ? emailKeys : phoneKeys;
    if (strongKeys.length === 1) return { ref: records.get(strongKeys[0]).ref, via: emailKeys.length ? 'email' : 'phone' };
    if (strongKeys.length > 1) {
      // 家族で同じ電話を共有している等：氏名で1人に絞れればその人、絞れなければ統合しない
      const named = strongKeys.filter(k => n && records.get(k).names.has(n));
      return named.length === 1 ? { ref: records.get(named[0]).ref, via: emailKeys.length ? 'email' : 'phone' } : { ref: null, reason: 'ambiguous' };
    }
    // ここからは氏名だけが手がかり
    const nameKeys = n ? [...(byName.get(n) || [])] : [];
    if (!nameKeys.length) return { ref: null, reason: null };
    if (!p && !e) {
      if (nameKeys.length > 1) return { ref: null, reason: 'ambiguous' };
      return allowNameOnly ? { ref: records.get(nameKeys[0]).ref, via: 'name_only' } : { ref: null, reason: 'name_only' };
    }
    // 電話・メールが入っている行：既存側が空（矛盾なし）のお客様だけが統合の候補
    const compatible = nameKeys.filter(k => {
      const rec = records.get(k);
      return (!p || !rec.phones.size || rec.phones.has(p)) && (!e || !rec.emails.size || rec.emails.has(e));
    });
    if (compatible.length === 1) return { ref: records.get(compatible[0]).ref, via: 'name' };
    return { ref: null, reason: compatible.length > 1 ? 'ambiguous' : 'name_conflict' };
  };
  return { addRecord, remember, fillContact, find };
}

// 1つのファイルの中に種類の違う行が混ざっている時の絞り込み（filter：{ i: 列番号, values: [その列の値] }）
export function rowMatches(row, filter) {
  if (!filter || !Number.isInteger(filter.i) || !Array.isArray(filter.values) || !filter.values.length) return true;
  const v = String(row?.[filter.i] ?? '').trim();
  return filter.values.some(x => String(x).trim() === v);
}
