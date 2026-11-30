// 画面をまたいで出す数字（2026-11-30 再評価：画面ごとに数字と説明が食い違っていた）。
// どの画面も、ここで作った同じ数字・同じ定義を使う：
//   setup   ：初期設定の進み具合（lib/setup-status.js＝初期設定ガイド・ウィザードと同じ判定）。「全体」と「公開までの必須」を名前を分けて持つ
//   rebook  ：会計時の次回予約率（lib/service-memo.js の rebookStats＝接客の引き出しと同じ定義）
//   customers：顧客の人数（lib/customer-count.js＝顧客一覧の「すべて」と同じ数え方）
//   lineLinked：そのうちお店の公式LINEと連携済みの方（顧客一覧の「お店のLINE」の印と同じ方）
// 件数だけを返し、お客様の名前などは返さない。
import { loadSetupState } from '@/lib/setup-status';
import { rebookStats, addDays, jstToday, ACTIVE_STATUSES } from '@/lib/service-memo';

export function setupProgress(steps = []) {
  const launch = steps.filter(s => s.phase === 'launch');
  return {
    done: steps.filter(s => s.status === 'done').length,
    total: steps.length,
    launchDone: launch.filter(s => s.status === 'done').length,
    launchTotal: launch.length,
  };
}

export async function loadRebook(db, providerId, days = 90) {
  const today = jstToday();
  const rows = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data } = await db.from('reservations')
      .select('id, user_id, user_name, status, staff_id, reserved_date, confirmed_date, counter_date, created_at')
      .eq('provider_id', providerId).in('status', ACTIVE_STATUSES).gte('reserved_date', addDays(today, -days - 1))
      .order('id', { ascending: true }).range(from, from + 999);
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const r = rebookStats(rows, { today, days });
  return { n: r.n, hit: r.hit, rate: r.n ? Math.round((r.hit / r.n) * 1000) / 10 : null, from: r.from, to: r.to, days };
}

export async function storeNumbers(db, provider) {
  const [st, rebook] = await Promise.all([
    loadSetupState(db, provider.id).catch(() => null),
    loadRebook(db, provider.id).catch(() => null),
  ]);
  return {
    setup: st ? setupProgress(st.steps) : null,
    customers: st ? st.status.customers : null,
    lineLinked: st ? st.lineLinked : null,
    rebook,
  };
}
