// URL下書き（2026-12-11 第3段）の値の整え方。画面・サーバー共通の純粋な関数だけを置く
// （取得とAI抽出は lib/store-url-import.js。ここにサーバー専用の import を足すと画面側が壊れる）。
// 抽出値はAIや他サイトの構造化データ由来＝信用しない前提で、型・範囲・文字数をここで必ず絞る。
import { normIntDetail, normDuration, normPhone } from '@/lib/import-schema';

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const WEEKDAY_LABEL = { mon: '月', tue: '火', wed: '水', thu: '木', fri: '金', sat: '土', sun: '日' };

// 下書き確認に出す店舗基本情報（providers へ反映できるものだけ。電話・ジャンル・写真は提示のみで別枠）
export const DRAFT_FIELDS = [
  { key: 'name', label: '店名', max: 80 },
  { key: 'description', label: '店の説明文', max: 2000, textarea: true },
  { key: 'prefecture', label: '都道府県', max: 10 },
  { key: 'city', label: '市区町村', max: 30 },
  { key: 'address', label: '住所（番地・建物名）', max: 120 },
  { key: 'nearest_station', label: '最寄り駅・アクセス', max: 120 },
  { key: 'price_from', label: '最低価格（円）', type: 'number' },
  { key: 'payment_methods', label: '支払い方法', type: 'array' },
  { key: 'trial_available', label: '体験・初回メニューあり', type: 'bool' },
  { key: 'cancellation_policy', label: 'キャンセルポリシー', max: 1000, textarea: true },
];
export const DRAFT_FIELD_KEYS = DRAFT_FIELDS.map(f => f.key);

export const PREFECTURES = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'];

const str = (v, max) => {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};
const longStr = (v, max) => {
  const s = String(v ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return s ? s.slice(0, max) : null;
};

export function normalizePrefecture(v) {
  const s = str(v, 10);
  if (!s) return null;
  if (PREFECTURES.includes(s)) return s;
  // 「東京」「大阪」のような略記は正式名に寄せる
  return PREFECTURES.find(p => p.replace(/[都道府県]$/, '') === s) || null;
}

// 「〒150-0001 東京都渋谷区神宮前1-2-3 ○○ビル2F」→ 都道府県／市区町村／番地に分ける
export function splitAddress(full) {
  let s = String(full ?? '').replace(/\s+/g, ' ').trim().replace(/^〒?\s*\d{3}-?\d{4}\s*/, '');
  if (!s) return { prefecture: null, city: null, address: null };
  let prefecture = null;
  for (const p of PREFECTURES) {
    if (s.startsWith(p)) { prefecture = p; s = s.slice(p.length).trim(); break; }
  }
  // 政令指定都市は「横浜市西区」まで、郡部は「○○郡○○町」までを市区町村とする
  const m = s.match(/^(.+?市.+?区|.+?郡.+?[町村]|.+?[市区町村])([\s\S]*)$/);
  if (!m) return { prefecture, city: null, address: str(s, 120) };
  return { prefecture, city: str(m[1], 30), address: str(m[2], 120) };
}

export function normalizeFieldValue(key, v) {
  const def = DRAFT_FIELDS.find(f => f.key === key);
  if (!def) return null;
  if (key === 'prefecture') return normalizePrefecture(v);
  if (def.type === 'number') {
    const n = typeof v === 'number' ? Math.round(v) : normIntDetail(v).value;
    return Number.isFinite(n) && n >= 0 && n <= 10_000_000 ? n : null;
  }
  if (def.type === 'bool') return v === true ? true : null; // 「あり」と明記がある時だけ候補にする
  if (def.type === 'array') {
    const arr = (Array.isArray(v) ? v : String(v ?? '').split(/[、,／/・]/))
      .map(x => str(x, 30)).filter(Boolean);
    const uniq = [...new Set(arr)].slice(0, 10);
    return uniq.length ? uniq : null;
  }
  return def.textarea ? longStr(v, def.max) : str(v, def.max);
}

export const isEmptyValue = v => v === null || v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length);
export const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// 反映チェックの初期値：今の設定が空ならON、値があればOFF（上書きは店主が明示する）。
// 自信が低い抽出は、空でもOFF寄りにする（設計 3-4）
export function initialChecked({ current, value, confidence }) {
  if (isEmptyValue(value)) return false;
  if (!isEmptyValue(current)) return false;
  return confidence !== 'low';
}

export const squashName = s => String(s || '').replace(/[\s　]+/g, '').toLowerCase();

// 料金：範囲表記は下限（CSV取り込みと同じ規則）。読めなければ null
export function normalizePrice(v) {
  if (v === null || v === undefined || v === '') return { price: null, wasRange: false };
  const d = typeof v === 'number' ? { value: Math.round(v), wasRange: false } : normIntDetail(v);
  const ok = Number.isFinite(d.value) && d.value >= 0 && d.value <= 10_000_000;
  return { price: ok ? d.value : null, wasRange: !!d.wasRange };
}

