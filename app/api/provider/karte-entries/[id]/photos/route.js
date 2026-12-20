// POST   /api/provider/karte-entries/[id]/photos → カルテ記録に写真を1枚追加（店舗本人のみ）
// DELETE /api/provider/karte-entries/[id]/photos → { photo_id } 写真を1枚削除（ストレージ側も消す）
// 保存先は非公開バケット customer-records（lib/karte-photos.js）。お客様には見せない。
export const dynamic = 'force-dynamic';
import { randomUUID } from 'crypto';
import { getSupabase } from '@/lib/supabase';
import { withAudit } from '@/lib/activity-log';
import { CUSTOMER_RECORD_BUCKET, uploadCustomerRecordPhoto } from '@/lib/customer-record-photos';
import { KARTE_PHOTO_KEY, KARTE_PHOTO_MAX_PER_ENTRY, kartePhotoPaths, kartePhotoId } from '@/lib/karte-photos';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });

async function getProviderByToken(token) {
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return null;
  const { data } = await supabase.from('providers').select('id').eq('email', user.email).single();
  return data || null;
}

// 自店のカルテ記録だけを対象にする（他店舗の記録IDを渡されても触れない）
async function loadOwnEntry(providerId, entryId) {
  const { data } = await supabase
    .from('provider_karte_entries')
    .select('id, provider_id, custom_values')
    .eq('id', entryId)
    .eq('provider_id', providerId)
    .maybeSingle();
  return data || null;
}

async function savePaths(entry, paths) {
  const custom_values = { ...(entry.custom_values || {}), [KARTE_PHOTO_KEY]: paths };
  const { error } = await supabase
    .from('provider_karte_entries')
    .update({ custom_values })
    .eq('id', entry.id)
    .eq('provider_id', entry.provider_id);
  if (error) throw new Error(error.message);
}

const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

async function __POST(request, { params }) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const provider = await getProviderByToken(authHeader.replace('Bearer ', ''));
  if (!provider) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const entry = await loadOwnEntry(provider.id, id);
  if (!entry) return Response.json({ error: '記録が見つかりません' }, { status: 404 });

  const paths = kartePhotoPaths(entry);
  if (paths.length >= KARTE_PHOTO_MAX_PER_ENTRY) {
    return Response.json({ error: `写真は1つの記録に${KARTE_PHOTO_MAX_PER_ENTRY}枚までです` }, { status: 400 });
  }

  const { photo_base64, media_type } = await request.json().catch(() => ({}));
  if (!photo_base64 || !TYPES[media_type]) {
    return Response.json({ error: '対応していない画像形式です（JPEG・PNG・WebPでお願いします）' }, { status: 400 });
  }
  // クライアント側で1600px・JPEG圧縮済みの想定。姿勢分析と同じ上限で止める
  if (photo_base64.length > 6_000_000) {
    return Response.json({ error: '写真サイズが大きすぎます。もう少し小さい写真でお試しください' }, { status: 400 });
  }

  const path = `karte/${provider.id}/${entry.id}/${randomUUID()}.${TYPES[media_type]}`;
  try {
    await uploadCustomerRecordPhoto(supabase, path, Buffer.from(photo_base64, 'base64'), media_type);
    await savePaths(entry, [...paths, path]);
  } catch (e) {
    // DBに残らなかった写真はストレージにも残さない
    await supabase.storage.from(CUSTOMER_RECORD_BUCKET).remove([path]).catch(() => {});
    return Response.json({ error: e.message || '写真を保存できませんでした' }, { status: 500 });
  }

  const { data: signed } = await supabase.storage
    .from(CUSTOMER_RECORD_BUCKET)
    .createSignedUrl(path, 3600);
  return Response.json({ id: kartePhotoId(path), url: signed?.signedUrl || null });
}

async function __DELETE(request, { params }) {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const provider = await getProviderByToken(authHeader.replace('Bearer ', ''));
  if (!provider) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const { id } = await params;
  const entry = await loadOwnEntry(provider.id, id);
  if (!entry) return Response.json({ error: '記録が見つかりません' }, { status: 404 });

  const { photo_id } = await request.json().catch(() => ({}));
  const paths = kartePhotoPaths(entry);
  const target = paths.find(p => kartePhotoId(p) === photo_id);
  if (!target) return Response.json({ error: '写真が見つかりません' }, { status: 404 });

  try {
    await savePaths(entry, paths.filter(p => p !== target));
  } catch (e) {
    return Response.json({ error: e.message || '写真を削除できませんでした' }, { status: 500 });
  }
  // 記録から外してから実体を消す（消し損ねても表示には出ない）
  await supabase.storage.from(CUSTOMER_RECORD_BUCKET).remove([target]).catch(() => {});
  return Response.json({ ok: true });
}

export const POST = withAudit(__POST);
export const DELETE = withAudit(__DELETE);
