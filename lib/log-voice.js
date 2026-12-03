// New Me Log の LINE通知の文面（Fineme公式LINE）。
//
// 標準の日本語で、敬語だけど硬くならないように「！」や柔らかい言い回しを使う（渡邉指示 2026-12-03）。以前は大航海の世界観に合わせた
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
      'こんにちは！そろそろの時期が近づいてきましたよ！',
      '次の予定、そろそろ考えてみませんか？',
      'そろそろいいタイミングかもしれません！',
    ],
    overdue: [
      '前回から少し間が空いてきましたね！',
      'そろそろ、次の予定を決めてみませんか？',
      '最近お忙しかったですか？そろそろの時期になりましたよ！',
    ],
    reminder: [
      '予定日のお知らせです！',
      'ご予定の確認です！',
    ],
  },
  tail: {
    soon: [
      '早めに決めておくと、あとがラクですよ！',
      '今のうちに予定を入れておくと安心です！',
    ],
    overdue: [
      '今からでも全然間に合いますよ！',
      '気づいた今日が、ちょうどいいタイミングです！',
      '焦らなくて大丈夫です。ご都合のいいときに、予定を決めてみてくださいね！',
    ],
    reminder: [
      'お忘れのないように、チェックしておいてくださいね！',
      '日時に変更がないか、念のため見ておいてくださいね！',
    ],
    passed: ['もう済んでいたら、記録をつけておきましょう！日程が変わった場合は、予定日を直しておいてくださいね。'],
  },
  bridge: '登録済みの予定もお知らせしておきますね！',
  flavor: {
    hair: ['整えたての日の気分、思い出してみてください！', '髪が整うと、全体の印象もぐっと変わりますよ！'],
    eyebrow: ['眉が整うと、顔の印象が変わりますよ！', '短い時間でも、印象が変わりやすいところです！'],
    skin: ['季節の変わり目は、お肌もゆらぎやすいですよね', 'お肌は、毎日の積み重ねが出るところですよね'],
    nail: ['手元って、自分でいちばんよく見えるところですよね', '指先が整うと、気分も上がりますよ！'],
    eyelash: ['目元が整うと、印象も変わりますよ！'],
    body: ['続けた分だけ、少しずつ変わっていきますよ！', '無理のないペースでいきましょう！'],
    teeth: ['笑ったときの口元、意外と印象に残りますよね'],
    hairremoval: ['整えておくと、毎日のお手入れがラクになりますよ！'],
    headspa: ['頭がすっきりすると、気分も軽くなりますよ！'],
    posture: ['姿勢が整うと、全体の印象も変わりますよ！'],
    makeup: ['道具の見直しも、いい気分転換になりますよ！'],
    [GENERIC]: ['整えておくと、あとがラクですよ！', '無理のないペースでいきましょう！'],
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
  diagnosis: 'Me Scan（外見磨きタイプ診断・無料・約3分）で、どこから始めるといいかが分かりますよ！',
  mirror: 'Fineme Mirror（写真AI外見診断）で、写真1枚から今の印象をチェックできますよ！',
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
  return `　${[fmtSince(weeks), `${freq ? `目安の「${freq}」` : '目安'}を${fmtOverdue(days)}ほど過ぎたところです`].filter(Boolean).join('！')}`;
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
