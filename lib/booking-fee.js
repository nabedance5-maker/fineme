// 指名料の実効判定（2026-12-25 渡邉要望：開始日指定）
// provider_staff.booking_fee（円）＋ booking_fee_start_date（date・null可）
// - 開始日がnull → 従来どおり常時有効（既存店舗に影響なし）
// - 開始日あり → 来店日（予約した日ではない）が開始日以降の予約だけ指名料が付く。
//   例：2月に3月1日来店を予約したら指名料あり。2月来店なら指名料なし（表示もしない）。
// 表示・記録の全箇所でこの関数を使うこと（判定を散らさない）。

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// staff: { booking_fee, booking_fee_start_date } / visitDate: 'YYYY-MM-DD'（不明ならnull）
// 戻り値: その来店日に実際に付く指名料（円）。0なら表示しない。
export function effectiveBookingFee(staff, visitDate) {
  const fee = Math.max(0, Number(staff?.booking_fee) || 0);
  if (!fee) return 0;
  const start = staff?.booking_fee_start_date;
  if (!start || !DATE_RE.test(String(start).slice(0, 10))) return fee;
  // 来店日が分からない時は「今日（JST）」で判定する（表示の初期状態用）
  const visit = visitDate && DATE_RE.test(String(visitDate).slice(0, 10))
    ? String(visitDate).slice(0, 10)
    : new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  return visit >= String(start).slice(0, 10) ? fee : 0;
}

// 入力値の正規化：'YYYY-MM-DD' か null（解除）。不正な値は undefined（受け付けない）
export function normalizeBookingFeeStartDate(v) {
  if (v === null || v === '') return null;
  const s = String(v).slice(0, 10);
  if (!DATE_RE.test(s)) return undefined;
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return undefined;
  return s;
}
