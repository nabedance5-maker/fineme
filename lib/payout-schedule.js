// 入金スケジュール（Stripe Connect の settings.payouts.schedule）
// 日本のアカウントは日次不可。既定は毎週金曜日を明示設定する（2026-12-18 でお確定：お店が管理画面で選べる）。
// Stripe公式ドキュメントでは日本アカウントの既定は「手動」とされ、明示設定しないと口座に入金されない恐れがあるため。

export const DEFAULT_PAYOUT_SCHEDULE = { interval: 'weekly', weekly_anchor: 'friday' };
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
export const WEEKDAY_LABELS = { monday: '月曜日', tuesday: '火曜日', wednesday: '水曜日', thursday: '木曜日', friday: '金曜日', saturday: '土曜日', sunday: '日曜日' };

// 店主が選んだ内容を検証して Stripe へ渡す形にする。不正なら null。
export function normalizePayoutSchedule(input) {
  if (!input || typeof input !== 'object') return null;
  if (input.interval === 'weekly') {
    return WEEKDAYS.includes(input.weekly_anchor) ? { interval: 'weekly', weekly_anchor: input.weekly_anchor } : null;
  }
  if (input.interval === 'monthly') {
    const day = Math.floor(Number(input.monthly_anchor));
    return day >= 1 && day <= 31 ? { interval: 'monthly', monthly_anchor: day } : null;
  }
  return null;
}

// Stripeアカウントから現在のスケジュールを取り出す（未設定は null）
export function scheduleOf(account) {
  const s = account?.settings?.payouts?.schedule;
  if (!s?.interval) return null;
  return {
    interval: s.interval,
    weekly_anchor: s.weekly_anchor || null,
    monthly_anchor: s.monthly_anchor || null,
  };
}

export function describePayoutSchedule(s) {
  if (!s) return '未設定';
  if (s.interval === 'weekly') return `毎週${WEEKDAY_LABELS[s.weekly_anchor] || ''}`;
  if (s.interval === 'monthly') return `毎月${s.monthly_anchor}日`;
  if (s.interval === 'manual') return '手動（自動では入金されません）';
  return s.interval;
}

// 既存アカウントへの既定適用：手動・未設定で、かつ店が自分で選んだ記録（metadata）が無い場合だけ。
// 店が管理画面で保存したら metadata.fineme_payout_schedule='set' を付け、以後は上書きしない。
export function needsDefaultSchedule(account) {
  const s = scheduleOf(account);
  if (account?.metadata?.fineme_payout_schedule === 'set') return false;
  return !s || s.interval === 'manual';
}

export async function applyDefaultScheduleIfNeeded(stripe, account) {
  if (!needsDefaultSchedule(account)) return account;
  try {
    return await stripe.accounts.update(account.id, {
      settings: { payouts: { schedule: DEFAULT_PAYOUT_SCHEDULE } },
      metadata: { ...(account.metadata || {}), fineme_payout_schedule: 'set' },
    });
  } catch (err) {
    console.error('[payout-schedule] default apply failed', err?.message);
    return account;
  }
}
