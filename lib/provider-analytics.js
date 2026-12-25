// 店舗管理画面「分析」の集計（2026-12-25 渡邉指示でMVP実装）。
// 設計案: workspace/goals/fineme-10/files/Fineme分析画面_設計案_2026-12-25.md
//
// 核は2つ：リピートの健康診断（KPI・ファネル）と、今日の行動リスト。
// 定義は接客の引き出し（lib/service-memo.js）と揃える：
//   来店 = 来店済み予約（status visited）とカルテ来店記録。同じ日の重複は1来店。
//   顧客 = user_id（手動顧客は紐付け先 user_id に寄せる）。名前だけの予約は名前で同一人物。
// 率はコホート（初回来店した集団）で見る。判定に必要な期間が過ぎていない人は
// 分母から外す（打ち切り）。%だけでなく人数を必ず返す。
import { addDays, daysBetween } from '@/lib/service-memo';

const rate = b => (b.n ? Math.round((b.hit / b.n) * 1000) / 10 : null);
const withRate = b => ({ n: b.n, hit: b.hit, rate: rate(b), small: b.n > 0 && b.n < 10 });

function median(nums) {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

// customers: [{ key, user_id, manual_id, name, visits: [{date, staff_name}], nextBooking: 'YYYY-MM-DD'|null,
//               packages: [{name, remaining, expires_at, review: 'estimated'|'unknown'|null}] }]
export function computeAnalytics(customers, { today, cycleDays = 56, noVisitDays = 90, recentNudgeKeys = new Set() } = {}) {
  const cycle = Math.max(7, cycleDays || 56);
  const secondWindow = Math.round(cycle * 1.5);
  const regularWindow = cycle * 3;

  const people = (customers || [])
    .map(c => {
      const dates = [...new Set((c.visits || []).map(v => v.date).filter(d => d && d <= today))].sort();
      const staffByDate = {};
      (c.visits || []).forEach(v => { if (v.date && v.staff_name && !staffByDate[v.date]) staffByDate[v.date] = v.staff_name; });
      const gaps = [];
      for (let i = 1; i < dates.length; i++) gaps.push(daysBetween(dates[i - 1], dates[i]));
      return {
        ...c,
        dates,
        visitCount: dates.length,
        first: dates[0] || null,
        last: dates[dates.length - 1] || null,
        lastStaff: dates.length ? staffByDate[dates[dates.length - 1]] || null : null,
        ownInterval: median(gaps.filter(g => g > 0)),
      };
    })
    .filter(p => p.visitCount > 0);

  // ---- KPI ----
  const second = { n: 0, hit: 0 };
  const secondPrev = { n: 0, hit: 0 }; // 前期間（初回来店が180〜360日前）との差用
  const regular = { n: 0, hit: 0 };
  const regularPrev = { n: 0, hit: 0 };
  const cohortCut = addDays(today, -180);
  const cohortCutPrev = addDays(today, -360);
  people.forEach(p => {
    if (addDays(p.first, secondWindow) <= today) {
      const hit = p.visitCount >= 2 && daysBetween(p.first, p.dates[1]) <= secondWindow;
      const b = p.first >= cohortCut ? second : p.first >= cohortCutPrev ? secondPrev : null;
      if (b) { b.n++; if (hit) b.hit++; }
    }
    if (addDays(p.first, regularWindow) <= today) {
      const hit = p.visitCount >= 3;
      const b = p.first >= cohortCut ? regular : p.first >= cohortCutPrev ? regularPrev : null;
      if (b) { b.n++; if (hit) b.hit++; }
    }
  });

  // 周期内再来率：直近3か月の来店のうち、その人の通常間隔（無ければ推奨周期）以内に
  // 次の来店・予約が入った割合。間隔がまだ過ぎていない来店は判定保留で分母から外す。
  const cycleReturn = { n: 0, hit: 0 };
  const from90 = addDays(today, -90);
  people.forEach(p => {
    const interval = p.ownInterval || cycle;
    p.dates.forEach((d, i) => {
      if (d < from90) return;
      const next = p.dates[i + 1] || (p.nextBooking && p.nextBooking > d ? p.nextBooking : null);
      if (next) {
        cycleReturn.n++;
        if (daysBetween(d, next) <= interval) cycleReturn.hit++;
      } else if (addDays(d, interval) <= today) {
        cycleReturn.n++; // 間隔を過ぎても次が無い
      }
    });
  });

  const dormant = { n: people.length, hit: people.filter(p => daysBetween(p.last, today) >= noVisitDays).length };

  const diff = (cur, prev) => (cur.n >= 10 && prev.n >= 10 ? Math.round((rate(cur) - rate(prev)) * 10) / 10 : null);
  const kpis = [
    { key: 'second', label: '2回目来店率', ...withRate(second), diff: diff(second, secondPrev),
      def: `初回来店から${secondWindow}日（推奨周期${cycle}日×1.5）以内に2回目が来た割合。直近180日に初回来店し、判定できる期間が過ぎた方だけが分母です` },
    { key: 'regular', label: '常連化率', ...withRate(regular), diff: diff(regular, regularPrev),
      def: `初回来店から3回目まで到達した割合。初回から${regularWindow}日（推奨周期×3）が過ぎた方だけが分母です` },
    { key: 'cycle', label: '周期内再来率', ...withRate(cycleReturn), diff: null,
      def: '直近3か月の来店のうち、いつもの間隔（記録が無い方は推奨周期）以内に次の来店・予約が入った割合' },
    { key: 'dormant', label: '休眠率', ...withRate(dormant), diff: null,
      def: `来店履歴のある方のうち、最終来店から${noVisitDays}日（休眠判定の設定）以上空いている割合` },
  ];

  // ---- ファネル ----
  const stages = [1, 2, 3, 5, 10];
  const funnel = stages.map((stage, i) => {
    const reached = people.filter(p => p.visitCount >= stage).length;
    let conv = null;
    if (i > 0) {
      const prevStage = stages[i - 1];
      // 判定可能：前段に到達し、次段までの猶予（推奨周期×1.5×段差）が過ぎた、または既に到達
      const judgeable = people.filter(p => p.visitCount >= prevStage &&
        (p.visitCount >= stage || addDays(p.first, Math.round(cycle * 1.5 * (stage - 1))) <= today));
      const hit = judgeable.filter(p => p.visitCount >= stage).length;
      conv = { n: judgeable.length, hit, rate: rate({ n: judgeable.length, hit }) };
    }
    return { stage, reached, conv };
  });
  let funnelNote = null;
  const drops = funnel.slice(1).filter(f => f.conv && f.conv.n >= 10 && f.conv.rate != null);
  if (drops.length) {
    const worst = drops.reduce((a, b) => (b.conv.rate < a.conv.rate ? b : a));
    const prevStage = stages[stages.indexOf(worst.stage) - 1];
    funnelNote = `${prevStage}回目から${worst.stage}回目で一番離れています（${worst.conv.n}人中${worst.conv.hit}人が到達）。` +
      (worst.stage === 2 ? '会計時の次回予約の一言が効く段です。' : 'この段の方への声かけが効くところです。');
  }

  // ---- 今日の行動リスト ----
  let reviewPackageCount = 0;
  const actions = [];
  people.forEach(p => {
    if (p.nextBooking && p.nextBooking >= today) return; // 次回予約あり
    const daysSince = daysBetween(p.last, today);
    const interval = p.ownInterval || cycle;
    const reasons = [];
    let score = 0;

    const expiring = (p.packages || []).filter(pk => {
      if (pk.review) { reviewPackageCount++; return false; } // 推測/要確認は事実として混ぜない
      return pk.remaining > 0 && pk.expires_at && pk.expires_at >= today && daysBetween(today, pk.expires_at) <= 30;
    });
    expiring.forEach(pk => {
      reasons.push({ kind: 'package', text: `回数券「${pk.name}」の期限まであと${daysBetween(today, pk.expires_at)}日・残り${pk.remaining}回` });
      score += 40 + (30 - daysBetween(today, pk.expires_at));
    });

    if (p.visitCount === 1 && daysSince > cycle && daysSince <= noVisitDays * 2) {
      reasons.push({ kind: 'first', text: `初回来店から${daysSince}日・2回目なし` });
      score += 30 + Math.min(30, (daysSince / cycle) * 10);
    } else if (p.visitCount >= 2 && daysSince > interval * 1.2 && daysSince <= noVisitDays * 2) {
      const over = daysSince - interval;
      reasons.push({ kind: 'overdue', text: `いつもの周期（約${interval}日）を${over}日超過` });
      score += 20 + Math.min(40, (daysSince / interval) * 15) + Math.min(20, p.visitCount * 2);
    }

    if (!reasons.length) return;
    const nudgedRecently = recentNudgeKeys.has(p.key) || (p.user_id && recentNudgeKeys.has(`u:${p.user_id}`));
    if (nudgedRecently) score -= 50; // 直近で声かけ済みは下げる（しつこくしない）
    actions.push({
      key: p.key, user_id: p.user_id || null, manual_id: p.manual_id || null,
      name: p.name || '（名前未登録）', visitCount: p.visitCount,
      lastVisit: p.last, daysSince, staffName: p.lastStaff,
      reasons, score: Math.round(score), nudgedRecently,
    });
  });
  actions.sort((a, b) => b.score - a.score);

  return {
    cycleDays: cycle, noVisitDays, secondWindow,
    customerCount: people.length,
    kpis, funnel, funnelNote,
    actions: actions.slice(0, 10),
    actionTotal: actions.length,
    reviewPackageCount,
  };
}
