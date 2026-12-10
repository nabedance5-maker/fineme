// GET    /api/provider/open-dates → 自店舗の臨時開業日一覧（今日以降）
// POST   /api/provider/open-dates → 臨時開業日を追加（定休日の日だけ登録可）
// DELETE /api/provider/open-dates?date=YYYY-MM-DD → 臨時開業日を削除
// 臨時休業日（app/api/provider/closed-dates/route.js）の裏返し。定休日に設定した
// 曜日を、特定の1日だけ営業日にするための例外日。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';
import { withAudit } from '@/lib/activity-log';
import { isClosedWeekday } from '@/lib/closed-weekday';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

async function getProviderByToken(token) {
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return null;
  const { data } = await supabase.from('providers').select('id, business_hours').eq('email', user.email).single();
  return data || null;
}

export async function GET(request) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const provider = await getProviderByToken(authHeader.replace('Bearer ', ''));
  if (!provider) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
  const { data, error } = await supabase
    .from('provider_open_dates')
    .select('date, open, close, reason')
    .eq('provider_id', provider.id)
    .gte('date', today)
    .order('date', { ascending: true });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json(data || []);
}

async function __POST(request) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const provider = await getProviderByToken(authHeader.replace('Bearer ', ''));
  if (!provider) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const { date, open, close, reason } = await request.json().catch(() => ({}));
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return Response.json({ error: '日付を指定してください' }, { status: 400 });
  if (!open || !close || !/^\d{2}:\d{2}$/.test(open) || !/^\d{2}:\d{2}$/.test(close)) {
    return Response.json({ error: 'その日の営業時間（開始・終了）を指定してください' }, { status: 400 });
  }
  // 臨時開業日は「定休日の曜日をその日だけ開ける」ためのもの。通常の営業日に
  // 登録しても意味がないので受け付けない。
  if (!isClosedWeekday(provider.business_hours, date)) {
    return Response.json({ error: 'その曜日は通常の営業日です。臨時開業日は定休日の日だけ登録できます' }, { status: 400 });
  }
  // 臨時休業日と同日の登録は不可（どちらが優先か曖昧になるため。空き枠計算側でも
  // 臨時休業日を優先するが、登録時点でも弾く）。
  const { data: closedRow } = await supabase.from('provider_closed_dates').select('date').eq('provider_id', provider.id).eq('date', date).maybeSingle();
  if (closedRow) {
    return Response.json({ error: 'その日は臨時休業日に登録されています。臨時開業日にするには、先に臨時休業日を削除してください' }, { status: 409 });
  }

  const { error } = await supabase.from('provider_open_dates').upsert({ provider_id: provider.id, date, open, close, reason: reason || null });
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}

async function __DELETE(request) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const provider = await getProviderByToken(authHeader.replace('Bearer ', ''));
  if (!provider) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const date = searchParams.get('date');
  if (!date) return Response.json({ error: '日付を指定してください' }, { status: 400 });

  const { error } = await supabase.from('provider_open_dates').delete().eq('provider_id', provider.id).eq('date', date);
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ ok: true });
}

export const POST = withAudit(__POST);
export const DELETE = withAudit(__DELETE);
