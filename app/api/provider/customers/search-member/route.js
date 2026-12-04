// GET /api/provider/customers/search-member?q=... → Fineme会員をお名前・電話番号で検索
// カレンダーで店舗が手動登録した予約（電話予約等）を、後からFineme会員と紐付けられる
// ようにするための検索（でお要望2026-09-14：「Finemeの会員情報と後からでもその時でも
// 紐づけられるように」）。既存の「会員と紐付ける」（カルテのmanual_customers用）は
// 自店舗に連携済みの会員しか選べなかったが、こちらは未連携の会員も含め全体から探せる
// 必要があるため新設。プライバシー配慮のため、①検索語は3文字以上必須 ②電話番号は
// 下4桁以外マスクして返す ③件数は上限8件、に絞る。
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

async function getProviderByToken(token) {
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return null;
  const { data } = await supabase.from('providers').select('id').eq('email', user.email).single();
  return data || null;
}

// 同じお名前の方を見分けるための情報：会員番号（お店ごと）・最終来店日（2026-12-04）
async function withIdentifiers(providerId, hits) {
  const uids = hits.map(h => h.id).filter(Boolean);
  const mids = hits.filter(h => !h.id && h.manual_id).map(h => h.manual_id);
  if (!uids.length && !mids.length) return;
  const [{ data: nu }, { data: nm }, { data: vis }] = await Promise.all([
    uids.length ? supabase.from('provider_customer_numbers').select('user_id, member_number').eq('provider_id', providerId).in('user_id', uids) : { data: [] },
    mids.length ? supabase.from('provider_customer_numbers').select('manual_customer_id, member_number').eq('provider_id', providerId).in('manual_customer_id', mids) : { data: [] },
    uids.length ? supabase.from('reservations').select('user_id, reserved_date, confirmed_date').eq('provider_id', providerId).eq('status', 'visited').in('user_id', uids).order('reserved_date', { ascending: false }).limit(500) : { data: [] },
  ]);
  const no = {}; (nu || []).forEach(r => { no[r.user_id] = r.member_number; }); (nm || []).forEach(r => { no[`m:${r.manual_customer_id}`] = r.member_number; });
  const last = {}; (vis || []).forEach(r => { const d = r.confirmed_date || r.reserved_date; if (d && (!last[r.user_id] || d > last[r.user_id])) last[r.user_id] = d; });
  hits.forEach(h => { h.member_number = no[h.id] ?? no[`m:${h.manual_id}`] ?? null; h.last_visit = (h.id && last[h.id]) || null; });
}

function maskPhone(phone) {
  if (!phone) return '';
  const digits = phone.replace(/[^0-9]/g, '');
  if (digits.length <= 4) return phone;
  return '***-****-' + digits.slice(-4);
}

