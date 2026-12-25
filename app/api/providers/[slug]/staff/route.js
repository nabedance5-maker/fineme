// GET /api/providers/[slug]/staff → 公開ページ用スタッフ一覧
export const dynamic = 'force-dynamic';
import { getSupabase } from '@/lib/supabase';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

export async function GET(request, { params }) {
  const { slug } = await params;

  const { data: provider } = await supabase
    .from('providers')
    .select('id')
    .eq('slug', slug)
    .eq('published', true)
    .eq('admin_hidden', false)
    .single();

  if (!provider) return Response.json([]);

  const staffCols = 'id, name, role, bio, photo_url, experience_years, credentials, is_featured, sort_order, bookable, booking_fee';
  let { data, error } = await supabase
    .from('provider_staff')
    .select(`${staffCols}, booking_fee_start_date`)
    .eq('provider_id', provider.id)
    .eq('is_public', true)
    .order('is_featured', { ascending: false })
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) { // booking_fee_start_date 未適用環境では従来の列だけで読む
    ({ data, error } = await supabase
      .from('provider_staff')
      .select(staffCols)
      .eq('provider_id', provider.id)
      .eq('is_public', true)
      .order('is_featured', { ascending: false })
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }));
  }

  if (error) return Response.json([]);
  const staff = data || [];
  if (!staff.length) return Response.json([]);

  const { data: photos } = await supabase
    .from('provider_staff_gallery')
    .select('id, staff_id, image_url, caption')
    .in('staff_id', staff.map(s => s.id))
    .order('created_at', { ascending: true });
  const byStaff = {};
  (photos || []).forEach(ph => { (byStaff[ph.staff_id] = byStaff[ph.staff_id] || []).push({ id: ph.id, image_url: ph.image_url, caption: ph.caption }); });

  return Response.json(staff.map(s => ({ ...s, gallery: byStaff[s.id] || [] })));
}
