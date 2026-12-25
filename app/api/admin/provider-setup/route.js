// GET  /api/admin/provider-setup?provider_id= → 運営代行: 店舗設定・スタッフ・メニューの現状確認
// POST /api/admin/provider-setup → 運営代行: 店舗の初期設定を一括構築（2026-12-24）
// 店舗パスワードを受け取らず、運営が店舗ID指定で初期設定を代行するための入口。
// customer-karte-import（顧客カルテ代行）と対になる、店舗側（営業時間・住所・支払い・
// キャンセルポリシー・スタッフ・メニュー・写真）の代行口。
// - provider: 許可項目だけ更新（published・plan・billing 等の契約まわりは触れない）
// - staff / services: 同名があれば更新、無ければ作成（何度実行しても二重登録しない）
// - 写真は base64 で受け取り provider-photos バケットへ保存して URL を設定する
// - dry_run: 変更内容の要約だけ返し、書き込まない
// - 回数券（service_packages / customer_packages / provider_tickets）には一切触れない
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
import { getSupabase } from '@/lib/supabase';
import { normalizeBookingFeeStartDate } from '@/lib/booking-fee';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });
const ADMIN_KEY = process.env.ADMIN_API_KEY || '';

function checkAdmin(request) {
  const key = request.headers.get('x-admin-key') || request.headers.get('x-internal-key');
  return key && ADMIN_KEY && key === ADMIN_KEY;
}

const PROVIDER_FIELDS = [
  'address', 'nearest_station', 'payment_methods', 'cancellation_policy',
  'business_hours', 'facility_photos', 'cover_image_url', 'photo_url',
  'first_session_desc', 'trial_available', 'trial_desc', 'online_available',
];
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const HM = /^([01]\d|2[0-4]):[0-5]\d$/;

function cleanBusinessHours(bh) {
  if (!bh || typeof bh !== 'object') return null;
  const cleaned = {};
  for (const w of WEEKDAYS) {
    const d = bh[w];
    if (!d) return null; // 7曜日そろっていない営業時間は受け付けない（部分上書き防止）
    if (d.closed) { cleaned[w] = { closed: true, open: null, close: null }; continue; }
    if (!HM.test(d.open || '') || !HM.test(d.close || '')) return null;
    cleaned[w] = { closed: false, open: d.open, close: d.close };
  }
  return cleaned;
}

async function uploadPhoto(folder, name, base64, ext) {
  const e = ['jpg', 'jpeg', 'png', 'webp'].includes(String(ext || 'jpg').toLowerCase())
    ? String(ext || 'jpg').toLowerCase() : 'jpg';
  const buf = Buffer.from(base64, 'base64');
  if (!buf.length || buf.length > 5 * 1024 * 1024) throw new Error(`写真 ${name}: サイズが不正です`);
  const path = `${folder}/setup/${name}.${e}`;
  const { error } = await supabase.storage.from('provider-photos')
    .upload(path, buf, { contentType: e === 'png' ? 'image/png' : e === 'webp' ? 'image/webp' : 'image/jpeg', upsert: true });
  if (error) throw new Error(`写真アップロード ${name}: ${error.message}`);
  const { data: { publicUrl } } = supabase.storage.from('provider-photos').getPublicUrl(path);
  return publicUrl;
}