export async function GET(request) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const provider = await getProviderByToken(authHeader.replace('Bearer ', ''));
  if (!provider) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const q = (new URL(request.url).searchParams.get('q') || '').trim();
  if (!q) return Response.json([]);
  const esc = q.replace(/[%_]/g, c => '\\' + c);
  // .or() の区切り文字（, ( )）は検索語から外す（絞り込みの条件を書き換えられないように。2026-12-04）
  const escOr = esc.replace(/[,()]/g, '');

  // このお店のお客様（会員・非会員とも。でお要望 2026-10-22：予約入力で名前を入れたら候補が出るように）を先に出す。
  // お店が登録した情報なので1文字から探せ、電話番号もそのまま出す
  const [{ data: pr }, { data: mc }] = await Promise.all([
    supabase.from('provider_customer_profiles').select('user_id, manual_customer_id, last_name, first_name, last_name_kana, first_name_kana, phone')
      .eq('provider_id', provider.id)
      .or(`phone.ilike.%${escOr}%,last_name.ilike.%${escOr}%,first_name.ilike.%${escOr}%,last_name_kana.ilike.%${escOr}%,first_name_kana.ilike.%${escOr}%`).limit(10),
    supabase.from('provider_manual_customers').select('id, display_name, linked_user_id').eq('provider_id', provider.id).ilike('display_name', `%${esc}%`).limit(10),
  ]);
  // 紐付け済みのお客様の、登録前の基本情報は会員側で出すので重ねて出さない（2026-12-04）
  const prManual = (pr || []).map(p => p.manual_customer_id).filter(Boolean);
  const { data: lk } = prManual.length ? await supabase.from('provider_manual_customers').select('id, linked_user_id').eq('provider_id', provider.id).in('id', prManual).not('linked_user_id', 'is', null) : { data: [] };
  const linkedOf = Object.fromEntries((lk || []).map(m => [m.id, m.linked_user_id]));
  // 名前でも探せるように：基本情報が無いお客様（予約・入会だけの方）も、このお店の予約・入会の名前から探す（2026-12-04）
  const [{ data: rn }, { data: mn }] = await Promise.all([
    supabase.from('reservations').select('user_id, user_name').eq('provider_id', provider.id).not('user_id', 'is', null).ilike('user_name', `%${esc}%`).limit(20),
    supabase.from('provider_memberships').select('user_id, last_name, first_name').eq('provider_id', provider.id).neq('status', 'draft').or(`last_name.ilike.%${escOr}%,first_name.ilike.%${escOr}%`).limit(20),
  ]);
  const storeHits = [];
  const seenStore = new Set();
  (pr || []).forEach(p => {
    const uid = p.user_id || linkedOf[p.manual_customer_id] || null;
    const key = uid || `m:${p.manual_customer_id}`;
    if (seenStore.has(key)) return; seenStore.add(key);
    storeHits.push({ id: uid, manual_id: p.manual_customer_id || null, name: [p.last_name, p.first_name].filter(Boolean).join(' ') || '(お名前未登録)', maskedPhone: p.phone || '', phone: p.phone || '', store_customer: true });
  });
  (mc || []).forEach(m => {
    const key = m.linked_user_id || `m:${m.id}`;
    if (seenStore.has(key)) return; seenStore.add(key);
    storeHits.push({ id: m.linked_user_id || null, manual_id: m.id, name: m.display_name || '(お名前未登録)', maskedPhone: '', phone: '', store_customer: true, manual: !m.linked_user_id });
  });
  [...(rn || []).map(r => ({ id: r.user_id, name: r.user_name })), ...(mn || []).map(m => ({ id: m.user_id, name: [m.last_name, m.first_name].filter(Boolean).join(' ') }))].forEach(h => {
    if (!h.id || seenStore.has(h.id)) return; seenStore.add(h.id);
    storeHits.push({ id: h.id, manual_id: null, name: h.name || '(お名前未登録)', maskedPhone: '', phone: '', store_customer: true });
  });
  // 会員番号（お店ごとに付く番号）でも探せる
  const noQ = q.replace(/^no\.?\s*/i, '');
  if (/^\d{1,7}$/.test(noQ)) {
    const { data: byNo } = await supabase.from('provider_customer_numbers').select('user_id, manual_customer_id').eq('provider_id', provider.id).eq('member_number', Number(noQ)).limit(1);
    for (const n of byNo || []) {
      const key = n.user_id || `m:${n.manual_customer_id}`;
      if (seenStore.has(key)) continue; seenStore.add(key);
      const [{ data: cp }, { data: mc }] = await Promise.all([
        supabase.from('provider_customer_profiles').select('last_name, first_name, phone').eq('provider_id', provider.id).eq(n.user_id ? 'user_id' : 'manual_customer_id', n.user_id || n.manual_customer_id).maybeSingle(),
        n.manual_customer_id ? supabase.from('provider_manual_customers').select('display_name').eq('id', n.manual_customer_id).maybeSingle() : { data: null },
      ]);
      storeHits.unshift({ id: n.user_id || null, manual_id: n.manual_customer_id || null, name: [cp?.last_name, cp?.first_name].filter(Boolean).join(' ') || mc?.display_name || '(お名前未登録)', maskedPhone: cp?.phone || '', phone: cp?.phone || '', store_customer: true, manual: !n.user_id });
    }
  }
  await withIdentifiers(provider.id, storeHits);
  if (q.length < 3) return Response.json(storeHits);
  const { data, error } = await supabase
    .from('profiles')
    .select('id, last_name, first_name, display_name, phone')
    .or(`phone.ilike.%${escOr}%,last_name.ilike.%${escOr}%,first_name.ilike.%${escOr}%,display_name.ilike.%${escOr}%`)
    .limit(8);

  if (error) return Response.json({ error: error.message }, { status: 500 });

  const seen = new Set(storeHits.map(h => h.id).filter(Boolean));
  const results = storeHits.concat((data || []).filter(p => !seen.has(p.id)).map(p => ({
    id: p.id,
    name: [p.last_name, p.first_name].filter(Boolean).join(' ') || p.display_name || '(お名前未登録)',
    maskedPhone: maskPhone(p.phone),
  }))).slice(0, 10);
  return Response.json(results);
}
