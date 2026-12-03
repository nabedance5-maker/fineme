// New Me Log で来店・購入を記録／取り消した時の、親の記録（last_visit・next_visit）の決め方。
// 画面（未ログイン）・API・LINEの3か所で同じ判定を使う（渡邉承認 2026-12-03）。
// 日付はすべて 'YYYY-MM-DD'。

/**
 * 記録した後の状態。
 * - 「前回」は一番新しい日のまま（古い日を後から記録しても戻さない）
 * - 過去の日を記録しただけで、予約日がまだ先なら予約日を残す。
 *   今日の記録・予約日以降の記録・予約日が過ぎている時は、予約は済んだものとして空にする
 */
export function afterRecord(log, date, today) {
  const last = log?.last_visit ? String(log.last_visit).slice(0, 10) : null;
  const next = log?.next_visit ? String(log.next_visit).slice(0, 10) : null;
  const newest = !last || date >= last;
  return {
    last_visit: newest ? date : last,
    next_visit: next && date < today && next >= today ? next : null,
    newest,
  };
}

/** date の記録を1件消した後の「前回」。remaining は消した後に残る日付 */
export function lastVisitAfterRemove(log, date, remaining) {
  const last = log?.last_visit ? String(log.last_visit).slice(0, 10) : null;
  if (last !== date) return last;
  return remaining.map(d => String(d).slice(0, 10)).sort().pop() || null;
}
