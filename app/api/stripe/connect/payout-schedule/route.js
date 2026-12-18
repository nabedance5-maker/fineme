// GET/POST /api/stripe/connect/payout-schedule
// お店が入金スケジュール（週次・曜日／月次・日付）を自分で選ぶ（2026-12-18 でお確定）。
// 操作できるのは自店舗の Connect アカウントだけ。
import Stripe from 'stripe';
import { getSupabase } from '@/lib/supabase';
import { normalizePayoutSchedule, scheduleOf, describePayoutSchedule, applyDefaultScheduleIfNeeded } from '@/lib/payout-schedule';

function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

async function resolveProvider(request) {
  const token = request.headers.get('Authorization')?.replace('Bearer ', '');
  if (!token) return { error: Response.json({ error: '認証が必要です' }, { status: 401 }) };
  const supabase = getSupabase();
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return { error: Response.json({ error: '認証エラー' }, { status: 401 }) };
  const { data: provider } = await supabase
    .from('providers')
    .select('id, stripe_connect_id')
    .eq('email', user.email)
    .single();
  return { provider };
}

function payload(account) {
  const schedule = scheduleOf(account);
  return {
    has_account: true,
    details_submitted: !!account.details_submitted,
    payouts_enabled: !!account.payouts_enabled,
    schedule,
    schedule_label: describePayoutSchedule(schedule),
  };
}

export async function GET(request) {
  const stripe = getStripe();
  if (!stripe) return Response.json({ error: 'Stripe は未設定です' }, { status: 503 });
  const { provider, error } = await resolveProvider(request);
  if (error) return error;
  if (!provider?.stripe_connect_id) return Response.json({ has_account: false, schedule: null });
  try {
    let account = await stripe.accounts.retrieve(provider.stripe_connect_id);
    account = await applyDefaultScheduleIfNeeded(stripe, account);
    return Response.json(payload(account));
  } catch (err) {
    console.error('[connect/payout-schedule GET]', err);
    return Response.json({ error: '入金スケジュールを取得できませんでした。時間をおいてもう一度お試しください' }, { status: 500 });
  }
}

export async function POST(request) {
  const stripe = getStripe();
  if (!stripe) return Response.json({ error: 'Stripe は未設定です' }, { status: 503 });
  const { provider, error } = await resolveProvider(request);
  if (error) return error;
  if (!provider?.stripe_connect_id) {
    return Response.json({ error: '先にカード決済の受け取り設定（Stripeの本人確認・口座登録）を始めてください' }, { status: 400 });
  }
  const body = await request.json().catch(() => ({}));
  const schedule = normalizePayoutSchedule(body);
  if (!schedule) return Response.json({ error: '入金スケジュールの指定が正しくありません' }, { status: 400 });
  try {
    const current = await stripe.accounts.retrieve(provider.stripe_connect_id);
    const account = await stripe.accounts.update(provider.stripe_connect_id, {
      settings: { payouts: { schedule } },
      metadata: { ...(current.metadata || {}), fineme_payout_schedule: 'set' },
    });
    return Response.json({ ok: true, ...payload(account) });
  } catch (err) {
    console.error('[connect/payout-schedule POST]', err);
    return Response.json({ error: '入金スケジュールを変更できませんでした。Stripeの本人確認・口座登録が終わっているかご確認ください' }, { status: 500 });
  }
}
