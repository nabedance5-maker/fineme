// POST /api/reservations  - 予約リクエスト作成
// GET  /api/reservations  - 一覧取得（providerId or userId で絞り込み）
import { getSupabase } from '@/lib/supabase';
import { sendReservationCreatedEmails } from '@/lib/email';
import { bookingMessageTemplate, renderBookingMessage } from '@/lib/booking-messages';
import { findOrCreateUser, upsertProfile } from '@/lib/customer-accounts';
import { memberGate } from '@/lib/store-member';
import { nameKeys } from '@/lib/name-match';
import { effectiveBookingFee } from '@/lib/booking-fee';
import { sendLinePush } from '@/lib/line-push';
import { notifyCustomerLine, attributeReferral } from '@/lib/reservation-notify';
import { hasFeature } from '@/lib/feature-flags';
import { getShiftScheduleForRange, isOutsideShift } from '@/lib/shift-availability';
import { isPastBookingCutoff, cutoffDescription, isBeyondHorizon, horizonDays } from '@/lib/booking-cutoff';
import { createDepositCheckout } from '@/lib/reservation-deposit';
import { isClosedWeekday } from '@/lib/closed-weekday';
import { logCustomerActivity } from '@/lib/activity-log';
import { customerEntitlements, checkService, scopeLabel, needsTicket, requiresTicket, hiddenForMember } from '@/lib/booking-eligibility';
import { checkAndAssign, checkAsk } from '@/lib/availability-engine';
import { providerRecipients } from '@/lib/provider-recipients';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

// スパム対策: 同一IPから1分間に5件まで
const _postRateMap = new Map();
function checkPostRateLimit(ip) {
  const now = Date.now();
  const entry = _postRateMap.get(ip) || { count: 0, reset: now + 60000 };
  if (now > entry.reset) { entry.count = 0; entry.reset = now + 60000; }
  entry.count++;
  _postRateMap.set(ip, entry);
  return entry.count <= 5;
}

async function verifyAuth(request) {
  const token = request.headers.get('Authorization')?.replace('Bearer ', '');
  if (!token) return null;
  const { data: { user } } = await getSupabase().auth.getUser(token);
  return user || null;
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const providerId = searchParams.get('providerId');
  const userId = searchParams.get('userId');

  if (!providerId && !userId) {
    return Response.json({ error: 'providerId または userId が必要です' }, { status: 400 });
  }

  const user = await verifyAuth(request);
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  // userIdクエリ: 本人確認
  if (userId && user.id !== userId) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }

  // providerIdクエリ: 掲載者本人確認
  if (providerId) {
    const { data: prov } = await getSupabase()
      .from('providers').select('id').eq('email', user.email).single();
    if (!prov || prov.id !== providerId) {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }
  }

  let query = supabase
    .from('reservations')
    .select('*')
    .order('created_at', { ascending: false });

  if (providerId) query = query.eq('provider_id', providerId);
  if (userId) query = query.eq('user_id', userId);

  const { data, error } = await query;
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data || []);
}

// この枠を実質的に占有している予約ステータス（キャンセル・お断りは除く）
const OCCUPYING_STATUSES = ['pending', 'approved', 'counter_proposed', 'visited'];

