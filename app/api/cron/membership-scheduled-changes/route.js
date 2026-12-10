// GET /api/cron/membership-scheduled-changes
// 締め日統一（2026-12-10）：承認済みで「適用待ち（status='scheduled'）」の休会・プラン変更を、
// 適用開始の請求日の前日に Stripe へ適用する。Vercel Cron（毎日 0:30 JST = 15:30 UTC）。
// 請求はその日の9:00 JSTに作られるため、前日のうちに明細を差し替えておけば、
// 対象の請求から新しい内容（プランの月額／休会費・請求なし）になる。
// 適用に失敗したものは scheduled のまま残し、翌日また試す（結果はこのレスポンスとログに残す）。
import Stripe from 'stripe';
import { getSupabase } from '@/lib/supabase';
import { applyMembershipChange } from '@/lib/membership-changes';
import { syncManagedDiscount } from '@/lib/membership-billing-sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const jstToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export async function GET(request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const db = getSupabase();
  const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;
  // 適用開始の請求日が「明日まで」のものを対象にする（前日に差し替えるため）
  const limit = addDays(jstToday(), 1);
  const { data: rows, error } = await db.from('provider_membership_changes')
    .select('*').eq('status', 'scheduled').lte('effective_date', limit)
    .order('effective_date', { ascending: true }).limit(100);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const out = { applied: 0, skipped: 0, errors: 0 };
  for (const row of rows || []) {
    try {
      const { data: m } = await db.from('provider_memberships').select('*').eq('id', row.membership_id).maybeSingle();
      if (!m || m.status !== 'active') { out.skipped++; continue; }
      if (m.cancel_at && m.cancel_at <= row.effective_date) { out.skipped++; continue; } // 退会の方が先に効く
      if (row.kind === 'pause' && m.paused_at) { out.skipped++; continue; } // すでに休会中
      const result = await applyMembershipChange(db, stripe, m, {
        kind: row.kind,
        to_plan_id: row.to_plan_id,
        pause_until: row.pause_until,
        // 適用待ちの休会は、承認した時点の休会費・続けるオプションで適用する（今のお店の設定に寄せない）。
        // 記録が無い（カラム追加前に作られた予定）は undefined にして、お店の設定どおりに適用する
        ...(row.kind === 'pause' ? {
          pause_fee: row.pause_fee ?? undefined,
          keep_option_item_ids: Array.isArray(row.keep_option_item_ids) ? row.keep_option_item_ids : undefined,
        } : {}),
        timing: 'period_end',
        apply_scheduled: true, // 締め日判定はせず、その場で適用する
        requested_at: row.created_at,
      });
      await db.from('provider_membership_changes').update({
        status: 'applied',
        effective_date: result.effective_date || row.effective_date,
        detail: result.detail || row.detail,
      }).eq('id', row.id).eq('status', 'scheduled');
      // 割引の明細も次の請求に合わせて付け直す（変更の承認時と同じ後処理）
      try { await syncManagedDiscount(db, stripe, m.id); } catch (e) { console.error('[scheduled changes] discount sync', m.id, e?.message); }
      out.applied++;
    } catch (e) {
      out.errors++;
      console.error('[scheduled changes]', row.id, e?.message);
    }
  }
  return Response.json({ ok: true, ...out });
}
