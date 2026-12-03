// POST   /api/me/service-logs/[id]/visits — 来店1回を記録する
// DELETE /api/me/service-logs/[id]/visits?date=YYYY-MM-DD — その日の記録を1件取り消す
// 履歴行のINSERTと、親ログ(last_visit/next_visit)のUPDATEを両方行う。
import { getSupabase } from '@/lib/supabase';
import { afterRecord, lastVisitAfterRemove } from '@/lib/log-visit-state';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

// supabase-service-log-visits.sql 未適用（テーブル自体が無い／schema cache未反映）かどうか
function isMissingVisitsTable(error) {
  if (!error) return false;
  return error.code === 'PGRST205' || error.code === 'PGRST200' || error.code === '42P01';
}

async function getUser(request) {
  const token = request.headers.get('Authorization')?.replace('Bearer ', '');
  if (!token) return null;
  const { data: { user } } = await supabase.auth.getUser(token);
  return user || null;
}

export async function POST(request, { params }) {
  const user = await getUser(request);
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const visited_at = body.visited_at;
  if (!visited_at) return Response.json({ error: 'visited_at は必須です' }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(visited_at)) return Response.json({ error: 'visited_at の形が不正です' }, { status: 400 });
  // 日本時間の今日まで（UTCのままだと朝9時前に「今日」を未来日として弾く）
  const todayStr = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  if (visited_at > todayStr) return Response.json({ error: '未来の日付は記録できません' }, { status: 400 });

  // 他人のログにvisitが紛れ込まないよう、まず自分のログか確認してから書く
  const { data: owned, error: findError } = await supabase
    .from('user_service_logs')
    .select('id, last_visit, next_visit')
    .eq('id', id)
    .eq('user_id', user.id)
    .single();
  if (findError || !owned) return Response.json({ error: '記録が見つかりません' }, { status: 404 });

  let visit = null;
  let pendingMigration = false;
  const { data: insertedVisit, error: insertError } = await supabase
    .from('user_service_log_visits')
    .insert({
      log_id: id,
      user_id: user.id,
      visited_at,
      cost: body.cost ? Number(body.cost) : null,
    })
    .select()
    .single();

  if (insertError) {
    if (!isMissingVisitsTable(insertError)) {
      return Response.json({ error: insertError.message }, { status: 500 });
    }
    // 履歴テーブル未適用でも「✓ 今日行った」の主目的（last_visit更新）は落とさない
    pendingMigration = true;
  } else {
    visit = insertedVisit;
  }

  const state = afterRecord(owned, visited_at, todayStr);
  const { data: updated, error: updateError } = await supabase
    .from('user_service_logs')
    .update({ last_visit: state.last_visit, next_visit: state.next_visit, ...(state.newest ? { snoozed_until: null } : {}), updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', user.id)
    .select()
    .single();
  if (updateError) return Response.json({ error: updateError.message }, { status: 500 });

  return Response.json({
    ok: true,
    log: updated,
    visit,
    ...(pendingMigration ? { pending_migration: true } : {}),
  });
}

// お店が確認した来店（予約の来店確認・チェックイン）の件数。お店の来店回数と同じ行を数えているので、
// お客様側の取り消しでお店の記録が減らないよう、この件数までは残す。
// 予約とチェックインは1回の来店で両方付くことがあるため、多い方を取る。
// 取得に失敗した時は null（呼び出し側で消さずに止める）。
async function storeConfirmedCount(userId, providerSlug, date) {
  const { data: provider, error: pErr } = await supabase
    .from('providers').select('id').eq('slug', providerSlug).maybeSingle();
  if (pErr) return null;
  if (!provider) return 0;
  const from = new Date(`${date}T00:00:00+09:00`);
  const to = new Date(from.getTime() + 86400000);
  const [resv, chk] = await Promise.all([
    supabase.from('reservations').select('confirmed_date, reserved_date')
      .eq('provider_id', provider.id).eq('user_id', userId).eq('status', 'visited')
      .or(`confirmed_date.eq.${date},reserved_date.eq.${date}`),
    supabase.from('provider_checkins').select('id', { count: 'exact', head: true })
      .eq('provider_id', provider.id).eq('user_id', userId)
      .gte('created_at', from.toISOString()).lt('created_at', to.toISOString()),
  ]);
  if (resv.error || chk.error) return null;
  const visited = (resv.data || []).filter(r => (r.confirmed_date || r.reserved_date) === date).length;
  return Math.max(visited, chk.count || 0);
}

export async function DELETE(request, { params }) {
  const user = await getUser(request);
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const date = new URL(request.url).searchParams.get('date') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
    return Response.json({ error: 'date の形が不正です' }, { status: 400 });
  }

  const { data: log, error: findError } = await supabase
    .from('user_service_logs')
    .select('id, last_visit, provider_slug')
    .eq('id', id)
    .eq('user_id', user.id)
    .single();
  if (findError || !log) return Response.json({ error: '記録が見つかりません' }, { status: 404 });

  const { data: rows, error: rowsError } = await supabase
    .from('user_service_log_visits')
    .select('id, visited_at, created_at')
    .eq('log_id', id)
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });
  if (rowsError) return Response.json({ error: '読み込めませんでした' }, { status: 500 });

  const sameDay = rows.filter(r => r.visited_at === date);
  if (!sameDay.length && log.last_visit !== date) {
    return Response.json({ error: 'この日の記録が見つかりません' }, { status: 404 });
  }

  if (log.provider_slug) {
    const confirmed = await storeConfirmedCount(user.id, log.provider_slug, date);
    if (confirmed === null) return Response.json({ error: '確認できませんでした。時間をおいてお試しください' }, { status: 503 });
    if (confirmed > 0 && sameDay.length <= confirmed) {
      return Response.json({ error: 'お店が確認した来店のため、ここからは消せません' }, { status: 409 });
    }
  }

  if (sameDay.length) {
    // 新しく付けた1件を消す（押し間違いは直近の記録のため）
    const { error: delError } = await supabase
      .from('user_service_log_visits')
      .delete()
      .eq('id', sameDay[0].id)
      .eq('user_id', user.id);
    if (delError) return Response.json({ error: '消せませんでした' }, { status: 500 });
  }

  const remaining = rows.filter(r => r.id !== sameDay[0]?.id).map(r => r.visited_at);
  const { error: updateError } = await supabase
    .from('user_service_logs')
    .update({ last_visit: lastVisitAfterRemove(log, date, remaining), updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', user.id);
  if (updateError) return Response.json({ error: '消せませんでした' }, { status: 500 });

  return Response.json({ ok: true });
}
