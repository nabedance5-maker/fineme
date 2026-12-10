// POST /api/provider/memberships/[id]/change → 会員プランの休会・再開・プラン変更・退会・退会の取り消し
// （でお要望 2026-10-19：hacomono差分 #4）。お客様の申請（request_id）を承認する時もここを使う。
// kind:'decline' は申請をお断りするだけ（Stripeは触らない）。
export const dynamic = 'force-dynamic';
import Stripe from 'stripe';
import { getSupabase } from '@/lib/supabase';
import { withAudit } from '@/lib/activity-log';
import { memberAuth } from '@/lib/provider-members';
import { planLockedResponse } from '@/lib/plan-features';
import { applyMembershipChange, changeErrorMessage, CHANGE_LABEL } from '@/lib/membership-changes';
import { syncManagedDiscount } from '@/lib/membership-billing-sync';
import { resolveLineTarget } from '@/lib/line-channel';
import { sendLinePush } from '@/lib/line-push';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });
const stripe = () => (process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null);
const ymd = d => (d ? d.replace(/-/g, '/') : '');

async function __POST(request, { params }) {
  const { id } = await params;
  const a = await memberAuth(request);
  if (!a) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const { data: prov } = await supabase.from('providers').select('id, name, plan').eq('id', a.provider.id).single();
  { const locked = planLockedResponse(prov, 'membership_enrollment'); if (locked) return locked; }
  const body = await request.json().catch(() => ({}));

  const { data: m } = await supabase.from('provider_memberships').select('*').eq('id', id).eq('provider_id', prov.id).maybeSingle();
  if (!m) return Response.json({ error: '会員が見つかりません' }, { status: 404 });

  // 適用待ち（締め日統一で予定された休会・プラン変更）の取り消し。Stripe・契約はまだ変わっていないので、記録だけ戻す
  if (body.kind === 'scheduled_cancel') {
    const { data: row } = await supabase.from('provider_membership_changes').select('*').eq('id', body.request_id).eq('membership_id', m.id).maybeSingle();
    if (!row || row.status !== 'scheduled') return Response.json({ error: '取り消せる予定が見つかりません' }, { status: 409 });
    await supabase.from('provider_membership_changes').update({ status: 'withdrawn', operator, decided_at: now }).eq('id', row.id);
    return Response.json({ ok: true });
  }

  let req = null;
  if (body.request_id) {
    const { data } = await supabase.from('provider_membership_changes').select('*').eq('id', body.request_id).eq('membership_id', m.id).maybeSingle();
    if (!data || data.status !== 'requested') return Response.json({ error: 'この申請はすでに対応済みです' }, { status: 409 });
    req = data;
  }
  const operator = a.user.fineme_member?.name || 'オーナー';
  const now = new Date().toISOString();

  if (body.kind === 'decline') {
    if (!req) return Response.json({ error: '申請が見つかりません' }, { status: 404 });
    await supabase.from('provider_membership_changes').update({ status: 'declined', store_note: body.note || null, operator, decided_at: now }).eq('id', req.id);
    await notifyCustomer(m, prov, `${prov.name}より：${CHANGE_LABEL[req.kind]}のお申し込みについて、今回はお受けできませんでした。${body.note ? `\n${body.note}` : ''}\n詳しくは店舗にお問い合わせください。`);
    return Response.json({ ok: true });
  }

  const kind = req ? req.kind : body.kind;
  const opts = {
    kind,
    to_plan_id: body.to_plan_id ?? req?.to_plan_id,
    timing: body.timing ?? req?.timing,
    date: body.date ?? req?.effective_date,
    pause_until: body.pause_until ?? req?.pause_until,
    // 休会費（2026-11-28）：店舗が休会の時に金額を決められる。お客様の申請の承認ではお店の設定の金額
    pause_fee: req ? undefined : body.pause_fee,
    // 休会中も続けるオプション（会員のオプションのID）。お客様の申請の承認ではお店の設定どおり
    keep_option_item_ids: req || !Array.isArray(body.keep_option_item_ids) ? undefined : body.keep_option_item_ids.slice(0, 50),
    reason: body.reason ?? req?.reason,
    requested_at: req?.created_at || null, // 退会の締め日はお客様が申請した日で判定する
    option_id: body.option_id, item_id: body.item_id, discount_id: body.discount_id,
  };
  let result;
  try {
    result = await applyMembershipChange(supabase, stripe(), m, opts);
  } catch (e) {
    return Response.json({ error: changeErrorMessage(e) }, { status: e.status || 500 });
  }

  // 締め日統一（2026-12-10）：休会・プラン変更が「適用待ち」になった時は、まだ契約も請求も変わっていない。
  // 記録は scheduled として残し、割引の付け直しもしない（適用する時に cron が行う）
  const scheduled = !!result.scheduled;
  if (!scheduled) {
    // 月額・割引・休会が変わったので、次の請求に入れる割引の明細を付け直し、次の請求を見積もりで点検する
    // （Fineme が割引を入れる会員だけ。退会で次の請求が無い時は何もしない）
    try { await syncManagedDiscount(supabase, stripe(), m.id); } catch (e) { console.error('[membership change] discount sync', e?.message); }
  }

  const rec = {
    status: scheduled ? 'scheduled' : 'applied', from_plan_id: result.from_plan_id ?? m.plan_id, to_plan_id: result.to_plan_id ?? null,
    timing: opts.timing || null, effective_date: result.effective_date, pause_until: kind === 'pause' ? opts.pause_until || null : null,
    operator, decided_at: now, detail: result.detail || null,
    // 適用待ちの休会は、承認した時点の休会費・続けるオプションを記録に残す（cron が期日にその内容で適用する。
    // supabase-membership-changes-pause-options.sql が必要）
    ...(scheduled && kind === 'pause' ? { pause_fee: result.pause_fee ?? null, keep_option_item_ids: result.pause_keep_option_item_ids || [] } : {}),
  };
  const { error: recError } = req
    ? await supabase.from('provider_membership_changes').update(rec).eq('id', req.id)
    : await supabase.from('provider_membership_changes').insert({ ...rec, provider_id: prov.id, membership_id: m.id, kind, reason: opts.reason || null, requested_by: 'store' });
  if (recError) {
    console.error('[membership change] record save', recError.message);
    // 適用待ちは記録が残らなければ何も起きていないのと同じなので、黙って成功にせずエラーで返す
    // （カラム追加のSQLが未実行の環境ではここで止まる。即時反映への化け込みはしない）
    if (scheduled) return Response.json({ error: '適用待ちの保存に失敗しました。時間をおいてもう一度お試しください' }, { status: 500 });
  }

  // お客様へのお知らせ（申請への返事のときは必ず、店舗の操作のときも休会・退会など契約が変わる操作は伝える）
  const { data: toPlan } = rec.to_plan_id ? await supabase.from('provider_membership_plans').select('name').eq('id', rec.to_plan_id).maybeSingle() : { data: null };
  const msg = scheduled ? {
    pause: `休会を受け付けました。${result.detail || ''}${result.pause_fee > 0 ? `休会中は、月会費のかわりに休会費（月額¥${result.pause_fee.toLocaleString()}）をお支払いいただきます。` : '休会中の月会費はかかりません。'}${opts.pause_until ? `再開は${ymd(opts.pause_until)}の予定です。` : ''}${(result.kept_options || []).length ? `オプション（${result.kept_options.join('・')}）は休会中も続きます。` : ''}${(result.stopped_options || []).length ? `オプション（${result.stopped_options.join('・')}）は休会中は止まります。` : ''}`,
    plan_change: `プラン変更を受け付けました。${result.detail || ''}変更先は「${toPlan?.name || ''}」です。`,
  }[kind] : {
    pause: `休会を受け付けました。${opts.pause_until ? `${ymd(opts.pause_until)}に再開します。` : '再開のご希望はお店にお伝えください。'}${result.pause_fee > 0 ? `休会中は、月会費のかわりに休会費（月額¥${result.pause_fee.toLocaleString()}）をお支払いいただきます（次回の引き落としから）。` : '休会中の月会費はかかりません。'}${(result.kept_options || []).length ? `オプション（${result.kept_options.join('・')}）は休会中も続きます。` : ''}${(result.stopped_options || []).length ? `オプション（${result.stopped_options.join('・')}）は休会中は止まります。` : ''}`,
    resume: '休会から再開しました。次回から月会費の引き落としが再開します。',
    plan_change: `プランを「${toPlan?.name || ''}」に変更しました（${ymd(result.effective_date)}から新しい月額）。`,
    cancel: `退会を受け付けました。${result.detail ? `（${result.detail}）` : `${ymd(result.effective_date)}で退会となります。`}これまでのご利用ありがとうございました。`,
    cancel_undo: '退会のご予定を取り消しました。引き続きご利用いただけます。',
    option_add: `オプション「${result.detail}」を追加しました（次回の引き落としから）。`,
    option_remove: `オプション「${result.detail}」を外しました（次回の引き落としから）。`,
    discount_apply: `月会費に「${result.detail}」の割引を適用しました。`,
  }[kind];
  if (msg) await notifyCustomer(m, prov, `${prov.name}より：${msg}`);

  return Response.json({ ok: true, ...result });
}

async function notifyCustomer(m, prov, text) {
  try {
    const { data: profile } = await supabase.from('profiles').select('line_user_id').eq('id', m.user_id).maybeSingle();
    const target = await resolveLineTarget(supabase, { providerId: prov.id, userId: m.user_id, fallbackLineUserId: profile?.line_user_id });
    if (target?.lineUserId) await sendLinePush(target.lineUserId, text, target.token);
  } catch (e) { console.error('[membership change notify]', e?.message); }
}

export const POST = withAudit(__POST);