export async function GET(request) {
  if (!checkAdmin(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const provider_id = new URL(request.url).searchParams.get('provider_id');
  if (!provider_id) return Response.json({ error: 'provider_id は必須です' }, { status: 400 });

  const { data: provider, error } = await supabase.from('providers')
    .select(['id', 'name', 'slug', 'referral_code', 'published', ...PROVIDER_FIELDS].join(', '))
    .eq('id', provider_id).maybeSingle();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (!provider) return Response.json({ error: '店舗が見つかりません' }, { status: 404 });

  const staffCols = 'id, name, role, bio, photo_url, sort_order, bookable, booking_fee, is_public, is_featured';
  let staffQ = await supabase.from('provider_staff')
    .select(`${staffCols}, booking_fee_start_date`)
    .eq('provider_id', provider_id).order('sort_order').order('created_at');
  if (staffQ.error) staffQ = await supabase.from('provider_staff') // カラム未適用環境
    .select(staffCols).eq('provider_id', provider_id).order('sort_order').order('created_at');
  const [{ data: staff }, { data: services }] = await Promise.all([
    Promise.resolve(staffQ),
    supabase.from('provider_services')
      .select('id, name, description, price, duration, duration_minutes, category, sort_order, is_featured, is_trial')
      .eq('provider_id', provider_id).order('sort_order').order('created_at'),
  ]);
  return Response.json({ provider, staff: staff || [], services: services || [] });
}

export async function POST(request) {
  if (!checkAdmin(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  let body;
  try { body = await request.json(); } catch { return Response.json({ error: 'JSONが不正です' }, { status: 400 }); }
  const { provider_id, dry_run } = body || {};
  if (!provider_id) return Response.json({ error: 'provider_id は必須です' }, { status: 400 });

  const { data: provider } = await supabase.from('providers')
    .select('id, name, slug, referral_code, published').eq('id', provider_id).maybeSingle();
  if (!provider) return Response.json({ error: '店舗が見つかりません' }, { status: 404 });
  const folder = provider.referral_code || provider.id;

  // --- 入力の検証（書き込み前に全部確かめる） ---
  const providerUpdate = {};
  if (body.provider) {
    for (const key of PROVIDER_FIELDS) {
      if (body.provider[key] === undefined) continue;
      providerUpdate[key] = body.provider[key];
    }
    if (providerUpdate.business_hours !== undefined) {
      const cleaned = cleanBusinessHours(providerUpdate.business_hours);
      if (!cleaned) return Response.json({ error: 'business_hours は7曜日そろえて HH:MM 形式で指定してください' }, { status: 400 });
      providerUpdate.business_hours = cleaned;
    }
    if (providerUpdate.payment_methods !== undefined
        && (!Array.isArray(providerUpdate.payment_methods)
          || providerUpdate.payment_methods.some(m => typeof m !== 'string' || !m.trim()))) {
      return Response.json({ error: 'payment_methods は文字列の配列で指定してください' }, { status: 400 });
    }
    if (providerUpdate.facility_photos !== undefined
        && (!Array.isArray(providerUpdate.facility_photos)
          || providerUpdate.facility_photos.some(u => typeof u !== 'string' || !/^https:\/\//.test(u)))) {
      return Response.json({ error: 'facility_photos は https URL の配列で指定してください' }, { status: 400 });
    }
  }
  const staffIn = Array.isArray(body.staff) ? body.staff : [];
  const servicesIn = Array.isArray(body.services) ? body.services : [];
  const facilityIn = Array.isArray(body.facility_photos) ? body.facility_photos : [];
  for (const s of staffIn) {
    if (!s?.name?.trim()) return Response.json({ error: 'staff.name は必須です' }, { status: 400 });
    if (s.booking_fee_start_date !== undefined
        && normalizeBookingFeeStartDate(s.booking_fee_start_date) === undefined) {
      return Response.json({ error: `staff ${s.name}: booking_fee_start_date が不正です` }, { status: 400 });
    }
  }
  for (const s of servicesIn) {
    if (!s?.name?.trim() || !Number.isFinite(Number(s.price)) || Number(s.price) < 0) {
      return Response.json({ error: 'services.name / price が不正です' }, { status: 400 });
    }
  }

  const { data: curStaff } = await supabase.from('provider_staff')
    .select('id, name').eq('provider_id', provider_id);
  const { data: curServices } = await supabase.from('provider_services')
    .select('id, name').eq('provider_id', provider_id);
  // 空白の有無だけ違う同名（例:「木野樹也」と「木野 樹也」）を同一人物として扱い、二重登録を防ぐ
  const norm = n => String(n || '').replace(/[\s　]+/g, '');
  // 削除指定された重複行は同名判定の対象から外し、残す行へ更新が当たるようにする
  const staffDeleteIds = new Set(Array.isArray(body.staff_delete_ids) ? body.staff_delete_ids : []);
  const serviceDeleteIds = new Set(Array.isArray(body.services_delete_ids) ? body.services_delete_ids : []);
  const staffByName = new Map((curStaff || []).filter(s => !staffDeleteIds.has(s.id)).map(s => [norm(s.name), s.id]));
  const serviceByName = new Map((curServices || []).filter(s => !serviceDeleteIds.has(s.id)).map(s => [norm(s.name), s.id]));

  const summary = {
    provider_fields: Object.keys(providerUpdate),
    facility_photos_upload: facilityIn.length,
    staff_create: staffIn.filter(s => !staffByName.has(norm(s.name))).map(s => s.name.trim()),
    staff_update: staffIn.filter(s => staffByName.has(norm(s.name))).map(s => s.name.trim()),
    services_create: servicesIn.filter(s => !serviceByName.has(norm(s.name))).map(s => s.name.trim()),
    services_update: servicesIn.filter(s => serviceByName.has(norm(s.name))).map(s => s.name.trim()),
    staff_delete_ids: Array.isArray(body.staff_delete_ids) ? body.staff_delete_ids : [],
    services_delete_ids: Array.isArray(body.services_delete_ids) ? body.services_delete_ids : [],
  };
  if (dry_run) return Response.json({ dry_run: true, provider: provider.name, summary });

  try {
    // 店舗写真（base64指定があればアップロードして facility_photos を差し替える）
    if (facilityIn.length) {
      const urls = [];
      for (let i = 0; i < facilityIn.length; i++) {
        urls.push(await uploadPhoto(folder, `facility-${i + 1}`, facilityIn[i].base64, facilityIn[i].ext));
      }
      providerUpdate.facility_photos = urls;
    }
    if (Object.keys(providerUpdate).length) {
      const { error } = await supabase.from('providers').update(providerUpdate).eq('id', provider_id);
      if (error) throw new Error(`providers: ${error.message}`);
    }

    const staffResult = [];
    for (const s of staffIn) {
      const name = s.name.trim();
      const row = {
        name: name.slice(0, 100),
        role: s.role ? String(s.role).slice(0, 100) : null,
        bio: s.bio ? String(s.bio).slice(0, 800) : null,
        credentials: s.credentials ? String(s.credentials).slice(0, 400) : null,
        is_featured: !!s.is_featured,
        sort_order: Number.isFinite(Number(s.sort_order)) ? Number(s.sort_order) : 0,
        bookable: s.bookable === undefined ? true : !!s.bookable,
        // 指名料は将来導入の店舗もあるため、明示指定が無ければ0（課金しない）
        booking_fee: s.booking_fee ? Math.max(0, Number(s.booking_fee)) : 0,
        is_public: s.is_public === undefined ? true : !!s.is_public,
      };
      if (s.photo_base64) {
        row.photo_url = await uploadPhoto(folder, `staff-${row.sort_order + 1}`, s.photo_base64, s.photo_ext);
      } else if (s.photo_url) {
        row.photo_url = s.photo_url;
      }
      // 指名料の開始日（明示指定がある時だけ書く。nullで解除）
      if (s.booking_fee_start_date !== undefined) {
        row.booking_fee_start_date = normalizeBookingFeeStartDate(s.booking_fee_start_date);
      }
      const existingId = staffByName.get(norm(name));
      // 指名料の明示指定が無い更新では、店が設定済みの指名料を上書きしない
      if (existingId && s.booking_fee === undefined) delete row.booking_fee;
      const q = existingId
        ? supabase.from('provider_staff').update(row).eq('id', existingId).eq('provider_id', provider_id)
        : supabase.from('provider_staff').insert({ provider_id, ...row });
      const { data, error } = await q.select('id, name, photo_url').single();
      if (error) throw new Error(`provider_staff ${name}: ${error.message}`);
      staffResult.push({ ...data, action: existingId ? 'updated' : 'created' });
    }

    const serviceResult = [];
    for (const s of servicesIn) {
      const name = s.name.trim();
      const row = {
        name: name.slice(0, 200),
        description: s.description ? String(s.description).slice(0, 2000) : null,
        price: Number(s.price),
        duration: s.duration ? String(s.duration).slice(0, 50) : null,
        duration_minutes: s.duration_minutes ? Number(s.duration_minutes) : null,
        category: s.category ? String(s.category).slice(0, 100) : null,
        sort_order: Number.isFinite(Number(s.sort_order)) ? Number(s.sort_order) : 0,
        is_featured: !!s.is_featured,
        is_trial: !!s.is_trial,
      };
      const existingId = serviceByName.get(norm(name));
      const q = existingId
        ? supabase.from('provider_services').update(row).eq('id', existingId).eq('provider_id', provider_id)
        : supabase.from('provider_services').insert({ provider_id, ...row });
      const { data, error } = await q.select('id, name, price').single();
      if (error) throw new Error(`provider_services ${name}: ${error.message}`);
      serviceResult.push({ ...data, action: existingId ? 'updated' : 'created' });
    }

    // 明示指定されたIDだけ削除する（重複登録の後始末用。店舗IDも一致する行のみ）
    const deleted = { staff: [], services: [] };
    for (const id of summary.staff_delete_ids) {
      const { data, error } = await supabase.from('provider_staff')
        .delete().eq('id', id).eq('provider_id', provider_id).select('id, name');
      if (error) throw new Error(`provider_staff delete ${id}: ${error.message}`);
      deleted.staff.push(...(data || []));
    }
    for (const id of summary.services_delete_ids) {
      const { data, error } = await supabase.from('provider_services')
        .delete().eq('id', id).eq('provider_id', provider_id).select('id, name');
      if (error) throw new Error(`provider_services delete ${id}: ${error.message}`);
      deleted.services.push(...(data || []));
    }

    return Response.json({
      ok: true, provider: provider.name, summary, deleted,
      provider_updated_fields: Object.keys(providerUpdate),
      staff: staffResult, services: serviceResult,
    });
  } catch (e) {
    return Response.json({ error: e.message, summary }, { status: 500 });
  }
}
