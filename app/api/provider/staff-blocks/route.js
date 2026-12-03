// GET  /api/provider/staff-blocks?from=&to= → 期間内のスタッフ休憩・外出ブロック一覧
// POST /api/provider/staff-blocks → ブロック追加
// kind: 'block'（休憩・外出。既定）／'ask'（要問い合わせ。2026-12-03。即時予約は止め、お客様は問い合わせだけ送れる）
// でお要望2026-09-14：「スタッフが休憩だったり外出でいない時をブロックできるように」。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { effectiveUnit } from '@/lib/availability-engine';
import { withAudit } from '@/lib/activity-log';
import { activeReservationsBetween, reservationListText, hmToMinutes } from '@/lib/shift-reservation-guard';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

async function getProviderByToken(token) {
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return null;
  const { data } = await supabase.from('providers').select('id, booking_unit').eq('email', user.email).single();
  return data || null;
}

export async function GET(request) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const provider = await getProviderByToken(authHeader.replace('Bearer ', ''));
  if (!provider) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const from = searchParams.get('from');
  const to = searchParams.get('to');

  let query = supabase.from('provider_staff_blocks').select('*').eq('provider_id', provider.id).order('date').order('start_time');
  if (from) query = query.gte('date', from);
  if (to) query = query.lte('date', to);

  const { data, error } = await query;
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data || []);
}

async function __POST(request) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const provider = await getProviderByToken(authHeader.replace('Bearer ', ''));
  if (!provider) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const { staff_id, date, start_time, end_time, reason } = body;
  if (!staff_id || !date || !start_time || !end_time) {
    return Response.json({ error: 'スタッフ・日付・時間は必須です' }, { status: 400 });
  }
  if (start_time >= end_time) {
    return Response.json({ error: '終了時刻は開始時刻より後にしてください' }, { status: 400 });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || !/^\d{2}:\d{2}/.test(String(start_time)) || !/^\d{2}:\d{2}/.test(String(end_time))) {
    return Response.json({ error: '日付・時間の形が正しくありません' }, { status: 400 });
  }
  // 自分の店舗のスタッフだけ
  const { data: staffRow } = await supabase.from('provider_staff').select('id').eq('id', staff_id).eq('provider_id', provider.id).maybeSingle();
  if (!staffRow) return Response.json({ error: 'スタッフが見つかりません' }, { status: 400 });
  // 要問い合わせ：ほかのお客様の対応中でも置ける（予約との重なりは見ない）。reason はお客様に見せる一言
  if (body.kind === 'ask') {
    const { data: staffAll } = await supabase.from('provider_staff').select('id, bookable').eq('provider_id', provider.id);
    const unit = effectiveUnit(provider, staffAll || []);
    if (unit !== 'staff' && unit !== 'both') return Response.json({ error: '「要問い合わせ」は、予約をスタッフで受けるお店で使えます（予約の受付設定をご確認ください）' }, { status: 400 });
    if ((staffAll || []).find(x => x.id === staff_id)?.bookable === false) return Response.json({ error: 'このスタッフは予約を受けない設定になっています' }, { status: 400 });
    const want = [...new Set((Array.isArray(body.service_ids) ? body.service_ids : []).filter(x => /^[0-9a-f-]{36}$/i.test(String(x))))].slice(0, 200);
    let service_ids = [];
    if (want.length) {
      const { data: sv } = await supabase.from('provider_services').select('id').eq('provider_id', provider.id).in('id', want);
      service_ids = (sv || []).map(x => x.id);
      if (!service_ids.length) return Response.json({ error: 'メニューが見つかりません' }, { status: 400 });
    }
    const { data, error } = await supabase.from('provider_staff_blocks')
      .insert({ provider_id: provider.id, staff_id, date, start_time, end_time, kind: 'ask', reason: String(reason || '').trim().slice(0, 100) || null, service_ids })
      .select().single();
    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json(data, { status: 201 });
  }
  // そのスタッフの予約がある時間はブロックできない（2026-11-15 渡邉要望：あり得ない状態は設定させない）
  const bs = hmToMinutes(start_time), be = hmToMinutes(end_time);
  const hit = (await activeReservationsBetween(supabase, { providerId: provider.id, from: date, to: date, staffId: staff_id }))
    .filter(r => !r.class_id && r.start < be && bs < r.end);
  if (hit.length) {
    return Response.json({ error: `この時間に担当の予約があります（${reservationListText(hit)}）。予約がある間はブロックできません。先に予約の担当スタッフか日時を変えてください。`, reservations: hit }, { status: 409 });
  }

  const { data, error } = await supabase
    .from('provider_staff_blocks')
    .insert({ provider_id: provider.id, staff_id, date, start_time, end_time, reason: reason || null })
    .select()
    .single();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data, { status: 201 });
}

export const POST = withAudit(__POST);