export function normalizeService(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = str(raw.name, 80);
  if (!name) return null;
  const { price, wasRange } = normalizePrice(raw.price);
  let minutes = null;
  const dur = raw.duration_minutes ?? raw.duration;
  if (typeof dur === 'number') minutes = Math.round(dur);
  else if (dur) minutes = normDuration(dur);
  if (!Number.isFinite(minutes) || minutes < 5 || minutes > 1440) minutes = null;
  return {
    name,
    price,
    price_note: wasRange ? '範囲表記のため下限の料金です' : null,
    duration_minutes: minutes,
    description: longStr(raw.description, 300),
    category: str(raw.category, 40),
  };
}

// 時刻 "9:00" "09:00" "24:00"（閉店のみ）→ "09:00" 形式。25:00 のような深夜表記は扱えないので null
export function parseHM(v, { allow24 = false } = {}) {
  const m = String(v ?? '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  if (mi > 59) return null;
  if (h === 24 && mi === 0 && allow24) return '24:00';
  if (h > 23) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}
const hmMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

const DAY_ALIASES = {
  mon: 'mon', monday: 'mon', mo: 'mon', '月': 'mon', '月曜': 'mon', '月曜日': 'mon',
  tue: 'tue', tuesday: 'tue', tu: 'tue', '火': 'tue', '火曜': 'tue', '火曜日': 'tue',
  wed: 'wed', wednesday: 'wed', we: 'wed', '水': 'wed', '水曜': 'wed', '水曜日': 'wed',
  thu: 'thu', thursday: 'thu', th: 'thu', '木': 'thu', '木曜': 'thu', '木曜日': 'thu',
  fri: 'fri', friday: 'fri', fr: 'fri', '金': 'fri', '金曜': 'fri', '金曜日': 'fri',
  sat: 'sat', saturday: 'sat', sa: 'sat', '土': 'sat', '土曜': 'sat', '土曜日': 'sat',
  sun: 'sun', sunday: 'sun', su: 'sun', '日': 'sun', '日曜': 'sun', '日曜日': 'sun',
};
export const dayKeyOf = v => DAY_ALIASES[String(v ?? '').trim().toLowerCase().replace(/^https?:\/\/schema\.org\//, '')] || null;

// 営業時間の正規化。受け付ける形：
//  { mon: { closed, open, close }, ... } / { mon: "9:00-18:00" } /
//  [{ days: ['mon','tue'] または day: '月', open, close, closed }, ...]
// 戻り値 { hours: { mon: {closed, open, close}, ... }, invalid: [曜日キー] }
// 書かれていない曜日は入れない（「書いてない＝定休日」とは決めつけない）
export function normalizeHours(raw) {
  const hours = {};
  const invalid = [];
  const put = (day, closed, open, close) => {
    if (!day) return;
    if (closed) { hours[day] = { closed: true, open: null, close: null }; return; }
    const o = parseHM(open);
    const c = parseHM(close, { allow24: true });
    if (!o || !c || hmMin(o) >= hmMin(c)) { if (!invalid.includes(day)) invalid.push(day); return; }
    hours[day] = { closed: false, open: o, close: c };
  };
  if (Array.isArray(raw)) {
    for (const e of raw.slice(0, 30)) {
      if (!e || typeof e !== 'object') continue;
      const days = (Array.isArray(e.days) ? e.days : [e.day ?? e.dayOfWeek]).flatMap(d => {
        // "Mo-Fr" のような範囲表記
        const range = String(d ?? '').match(/^([A-Za-z]{2})\s*-\s*([A-Za-z]{2})$/);
        if (range) {
          const a = WEEKDAYS.indexOf(dayKeyOf(range[1])), b = WEEKDAYS.indexOf(dayKeyOf(range[2]));
          if (a >= 0 && b >= a) return WEEKDAYS.slice(a, b + 1);
        }
        const k = dayKeyOf(d);
        return k ? [k] : [];
      });
      days.forEach(d => put(d, e.closed === true, e.open ?? e.opens, e.close ?? e.closes));
    }
  } else if (raw && typeof raw === 'object') {
    for (const day of WEEKDAYS) {
      const d = raw[day];
      if (d === undefined || d === null) continue;
      if (typeof d === 'string') {
        if (/休|closed/i.test(d)) { put(day, true); continue; }
        const m = d.match(/(\d{1,2}:\d{2})\s*[-〜~–—]\s*(\d{1,2}:\d{2})/);
        if (m) put(day, false, m[1], m[2]); else invalid.push(day);
      } else if (typeof d === 'object') {
        put(day, d.closed === true, d.open ?? d.opens, d.close ?? d.closes);
      }
    }
  }
  return { hours, invalid };
}

// JSON-LD openingHours の文字列（"Mo-Fr 09:00-18:00" 等）を営業時間に
export function parseOpeningHoursStrings(list) {
  const entries = [];
  for (const s of (Array.isArray(list) ? list : [list]).filter(x => typeof x === 'string').slice(0, 20)) {
    const m = s.trim().match(/^([A-Za-z]{2}(?:\s*[-,]\s*[A-Za-z]{2})*)\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/);
    if (!m) continue;
    const days = m[1].split(',').flatMap(part => {
      const r = part.trim().match(/^([A-Za-z]{2})\s*-\s*([A-Za-z]{2})$/);
      if (r) {
        const a = WEEKDAYS.indexOf(dayKeyOf(r[1])), b = WEEKDAYS.indexOf(dayKeyOf(r[2]));
        return a >= 0 && b >= a ? WEEKDAYS.slice(a, b + 1) : [];
      }
      const k = dayKeyOf(part.trim());
      return k ? [k] : [];
    });
    if (days.length) entries.push({ days, open: m[2], close: m[3] });
  }
  return normalizeHours(entries).hours;
}

// 営業時間の表示用まとめ（同じ時間の曜日をつなげる）
export function formatHours(hours) {
  if (!hours || typeof hours !== 'object') return '';
  const parts = [];
  let run = null;
  const flush = () => { if (run) parts.push(`${run.label} ${run.text}`); run = null; };
  for (const day of WEEKDAYS) {
    const d = hours[day];
    if (!d) { flush(); continue; }
    const text = d.closed ? '定休日' : `${d.open || '?'}〜${d.close || '?'}`;
    if (run && run.text === text && run.last === WEEKDAYS[WEEKDAYS.indexOf(day) - 1]) {
      run.label = `${run.first}〜${WEEKDAY_LABEL[day]}`;
      run.last = day;
    } else {
      flush();
      run = { first: WEEKDAY_LABEL[day], label: WEEKDAY_LABEL[day], text, last: day };
    }
  }
  flush();
  return parts.join('／');
}

export const normalizePhoneDisplay = v => normPhone(v);

// 機械抽出（JSON-LD）とAI抽出のどちらを主にするかは項目ごとに決め、
// 食い違う値は候補（alternatives）として残す（自動でどちらかに寄せ切らない）
export function mergeField(primary, secondary) {
  const p = primary && !isEmptyValue(primary.value) ? primary : null;
  const s = secondary && !isEmptyValue(secondary.value) ? secondary : null;
  if (!p && !s) return null;
  const main = p || s;
  const other = p && s && !sameValue(p.value, s.value) ? s : null;
  const alternatives = [
    ...(Array.isArray(main.alternatives) ? main.alternatives : []),
    ...(other ? [{ value: other.value, source: other.source || null }] : []),
  ].filter((a, i, arr) => !isEmptyValue(a.value) && !sameValue(a.value, main.value)
    && arr.findIndex(x => sameValue(x.value, a.value)) === i).slice(0, 3);
  return { value: main.value, source: main.source || null, confidence: main.confidence || 'medium', alternatives };
}

// 掲載媒体（自動取得を制限していることが多いサイト）の判定
const MEDIA_HOSTS = [
  [/hotpepper\.jp$/, 'ホットペッパービューティー'],
  [/beauty\.rakuten\.co\.jp$/, '楽天ビューティ'],
  [/ekiten\.jp$/, 'エキテン'],
  [/beauty-park\.jp$/, 'ビューティーパーク'],
  [/minimodel\.jp$/, 'minimo'],
  [/tabelog\.com$/, '食べログ'],
  [/retty\.me$/, 'Retty'],
];
export function mediaKindOf(url) {
  let host;
  try { host = new URL(url).hostname; } catch { return null; }
  const hit = MEDIA_HOSTS.find(([re]) => re.test(host));
  return hit ? hit[1] : null;
}

// robots.txt がこのパスへの取得を許しているか（User-agent: FinemeStoreReader の指定を優先し、無ければ *）
export function robotsAllows(robotsText, path, agent = 'FinemeStoreReader') {
  const groups = [];
  let cur = null;
  for (const rawLine of String(robotsText || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = line.match(/^([^:]+):\s*(.*)$/);
    if (!m) continue;
    const key = m[1].trim().toLowerCase(), val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
    } else if (cur && (key === 'disallow' || key === 'allow')) {
      cur.rules.push({ allow: key === 'allow', pattern: val });
    }
  }
  const mine = groups.filter(g => g.agents.some(a => a !== '*' && agent.toLowerCase().includes(a)));
  const group = mine.length ? mine : groups.filter(g => g.agents.includes('*'));
  const rules = group.flatMap(g => g.rules).filter(r => r.pattern);
  let best = null;
  for (const r of rules) {
    const anchored = r.pattern.endsWith('$');
    const pat = (anchored ? r.pattern.slice(0, -1) : r.pattern)
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const re = new RegExp(`^${pat}${anchored ? '$' : ''}`);
    if (re.test(path) && (!best || r.pattern.length > best.pattern.length
      || (r.pattern.length === best.pattern.length && r.allow))) best = r;
  }
  return !best || best.allow;
}
