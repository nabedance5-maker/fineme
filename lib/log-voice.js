// New Me Log の LINE通知の文面（Fineme公式LINE）。
//
// 標準の日本語（です・ます）で統一する（渡邉指示 2026-12-03）。以前は大航海の世界観に合わせた
// 「航海クルー」「航海士」「シンプル」の3種から選べたが、1種にまとめた。
// profiles.log_voice の列と保存済みの値は残っているが、使わない。
//
// 責めない・見下さない（vision.md §8-4「始点を絶対に嘲笑わない」）。
// 見出し・締めは複数用意し、日替わりで変える（同じ文面の繰り返しを避ける）。

import { TRACKS } from '@/lib/track';

// 日付を種にした決定的な選択（同じ日は同じ、日が変わると変わる）
function pickByDay(arr, seed = 0) {
  if (!arr || !arr.length) return '';
  const day = Math.floor((Date.now() + 9 * 3600000) / 86400000);
  return arr[(day + seed) % arr.length];
}

const GENERIC = '_generic';

const COPY = {
  head: {
    soon: [
      'そろそろの時期が近づいています。',
      '次の予定を決める時期になりました。',
      'New Me Log からのお知らせです。',
    ],
    overdue: [
      '前回から少し間が空いています。',
      '目安の時期を過ぎている項目があります。',
      'そろそろ次の予定を決めませんか。',
    ],
    reminder: [
      '予定日のお知らせです。',
      'ご予定の確認です。',
    ],
  },
  tail: {
    soon: [
      '早めに予定を決めておくと安心です。',
      '今のうちに予定を押さえておきましょう。',
    ],
    overdue: [
      '今からでも十分間に合います。',
      'ご都合のよいタイミングで、予定を決めてみてください。',
      '次の予定を登録すると、このお知らせは止まります。',
    ],
    reminder: [
      'お忘れのないよう、ご確認ください。',
      '日時の変更がないか、ご確認ください。',
    ],
    passed: ['お済みの場合は、記録をつけてください。日程が変わった場合は、予定日の変更をお願いします。'],
  },
  bridge: '登録されている予定のお知らせです。',
  flavor: {
    hair: ['整えた日の自分を、思い出してみてください', '髪が整うと、全体の印象も整います'],
    eyebrow: ['眉が整うと、顔の印象が変わります', '短い時間で印象が変わりやすい部分です'],
    skin: ['季節の変わり目は、肌の調子も変わりやすい時期です', '肌は、日々の積み重ねが表れる部分です'],
    nail: ['手元は、自分でいちばんよく見える場所です', '指先が整うと、気分も整います'],
    eyelash: ['目元が整うと、顔全体の印象も変わります'],
    body: ['続けた分だけ、少しずつ変わっていきます', '無理のないペースで続けていきましょう'],
    teeth: ['笑った時の口元は、印象に残りやすい部分です'],
    hairremoval: ['定期的に整えておくと、毎日の手入れが楽になります'],
    headspa: ['頭がすっきりすると、気分も軽くなります'],
    posture: ['姿勢が整うと、全体の印象も変わります'],
    makeup: ['道具を見直すのも、よいきっかけになります'],
    [GENERIC]: ['定期的に整えておくと、後が楽になります', '無理のないペースで続けていきましょう'],
  },
};

// ── 月1回だけ添える一文（Me Scan / Mirror への接続）──
// 普段の通知に営業を混ぜるとブロックの理由になるので、その月の初回だけ1行足す。
// 金額には触れない。航路＝順番・優先度の話に限る（でお決定 2026-07-27）。
//
// URLはトラック（男女）で変わるため、monthlyNudgeUrl() で組み立てる。
// profiles.track は診断・Mirror・明示切替のいずれもしていないログイン済みユーザーだと
// NULL になり得るため、その場合は男性版に決め打ちせず /choose-track へ送る。
const MONTHLY_NUDGE = {
  diagnosis: 'Me Scan（外見磨きタイプ診断・無料・約3分）で、どこから手をつけるとよいかが分かります。',
  mirror: 'Fineme Mirror（写真AI外見診断）で、写真1枚からいまの印象を確認できます。',
};

function monthlyNudgeUrl(kind, trackId) {
  const base = 'https://www.fineme.me';
  if (trackId === 'fineme' || trackId === 'belle') return `${base}${TRACKS[trackId][kind]}`;
  return `${base}/choose-track?dest=${kind}`;
}

function axisFlavor(axisId, seed = 0) {
  return pickByDay(COPY.flavor[axisId] || COPY.flavor[GENERIC], seed);
}

// 「前回から6週間」。前回の記録が無い・今週なら、それに合わせた言い方にする
function fmtSince(w) {
  if (w === null || w === undefined) return '';
  return w === 0 ? '前回は1週間以内' : `前回から${w}週間`;
}

// 超過ぶんの言い方。1週を超えたら週単位で言う
function fmtOverdue(days) {
  return days >= 7 ? `${Math.floor(days / 7)}週間` : `${days}日`;
}