export async function POST(request) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!checkPostRateLimit(ip)) {
    return Response.json({ error: 'しばらく時間をおいてから再送信してください' }, { status: 429 });
  }
  const body = await request.json();
  // preferred_date/preferred_time/message はフロントからの名前。DB上は reserved_date/start_time/note
  const { provider_id, message, user_id } = body;
  let { preferred_date, preferred_time } = body;
  // 予約者の名前・連絡先は、ログイン中ならFinemeの登録情報を使う（下で上書き。でお指摘 2026-10-27：
  // 同じアカウントで名前を変えて何度も予約できてしまい、体験メニューを何回も取られて困る）
  let user_name = String(body.user_name || '').trim().slice(0, 60);
  let user_contact = String(body.user_contact || '').trim().slice(0, 120);
  // スタッフ指名予約・即時予約モード（hacomono/STORES網羅計画 Phase 1）。
  // staff_idは申請制・即時予約どちらでも受け付ける（指名だけして日程は店舗と相談、も可）。
  // booking_mode省略時は完全に従来通りの申請制コードパス（既存挙動の回帰防止）。
  const { staff_id, booking_mode, slot_id, referral_code, service_id, package_id } = body;
  const isInstant = booking_mode === 'instant';
  // 要問い合わせの時間への問い合わせ（2026-12-03）。確定せず、予約リクエストとしてお店に届く
  const isAsk = booking_mode === 'ask';
  if (isAsk) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.date || '') || !/^\d{2}:\d{2}/.test(body.start_time || '')) return Response.json({ error: '日時を選んでください' }, { status: 400 });
    preferred_date = body.date; preferred_time = body.start_time.slice(0, 5);
  }

  if (!provider_id) {
    return Response.json({ error: '必須項目が不足しています' }, { status: 400 });
  }
  // 即時予約は「グループレッスンの開催回（slot_id）」か「メニュー×日時（date・start_time）」のどちらか（2026-10-21）
  const { date: instantDate, start_time: instantStart } = body;
  const engineInstant = isInstant && !slot_id && /^\d{4}-\d{2}-\d{2}$/.test(instantDate || '') && /^\d{1,2}:\d{2}/.test(instantStart || '');
  if (isInstant && !slot_id && !engineInstant) {
    return Response.json({ error: '予約する時間を選んでください' }, { status: 400 });
  }

  // 予約時に選んだ使用チケット（でお要望2026-09-27）。本人（user_id）が実際に持っている
  // このお店のチケットかを確認してからでないと信用しない（他人のpackage_idを勝手に
  // 指定されるのを防ぐ）。無効なら黙ってnull扱いにする（必須項目ではないため）。
  // 予約するお客様の本人確認はログインのトークンで行う（でお要望 2026-10-21）。
  // 本文の user_id はトークンの本人と一致する時だけ受け付ける（他人のアカウントに予約を付けられないように）。
  // ログインしていないお客様は、これまで通りアカウントに紐付けないゲスト予約になる。
  const authUser = await verifyAuth(request);
  if (user_id && (!authUser || authUser.id !== user_id)) {
    return Response.json({ error: 'ログインの確認ができませんでした。ページを開き直すか、ログインし直してから予約してください', code: 'auth_mismatch' }, { status: 401 });
  }
  let bookingUserId = authUser?.id || null;
  // 会員登録してから予約するお店（2026-10-28）。ゲストのアカウントを作る前に止める
  { const g = await memberGate(supabase, provider_id, authUser?.id || null); if (g) return Response.json({ error: g.error, code: g.code }, { status: g.status }); }

  // ── 予約者の情報（2026-10-27）──────────────────────────────
  // ・ログイン中：Finemeの登録情報（名前・メール・電話）で予約する。フォームの入力は使わない。
  //   名前がまだ登録されていない時だけ、入力された名前をアカウントに保存して使う。
  // ・ログインしていない：入力されたメールでFinemeのアカウントを用意して予約をひも付け、お店のメンバーに入れる
  //   （でお要望：体験メニューを予約したらそのお店のメンバーに入る）。そのメールがすでにログインしたことのある
  //   アカウントなら、他人のアカウントに予約を付けられないよう、ログインしてからの予約にしてもらう。
  const contactEmail = (user_contact.match(/[^\s/]+@[^\s/]+/) || [])[0] || null;
  const contactPhone = (user_contact.match(/\+?\d[\d-]{8,}/) || [])[0] || null;
  if (authUser) {
    const { data: prof } = await supabase.from('profiles').select('display_name, last_name, first_name, phone').eq('id', authUser.id).maybeSingle();
    const profName = [prof?.last_name, prof?.first_name].filter(Boolean).join(' ') || prof?.display_name || '';
    if (profName) user_name = profName;
    else if (user_name) await supabase.from('profiles').update({ display_name: user_name }).eq('id', authUser.id);
    const realEmail = authUser.email && !authUser.email.endsWith('@line.fineme.me') ? authUser.email : '';
    const phone = prof?.phone || '';
    if (!phone && contactPhone) await supabase.from('profiles').update({ phone: contactPhone }).eq('id', authUser.id);
    user_contact = [realEmail, phone || contactPhone].filter(Boolean).join(' / ') || user_contact;
  } else if (contactEmail) {
    try {
      const { user: acct, existed } = await findOrCreateUser(contactEmail);
      if (existed && acct?.last_sign_in_at) {
        return Response.json({ error: 'このメールアドレスはFinemeに登録済みです。ログインしてから予約してください', code: 'login_required_existing' }, { status: 401 });
      }
      bookingUserId = acct?.id || null;
    } catch (e) { console.error('[reservations] account link', e); }
  }
  if (!user_name || !user_contact) return Response.json({ error: 'お名前と連絡先（メールアドレスか電話番号）を入れてください' }, { status: 400 });

  let verifiedPackageId = null;
  if (package_id && authUser) { // チケットを使えるのはログインした本人だけ
    const { data: pkg } = await supabase.from('customer_packages').select('id').eq('id', package_id).eq('user_id', bookingUserId).eq('provider_id', provider_id).maybeSingle();
    if (pkg) verifiedPackageId = pkg.id;
  }
  if (!isInstant && (!preferred_date || !preferred_time)) {
    return Response.json({ error: '必須項目が不足しています' }, { status: 400 });
  }

  // チケット（でお要望 2026-10-22）。同じメニューを「チケットを使う」か「単発（お支払い）」か、お客様が選んで予約する。
  // package_id が届いた時だけチケットを使う（このメニューに使えるチケットか確かめる）。届かなければ単発の予約。
  // チケット専用のメニュー（ticket_only）だけは、チケットが無いと予約できない（選んでいなければ使えるものを自動で使う）。
  // 即時予約では、メニューを選ばずに枠だけ選んでも、枠に決まっているメニューで判定する
  let effectiveServiceId = service_id || null;
  let ticketCost = 1;
  // グループレッスンの開催回は、レッスンに決めたチケットで判定する（でお要望 2026-10-22）
  let lessonRule = null;
  if (isInstant && slot_id) {
    const { data: sl } = await supabase.from('provider_slots').select('service_id, class_id').eq('id', slot_id).eq('provider_id', provider_id).maybeSingle();
    if (!effectiveServiceId) effectiveServiceId = sl?.service_id || null;
    if (sl?.class_id) {
      const { data: cls } = await supabase.from('provider_classes').select('id, ticket_ids, ticket_cost, ticket_only').eq('id', sl.class_id).maybeSingle();
      lessonRule = cls || null;
    }
  }
  const { data: svcRow } = effectiveServiceId
    ? await supabase.from('provider_services').select('id, name, ticket_ids, ticket_cost, ticket_only, hide_for_members, per_customer_limit').eq('id', effectiveServiceId).eq('provider_id', provider_id).maybeSingle()
    : { data: null };
  const svc = lessonRule && needsTicket(lessonRule) ? lessonRule : svcRow;
  const what = svc && svc === lessonRule ? 'このレッスン' : 'このメニュー';
  const ent = authUser ? await customerEntitlements(supabase, provider_id, authUser.id) : null;
  if (svc && hiddenForMember(svc, ent)) return Response.json({ error: 'このメニューは初めての方向けです。会員の方は他のメニューからご予約ください', code: 'member_hidden' }, { status: 403 });
  // お一人様◯回まで（体験メニューなど。2026-10-27）。同じアカウント・メール・電話番号の予約を数える
  let sameNameWarning = null;
  if (svcRow?.per_customer_limit) {
    const ACTIVE = ['pending', 'approved', 'counter_proposed', 'visited'];
    const ids = new Set();
    if (bookingUserId) {
      const { data: mine } = await supabase.from('reservations').select('id').eq('provider_id', provider_id).eq('service_id', svcRow.id).eq('user_id', bookingUserId).in('status', ACTIVE);
      (mine || []).forEach(r => ids.add(r.id));
    }
    const finalEmail = (user_contact.match(/[^\s/]+@[^\s/]+/) || [])[0];
    const finalPhone = (user_contact.match(/\+?\d[\d-]{8,}/) || [])[0];
    const keys = [finalEmail?.toLowerCase(), (finalPhone || '').replace(/\D/g, '')].filter(k => k && k.length >= 6);
    if (keys.length) {
      const { data: others } = await supabase.from('reservations').select('id, user_contact').eq('provider_id', provider_id).eq('service_id', svcRow.id).in('status', ACTIVE).limit(2000);
      (others || []).forEach(r => {
        const c = String(r.user_contact || '').toLowerCase();
        if (keys.some(k => c.includes(k) || c.replace(/\D/g, '').includes(k))) ids.add(r.id);
      });
    }
    if (ids.size >= svcRow.per_customer_limit) {
      return Response.json({ error: `「${svcRow.name}」はお一人様${svcRow.per_customer_limit}回までのご予約です。ほかのメニューからお選びください`, code: 'per_customer_limit' }, { status: 409 });
    }
    // アカウント・メール・電話番号は違うが、同じお名前の方がすでに予約している時は、止めずにお店に知らせる（2026-10-28）。
    // 別の連絡先に変えて何度も体験を予約する「すり抜け」に気づけるように（同姓同名の別人もいるため、判断はお店）
    try {
      const profKey = uid => supabase.from('provider_customer_profiles').select('user_id, last_name, first_name, last_name_kana, first_name_kana').eq('provider_id', provider_id).in('user_id', uid);
      const keysOf = p => (p ? [`${p.last_name || ''}${p.first_name || ''}`, `${p.last_name_kana || ''}${p.first_name_kana || ''}`] : []);
      const { data: myProf } = bookingUserId ? await profKey([bookingUserId]) : { data: [] };
      const mine = nameKeys(user_name, ...keysOf(myProf?.[0]));
      const { data: past } = await supabase.from('reservations').select('id, user_id, user_name, reserved_date, confirmed_date').eq('provider_id', provider_id).eq('service_id', svcRow.id).in('status', ACTIVE).order('created_at', { ascending: false }).limit(2000);
      const others = (past || []).filter(r => !ids.has(r.id) && (!bookingUserId || r.user_id !== bookingUserId));
      const uids = [...new Set(others.map(r => r.user_id).filter(Boolean))];
      const { data: profs } = uids.length ? await profKey(uids) : { data: [] };
      const profBy = Object.fromEntries((profs || []).map(p => [p.user_id, p]));
      const hit = mine.length && others.find(r => nameKeys(r.user_name, ...keysOf(profBy[r.user_id])).some(k => mine.includes(k)));
      if (hit) sameNameWarning = `同じお名前（${hit.user_name}）の方が、${hit.confirmed_date || hit.reserved_date || '以前'}にこのメニューを別の連絡先で予約しています。同じ方の場合は「お一人様${svcRow.per_customer_limit}回まで」を超えています`;
    } catch (e) { console.error('[reservation same-name]', e?.message); }
  }
  if (svc && needsTicket(svc) && (requiresTicket(svc) || verifiedPackageId)) {
    const { data: tk } = await supabase.from('provider_tickets').select('id, name').in('id', svc.ticket_ids);
    const label = scopeLabel(svc, Object.fromEntries((tk || []).map(x => [x.id, x.name])));
    if (!authUser) return Response.json({ error: `${what}は${label}だけが予約できます。Finemeにログインしてから予約してください`, code: 'login_required' }, { status: 401 });
    const chk = checkService(svc, ent);
    if (requiresTicket(svc) && !chk.tickets.length) return Response.json({ error: `${what}は${label}だけが予約できます`, code: 'not_eligible' }, { status: 403 });
    if (verifiedPackageId && !chk.tickets.some(t => t.id === verifiedPackageId)) {
      return Response.json({ error: `選んだチケットは${what}に使えません。残りの枚数か有効期限をご確認ください`, code: 'ticket_not_usable' }, { status: 400 });
    }
    if (!verifiedPackageId) verifiedPackageId = chk.tickets[0].id;
    ticketCost = svc.ticket_cost || 1;
  } else {
    // チケットが使えないメニュー・メニュー未定の相談では、チケットを使わない
    verifiedPackageId = null;
  }

  // enabled_features（申請制ON/OFF判定用）とmax_active_reservations（同時保持できる
  // 予約数の上限、店舗ごとに変更可）・予約締切設定をまとめて取得。
  const { data: providerFeatureRow } = await supabase.from('providers').select('plan, enabled_features, max_active_reservations, booking_cutoff_mode, booking_cutoff_hours, booking_cutoff_time, booking_horizon_days, deposit_amount, stripe_connect_id, stripe_connect_status, business_hours').eq('id', provider_id).single();

  // 何日先まで受け付けるか（お店ごとの設定。2026-10-27）
  const askedDate = isInstant ? (instantDate || null) : preferred_date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(askedDate || '') && isBeyondHorizon(providerFeatureRow, askedDate)) {
    return Response.json({ error: `このお店は${horizonDays(providerFeatureRow)}日先までのご予約を受け付けています。もう少し近い日をお選びください`, code: 'beyond_horizon' }, { status: 400 });
  }

  // 申請制（第1〜3希望→店舗が承認）は店舗ごとにON/OFFできる（でお要望2026-09-14：
  // 「即時予約と同じように、予約リクエストも受け付けるかどうか設定できるように」）。
  // 即時予約リクエストはこのフラグと無関係にそのまま処理する。
  // 要問い合わせの時間は、お店が自分で開けた時間なので、予約リクエストの受付がオフでも送れる（下で時間を確かめる）
  if (isAsk && !hasFeature(providerFeatureRow, 'instant_booking')) {
    return Response.json({ error: 'この店舗は現在、オンラインの予約を受け付けていません' }, { status: 403 });
  }
  if (!isInstant && !isAsk && !hasFeature(providerFeatureRow, 'booking_request')) {
    return Response.json({ error: 'この店舗は現在、予約リクエストの受付を停止しています' }, { status: 403 });
  }

  // 1人のお客様が同時に保持できる「来店前の予約」の数には上限がある（でお要望2026-09-14。
  // 既定は1件＝来店するまで次の予約を取れない。店舗ごとにmax_active_reservationsで
  // 上限数を変更できる）。ゲスト予約（user_id無し）は本人特定ができないため対象外。
  if (bookingUserId) {
    const maxActive = providerFeatureRow?.max_active_reservations ?? 1;
    const { count } = await supabase
      .from('reservations')
      .select('id', { count: 'exact', head: true })
      .eq('provider_id', provider_id)
      .eq('user_id', bookingUserId)
      .in('status', ['pending', 'approved', 'counter_proposed']);
    if ((count || 0) >= maxActive) {
      return Response.json({ error: `この店舗への予約は同時に${maxActive}件までです。ご来店・キャンセル後に新しい予約リクエストを送ってください。` }, { status: 409 });
    }
  }

  // 指名料のスナップショット（後から店舗が料金を変えても過去の予約には影響しない）
  // 開始日指定があるスタッフは「来店日」が開始日以降の予約だけ指名料が付く（2026-12-25）。
  // 開催回（slot_id）予約は来店日が枠の日付のため、枠確定後に下で再判定する。
  let designationFee = 0;
  let feeStaffRow = null;
  if (staff_id) {
    let r = await supabase.from('provider_staff').select('booking_fee, booking_fee_start_date').eq('id', staff_id).eq('provider_id', provider_id).maybeSingle();
    if (r.error) r = await supabase.from('provider_staff').select('booking_fee').eq('id', staff_id).eq('provider_id', provider_id).maybeSingle(); // カラム未適用環境でも従来どおり
    feeStaffRow = r.data || null;
    designationFee = effectiveBookingFee(feeStaffRow, isInstant ? instantDate : preferred_date);
  }

  const insertPayload = {
    provider_id,
    user_id: bookingUserId,
    user_name,
    user_contact,
    note: message || '',
    status: 'pending',
    staff_id: staff_id || null,
    service_id: service_id || null,
    package_id: verifiedPackageId,
    ticket_cost: verifiedPackageId ? ticketCost : 1,
    designation_fee: designationFee,
    booking_mode: isInstant ? 'instant' : 'request',
    same_name_warning: sameNameWarning,
  };

  let slot = null;
  if (engineInstant) {
    // その場の計算で受けられるか確かめ、担当スタッフ・部屋を割り当てる（指名が無ければ空いているスタッフを自動で）
    const { data: provFull } = await supabase.from('providers').select('id, plan, enabled_features, business_hours, booking_unit, booking_interval_minutes, store_capacity, booking_cutoff_hours, booking_cutoff_mode, booking_cutoff_time').eq('id', provider_id).single();
    const chk = await checkAndAssign(supabase, provFull, { serviceId: service_id || null, date: instantDate, startTime: instantStart.slice(0, 5), staffId: staff_id || null });
    if (!chk.ok) return Response.json({ error: chk.error }, { status: 409 });
    Object.assign(insertPayload, {
      reserved_date: instantDate, start_time: instantStart.slice(0, 5), confirmed_date: instantDate, confirmed_time: instantStart.slice(0, 5),
      status: 'approved', staff_id: chk.staffId, resource_id: chk.resourceId,
      // お客様が指名していない担当は、店舗側の割り当てと同じ扱い（カレンダーで「指名なし」と分かるように）
      staff_manually_assigned: chk.autoAssigned,
    });
    if (chk.autoAssigned) insertPayload.designation_fee = 0;
  } else if (isInstant) {
    // グループレッスンの開催回の空き再検証（アプリ側の再カウント方式。想定同時予約数は少ないため
    // DBレベルの排他制御までは不要と判断）。2026-10-21 以降、slot_id で予約できるのは開催回だけ。
    const { data: slotRow } = await supabase.from('provider_slots').select('*').eq('id', slot_id).eq('provider_id', provider_id).not('class_id', 'is', null).maybeSingle();
    if (!slotRow || !slotRow.is_open) {
      return Response.json({ error: 'この枠は既に締め切られています' }, { status: 409 });
    }
    // 予約可能時間の締切（でお確認2026-09-18：「予約可能時間の設定どこ」）。
    // 公開一覧側でも除外しているが、表示を開いたままにしていた間に締切時刻を過ぎた
    // ケースに備えて予約作成時にも最終確認する。
    if (isPastBookingCutoff(providerFeatureRow, slotRow.date, slotRow.start_time)) {
      return Response.json({ error: `この枠は予約受付を締め切りました（${cutoffDescription(providerFeatureRow)}）。別の枠をお選びください` }, { status: 409 });
    }
    // 臨時休業日（でお要望2026-09-18）の最終確認。
    const { data: closedRow } = await supabase.from('provider_closed_dates').select('date').eq('provider_id', provider_id).eq('date', slotRow.date).maybeSingle();
    if (closedRow) {
      return Response.json({ error: 'この日は臨時休業のため予約できません' }, { status: 409 });
    }
    // 定休日（でお確認2026-09-28）の最終確認。ただし臨時開業日に登録された日は
    // 営業日として扱い、弾かない。臨時開業日テーブルが無い環境ではクエリが
    // エラーになり data は null（＝臨時開業日なしとして従来どおり定休日で弾く。fail-soft）。
    if (isClosedWeekday(providerFeatureRow.business_hours, slotRow.date)) {
      const { data: openRow } = await supabase.from('provider_open_dates').select('date').eq('provider_id', provider_id).eq('date', slotRow.date).maybeSingle();
      if (!openRow) {
        return Response.json({ error: 'この日は定休日のため予約できません' }, { status: 409 });
      }
    }
    const { data: bookedRows } = await supabase.from('reservations').select('id').eq('slot_id', slot_id).in('status', OCCUPYING_STATUSES);
    if ((bookedRows?.length || 0) >= slotRow.capacity) {
      return Response.json({ error: 'この枠は満席になりました。別の枠をお選びください' }, { status: 409 });
    }
    // スタッフの休憩・外出ブロック（でお要望2026-09-14）と重なっていないか最終確認
    // （公開一覧側でも除外しているが、枠取得後にブロックが追加されるタイミングもあり得るため）。
    if (slotRow.staff_id) {
      const { data: blocking } = await supabase
        .from('provider_staff_blocks')
        .select('id')
        .eq('provider_id', provider_id)
        .eq('staff_id', slotRow.staff_id)
        .eq('date', slotRow.date)
        .neq('kind', 'ask') // 要問い合わせは、グループレッスンの受付は止めない
        .lt('start_time', slotRow.end_time)
        .gt('end_time', slotRow.start_time)
        .limit(1);
      if (blocking?.length) {
        return Response.json({ error: 'この枠は現在対応できません。別の枠をお選びください' }, { status: 409 });
      }
      // シフト外（確定シフトはあるがこのスタッフの勤務予定が無い／時間外）の枠も
      // 予約させない（でお報告2026-09-16：従来はカレンダーの見た目だけで、実際の
      // 予約作成時には一切チェックされていなかった）。
      if (hasFeature(providerFeatureRow, 'shift_management')) {
        const schedule = await getShiftScheduleForRange(supabase, provider_id, slotRow.date, slotRow.date);
        if (isOutsideShift(schedule, slotRow.staff_id, slotRow.date, slotRow.start_time, slotRow.end_time)) {
          return Response.json({ error: 'この枠は現在対応できません。別の枠をお選びください' }, { status: 409 });
        }
      }
    }
    slot = slotRow;
    insertPayload.slot_id = slot_id;
    insertPayload.resource_id = slot.resource_id || null;
    insertPayload.class_id = slot.class_id || null;
    insertPayload.reserved_date = slot.date;
    insertPayload.start_time = slot.start_time;
    insertPayload.confirmed_date = slot.date;
    insertPayload.confirmed_time = slot.start_time;
    insertPayload.status = 'approved'; // 即時確定——hacomono/STORESと同じ「空き枠を選んだらその場で確定」
    if (!insertPayload.staff_id && slot.staff_id) insertPayload.staff_id = slot.staff_id; // 枠にスタッフが紐づいていれば継承
    // 開催回の来店日（枠の日付）で指名料を再判定する（開始日前の来店なら0）
    if (feeStaffRow) insertPayload.designation_fee = effectiveBookingFee(feeStaffRow, slot.date);
    if (!insertPayload.service_id && slot.service_id) insertPayload.service_id = slot.service_id; // 枠にメニューが紐づいていれば継承
  } else {
    if (isAsk) {
      const { data: provFull } = await supabase.from('providers').select('id, plan, enabled_features, business_hours, booking_unit, booking_interval_minutes, store_capacity, booking_cutoff_hours, booking_cutoff_mode, booking_cutoff_time').eq('id', provider_id).eq('published', true).eq('admin_hidden', false).maybeSingle();
      if (!provFull) return Response.json({ error: 'お店が見つかりません' }, { status: 404 });
      const chk = await checkAsk(supabase, provFull, { serviceId: service_id || null, date: preferred_date, startTime: preferred_time, staffId: staff_id || null });
      if (!chk.ok) return Response.json({ error: chk.error }, { status: 409 });
      insertPayload.staff_id = chk.staffId;
      insertPayload.staff_manually_assigned = chk.autoAssigned;
      insertPayload.note = `【要問い合わせの時間への問い合わせ】お店の返事で確定します\n${insertPayload.note}`.trim();
    }
    insertPayload.reserved_date = preferred_date;
    insertPayload.start_time = preferred_time;
  }

  // 予約をSupabaseに保存（v2スキーマのカラム名に合わせる）
  const { data, error } = await supabase
    .from('reservations')
    .insert(insertPayload)
    .select()
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });

  // 予約したお客様をこのお店のメンバー（顧客の基本情報）に入れる（でお要望 2026-10-27。空欄の項目だけ埋め、お店が入れた値は変えない）
  if (bookingUserId) {
    const [ln, ...rest] = user_name.split(/[\s　]+/);
    try { await upsertProfile(provider_id, bookingUserId, { last_name: ln || null, first_name: rest.join(' ') || null, phone: contactPhone || null }, 'customer'); }
    catch (e) { console.error('[reservations] member profile', e); }
  }

  let usedPackageName = null;
  if (verifiedPackageId) {
    const { data: usedPkg } = await supabase.from('customer_packages').select('package_name').eq('id', verifiedPackageId).maybeSingle();
    usedPackageName = usedPkg?.package_name || null;
  }
  await logCustomerActivity({
    providerId: provider_id, userId: bookingUserId, name: user_name,
    label: isInstant ? 'お客様が即時予約で予約を確定' : isAsk ? 'お客様が要問い合わせの時間に問い合わせ' : 'お客様が予約をリクエスト',
    targetId: data.id,
    detail: { reserved_date: data.reserved_date, start_time: data.start_time, package_name: usedPackageName },
  });

  // 予約デポジット（決済機能Phase6③・でお要望2026-09-27）。即時予約で確定した予約のみ対象
  // （申請制は店舗の承認前に課金するのは順序として不自然なため対象外）。
  // 失敗しても予約自体は成立させる（決済リンクが無い＝店舗が直接デポジットを案内する運用に倒れるだけ）。
  let depositCheckoutUrl = null;
  if (isInstant && hasFeature(providerFeatureRow, 'payment_mediation') && providerFeatureRow?.deposit_amount > 0) {
    try {
      depositCheckoutUrl = await createDepositCheckout(supabase, {
        provider: { ...providerFeatureRow, id: provider_id },
        reservation: data,
      });
    } catch (e) { console.error('[reservation deposit checkout]', e); }
  }

  // 友達紹介プログラム（でお要望2026-09-14）：紹介コード付きの予約なら記録・通知
  if (referral_code) {
    await attributeReferral(supabase, { providerId: provider_id, referralCode: referral_code, referredUserId: bookingUserId, referredName: user_name, reservationId: data.id });
  }

  // 掲載者情報を取得（通知用）
  const { data: provider } = await supabase
    .from('providers')
    .select('name, email, notify_emails, line_user_id, billing_started, id, booking_messages')
    .eq('id', provider_id)
    .single();

  const whenText = isInstant ? `${insertPayload.confirmed_date} ${String(insertPayload.confirmed_time || '').slice(0, 5)}` : `${preferred_date} ${preferred_time}`;
  let className = null;
  if (slot?.class_id) {
    const { data: clsRow } = await supabase.from('provider_classes').select('name').eq('id', slot.class_id).single();
    className = clsRow?.name || null;
  }

  // お客様へ送る文面（お店が編集できる。即時予約＝確定／リクエスト＝受付。2026-10-27）
  let menuLabel = className || null;
  if (!menuLabel && effectiveServiceId) {
    const { data: sv } = await supabase.from('provider_services').select('name').eq('id', effectiveServiceId).maybeSingle();
    menuLabel = sv?.name || null;
  }
  const customerText = renderBookingMessage(bookingMessageTemplate(provider, isInstant ? 'instant' : 'request'), {
    name: user_name, store: provider?.name, when: whenText, menu: menuLabel,
  });

  // 通知（失敗しても予約は成功扱い）
  try {
    await sendReservationCreatedEmails({
      reservation: { ...data, preferred_date: data.reserved_date, preferred_time: data.start_time, message },
      providerEmail: providerRecipients(provider),
      providerName: provider?.name,
      isInstant,
      customerText,
    });
  } catch (e) { console.error('[reservation email]', e); }

  // LINE通知（掲載者にline_user_idがある場合）
  if (provider?.line_user_id) {
    const lineMsg = [
      isInstant ? (className ? `【Fineme】クラス予約（${className}）` : '【Fineme】新規予約（即時確定）') : isAsk ? '【Fineme】「要問い合わせ」の時間に問い合わせが届きました' : '【Fineme】新規予約リクエスト',
      `お客様: ${user_name}`,
      `${isInstant ? '確定日時' : '希望日'}: ${whenText}`,
      `連絡先: ${user_contact}`,
      sameNameWarning ? `【確認】${sameNameWarning}` : '',
      message ? `メッセージ: ${message}` : '',
      isInstant ? '' : '管理画面から対応してください。',
    ].filter(Boolean).join('\n');

    try { await sendLinePush(provider.line_user_id, lineMsg); }
    catch (e) { console.error('[reservation line]', e); }
  }

  // お客様にも受付確認をLINEで送る（メールはuser_contactがメール形式の時だけだが、
  // LINEなら電話番号で予約した人にも届く。でお指摘2026-09-09）
  await notifyCustomerLine(getSupabase(), {
    userId: bookingUserId,
    providerId: provider_id,
    message: customerText,
  });

  return Response.json({ ...data, deposit_checkout_url: depositCheckoutUrl }, { status: 201 });
}
