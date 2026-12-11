// POST /api/provider/reservations/manual → カレンダーの空き枠タップからの手動予約作成
// 電話予約等、お客様がFinemeを経由せずに直接連絡してきた予約を店舗側で直接カレンダーに
// 入れるための専用エンドポイント（でお要望2026-09-14：「予約が入ってない枠をタップしたら
// 手動で予約を入れられるようにして。電話来た時とかに入れる時あるから」）。
// 公開側 POST /api/reservations とは別に用意し、ステータスはいきなり'approved'で確定させる
// （申請〜承認のフローを踏む必要が無いため）。
// user_idは任意：登録時点で「この電話番号のお客様は実はFineme会員だった」と分かった
// 場合、/api/provider/customers/search-memberで検索して紐付けられる（でお要望2026-09-14。
// 後から紐付ける場合は/api/provider/reservations/[id]/assignのuser_idを使う）。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { withAudit } from '@/lib/activity-log';
import { customerEntitlements, checkService, needsTicket, requiresTicket } from '@/lib/booking-eligibility';
import { checkStoreBooking, addMinutes } from '@/lib/booking-check';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

async function getProviderByToken(token) {
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return null;
  const { data } = await supabase.from('providers').select('id, booking_unit, business_hours, booking_interval_minutes, store_capacity, enabled_features, plan').eq('email', user.email).single();
  return data || null;
}

async function __POST(request) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const provider = await getProviderByToken(authHeader.replace('Bearer ', ''));
  if (!provider) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const { date, time, end_time, user_name, user_contact, staff_id, resource_id, note, user_id, service_id, package_id, allow_outside_hours } = body;

  if (!date || !time || !user_name) {
    return Response.json({ error: '日時とお客様名は必須です' }, { status: 400 });
  }

  // スタッフの休憩・外出ブロック（でお要望2026-09-14）中は手動予約も作らせない
  // （誤って休憩中に予約を入れてしまう事故防止。ブロックを外せば入れられる）。
  if (staff_id) {
    const { data: blocking } = await supabase
      .from('provider_staff_blocks')
      .select('id')
      .eq('provider_id', provider.id)
      .eq('staff_id', staff_id)
      .eq('date', date)
      .neq('kind', 'ask') // 要問い合わせの時間は、お店からは予約を入れられる
      .lte('start_time', time)
      .gt('end_time', time)
      .limit(1);
    if (blocking?.length) {
      return Response.json({ error: 'このスタッフはこの時間、休憩・外出でブロックされています' }, { status: 409 });
    }
  }

  // メニューとチケット（でお要望 2026-10-22）。チケットが要るメニューは、会員を選び、その方が持っているチケットで予約する
  let svc = null, ticketPkg = null;
  if (service_id) {
    const { data } = await supabase.from('provider_services').select('id, name, duration_minutes, ticket_ids, ticket_cost, ticket_only').eq('id', service_id).eq('provider_id', provider.id).maybeSingle();
    if (!data) return Response.json({ error: 'メニューが見つかりません' }, { status: 400 });
    svc = data;
  }
  // チケット専用のメニューはチケットが必須。そうでないメニューは、チケットを選んだ時だけ使う（選ばなければ単発）。2026-10-22
  if (svc && (requiresTicket(svc) || (needsTicket(svc) && package_id))) {
    if (!user_id) return Response.json({ error: 'チケットを使う予約は、お客様名から会員を選んでください' }, { status: 400 });
    const chk = checkService(svc, await customerEntitlements(supabase, provider.id, user_id));
    if (!chk.tickets.length) return Response.json({ error: `この方は「${svc.name}」に使えるチケットを${svc.ticket_cost || 1}枚お持ちではありません`, code: 'no_ticket' }, { status: 409 });
    ticketPkg = chk.tickets.find(t => t.id === package_id) || (requiresTicket(svc) ? chk.tickets[0] : null);
    if (!ticketPkg) return Response.json({ error: '選んだチケットはこのメニューに使えません' }, { status: 400 });
  }

  // 終わりの時刻：入れた終了時刻があればそれ、無ければメニューの長さ（メニューも無ければ60分）。2026-11-10
  // 予約カレンダーの追加画面はメニューを選ぶと終了時刻を送らない。接客の引き出しの次回予約は、メニューを選んでも長さを変えられる（2026-12-03）
  const endTime = /^\d{2}:\d{2}$/.test(String(end_time || '')) ? end_time : addMinutes(time, svc?.duration_minutes || 60);
  // シフト・他の予約・部屋・同じお客様の重なりを確かめ、必要なら空いている担当・部屋を割り当てる（2026-11-10 渡邉報告）
  const chk = await checkStoreBooking(supabase, provider, { date, startTime: time, endTime, staffId: staff_id || null, resourceId: resource_id || null, serviceId: svc?.id || null, userId: user_id || null, userName: user_name, userContact: user_contact, allowOutsideHours: !!allow_outside_hours });
  if (!chk.ok) return Response.json({ error: chk.error, code: chk.code || null }, { status: 409 });

  const insertPayload = {
    provider_id: provider.id,
    user_id: user_id || null, // 検索で見つけたFineme会員と紐付ける場合のみ設定
    user_name,
    user_contact: user_contact || '',
    note: note || '',
    status: 'approved',
    staff_id: chk.staffId || null,
    staff_manually_assigned: !!chk.staffId,
    resource_id: chk.resourceId || null,
    booking_mode: 'manual',
    reserved_date: date,
    start_time: time,
    confirmed_date: date,
    confirmed_time: time,
    end_time: endTime,
    service_id: svc?.id || null,
    package_id: ticketPkg?.id || null,
    ticket_cost: ticketPkg ? (svc.ticket_cost || 1) : 1,
  };

  const { data, error } = await supabase
    .from('reservations')
    .insert(insertPayload)
    .select()
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data, { status: 201 });
}

export const POST = withAudit(__POST);