function overdueLine(weeks, freq, days) {
  return `　${[fmtSince(weeks), `${freq ? `目安（${freq}）` : '目安'}を${fmtOverdue(days)}過ぎています`].filter(Boolean).join('・')}`;
}

function soonLine(weeks, freq) {
  return `　${[fmtSince(weeks), freq ? `目安は${freq}` : ''].filter(Boolean).join('・')}`;
}

/**
 * 通知本文を組み立てる。
 * @param {Array} booking  予約まだ（{axis, custom_icon, name, weeksSince, freq, overdueDays}）
 * @param {Array} reminder 予約済み（{axis, custom_icon, name, next_visit, diff}）
 * @param {Function} resolveAxis  軸→{icon,label} を返す関数（lib/log-axes.js のもの）
 * @param {Object} opts    { trackId, monthlyNudge }
 *   monthlyNudge: 'diagnosis' | 'mirror' | null
 *   その月の最初の通知にだけ、Me Scan / Mirror への一文を1行添える
 */
export function buildLogMessage(booking, reminder, resolveAxis, opts = {}) {
  const v = COPY;
  const lines = [];
  const hasOverdue = booking.some(b => b.overdueDays > 0);

  if (booking.length) {
    lines.push(pickByDay(hasOverdue ? v.head.overdue : v.head.soon));
    lines.push('');

    booking.forEach((b, i) => {
      const def = resolveAxis(b.axis, b.custom_icon);
      lines.push(`${def.icon} ${def.label}（${b.name}）`);
      const detail = b.overdueDays > 0
        ? overdueLine(b.weeksSince, b.freq, b.overdueDays)
        : soonLine(b.weeksSince, b.freq);
      if (detail.trim()) lines.push(detail);
      // ひとことは先頭の1件にだけ添える（全部に付けるとくどい）。
      // flavor文は来店前提（「髪が伸びる」等）のため、買う記録には付けない。
      if (i === 0 && b.entry_type !== 'purchase') {
        const f = axisFlavor(b.axis, booking.length);
        if (f) lines.push(`　— ${f}`);
      }
    });

    lines.push('');
    const tail = pickByDay(hasOverdue ? v.tail.overdue : v.tail.soon);
    if (tail) lines.push(tail);
  }

  if (reminder.length) {
    if (booking.length) {
      lines.push('');
      lines.push(v.bridge);
    } else {
      lines.push(pickByDay(v.head.reminder));
    }
    lines.push('');
    for (const r of reminder) {
      const def = resolveAxis(r.axis, r.custom_icon);
      const when = r.diff < 0 ? `${-r.diff}日過ぎています`
        : r.diff === 0 ? '本日'
        : r.diff === 1 ? '明日'
        : `${r.diff}日後`;
      lines.push(`${def.icon} ${def.label}（${r.name}）— ${when} ${r.next_visit}`);
    }
    const tail = pickByDay(reminder.some(r => r.diff < 0) ? v.tail.passed : v.tail.reminder);
    if (tail) { lines.push(''); lines.push(tail); }
  }

  lines.push('');
  lines.push('▸ 記録をつける\nhttps://www.fineme.me/mypage/log');

  // 月1回だけ、地図（Me Scan）か現在地（Mirror）の一文を添える。
  // 両方済んでいる月は何も足さない＝送るものが無ければ静かにする。
  const nudgeDef = MONTHLY_NUDGE[opts.monthlyNudge];
  if (nudgeDef) {
    lines.push('');
    lines.push('- - -');
    lines.push(`${nudgeDef}\n▸ ${monthlyNudgeUrl(opts.monthlyNudge, opts.trackId)}`);
  }
  return lines.join('\n');
}

// ── 通知の頻度 ──────────────────────────────
// うるさく感じてブロックされたら元も子もない（でお指摘 2026-07-26）。
// 既定はこちらの推奨。マイページで変えられる。
export const NOTIFY_LEVELS = {
  often:  { id: 'often',  label: 'こまめに', description: '早めに知らせて、過ぎたら4日おき', leadDays: 7, overdueInterval: 4,  reminderGuard: 7 },
  normal: { id: 'normal', label: 'おすすめ', description: '5日前から。過ぎたら週1回',        leadDays: 5, overdueInterval: 7,  reminderGuard: 10 },
  few:    { id: 'few',    label: '控えめ',   description: '直前だけ。過ぎたら2週に1回',      leadDays: 3, overdueInterval: 14, reminderGuard: 14 },
  off:    { id: 'off',    label: '止める',   description: 'LINEには送らない',                leadDays: 0, overdueInterval: 0,  reminderGuard: 0 },
};
export const DEFAULT_NOTIFY_LEVEL = 'normal';

export function getNotifyLevel(levelId) {
  return NOTIFY_LEVELS[levelId] || NOTIFY_LEVELS[DEFAULT_NOTIFY_LEVEL];
}
