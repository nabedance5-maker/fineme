// カルテ記録（provider_karte_entries）に添付する写真の保管と表示（2026-12-20 渡邉要望）。
// お客様の身体写真であり得るため、姿勢分析・健診写真と同じ非公開バケット
// customer-records に保存し、表示は期限付き署名URLで行う。公開URLは作らない。
//
// 保存先パスの持ち方: 専用カラム追加（DDL）の本番適用手段がこの作業環境に無いため、
// custom_values の予約キー __karte_photo_paths にパス配列を持つ。カルテ項目の
// field_id（UUID）と衝突しないキーにし、表示・AI分析・接客メモの各所で除外する。
// 将来 photo_paths カラムへ移す時は、このファイルの読み書きだけを差し替えればよい。
import { CUSTOMER_RECORD_BUCKET } from '@/lib/customer-record-photos';

export const KARTE_PHOTO_KEY = '__karte_photo_paths';
export const KARTE_PHOTO_MAX_PER_ENTRY = 10;
const SIGNED_URL_TTL_SECONDS = 3600;

export function kartePhotoPaths(entry) {
  const v = entry?.custom_values?.[KARTE_PHOTO_KEY];
  return Array.isArray(v) ? v.filter(p => typeof p === 'string' && p) : [];
}

// クライアントから届いた custom_values に予約キーを混ぜて他人の写真パスを
// 紐付けられないよう、保存前に必ず落とす。
export function stripKartePhotoKey(customValues) {
  if (!customValues || typeof customValues !== 'object') return {};
  const { [KARTE_PHOTO_KEY]: _dropped, ...rest } = customValues;
  return rest;
}

export function kartePhotoId(path) {
  return String(path || '').split('/').pop() || '';
}

// 記録一覧を、写真の署名URL（photos: [{id, url}]）付き・予約キー除去済みで返す。
export async function withKartePhotos(supabase, entries) {
  const rows = Array.isArray(entries) ? entries : [];
  const paths = [...new Set(rows.flatMap(e => kartePhotoPaths(e)))];
  const signedByPath = new Map();
  if (paths.length) {
    const { data } = await supabase.storage
      .from(CUSTOMER_RECORD_BUCKET)
      .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);
    (data || []).forEach(d => { if (d?.path && d.signedUrl) signedByPath.set(d.path, d.signedUrl); });
  }
  return rows.map(e => ({
    ...e,
    custom_values: stripKartePhotoKey(e.custom_values),
    photos: kartePhotoPaths(e)
      .map(p => ({ id: kartePhotoId(p), url: signedByPath.get(p) || null }))
      .filter(p => p.url),
  }));
}
