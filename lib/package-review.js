// 回数券の「推測入力」「要確認（不明）」バッジ（2026-12-20 渡邉要望）。
// 構築代行で、根拠はあるが確定ではない回数券を推測で入れた場合と、
// 回数券まわりが不明で入れられなかった場合に、店舗側だけに見える目印を付ける。
// 詳細には注釈（推測の根拠／何が不明か）と根拠リンクを出し、問題なければ
// 「確定」でバッジを消す。残り回数を編集して保存した場合も推測扱いは外れる。
// お客様本人には一切見せない（店舗・運営向けAPIだけが返す）。
//
// 保存先: 専用カラム追加（DDL）の本番適用手段がこの作業環境に無いため、
// provider_customer_segments（店舗ごとの絞り込み保存用jsonb）に予約名の行を1つ作り、
// filters.items に顧客キーごとの状態を持つ。絞り込み一覧APIでは予約名を除外する。
// 将来 provider_package_reviews テーブル（supabase-package-review.sql）へ移す時は、
// このファイルの読み書きだけを差し替えればよい。
export const PACKAGE_REVIEW_SEGMENT_NAME = '__package_review__';
export const REVIEW_KINDS = ['estimated', 'unknown'];

const cleanText = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const cleanUrl = v => {
  const s = cleanText(v, 1000);
  return s && /^https?:\/\//i.test(s) ? s : null;
};

// 顧客キーは manual_id 優先（代行投入は非会員顧客が起点）。会員だけの場合は user_id。
export function reviewKey({ manual_id, user_id } = {}) {
  if (manual_id) return `manual:${manual_id}`;
  if (user_id) return `user:${user_id}`;
  return null;
}

export function normalizeReview(input, prev = null) {
  if (!input || !REVIEW_KINDS.includes(input.kind)) return null;
  return {
    kind: input.kind,
    note: cleanText(input.note, 1000),
    source_url: cleanUrl(input.source_url),
    customer_package_id: input.customer_package_id || prev?.customer_package_id || null,
    manual_id: input.manual_id || prev?.manual_id || null,
    user_id: input.user_id || prev?.user_id || null,
    created_at: prev?.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

async function loadRow(supabase, providerId) {
  const { data } = await supabase.from('provider_customer_segments')
    .select('id, filters').eq('provider_id', providerId)
    .eq('name', PACKAGE_REVIEW_SEGMENT_NAME).maybeSingle();
  return data || null;
}

// { [key]: review } を返す。読めなければ空（バッジが出ないだけで一覧は壊さない）。
export async function loadPackageReviews(supabase, providerId) {
  try {
    const row = await loadRow(supabase, providerId);
    const items = row?.filters?.items;
    return items && typeof items === 'object' ? items : {};
  } catch { return {}; }
}

async function saveItems(supabase, providerId, items) {
  const row = await loadRow(supabase, providerId);
  const filters = { v: 1, items };
  if (row) {
    const { error } = await supabase.from('provider_customer_segments')
      .update({ filters }).eq('id', row.id);
    if (error) throw new Error(`package_review: ${error.message}`);
  } else {
    const { error } = await supabase.from('provider_customer_segments')
      .insert({ provider_id: providerId, name: PACKAGE_REVIEW_SEGMENT_NAME, filters });
    if (error) throw new Error(`package_review: ${error.message}`);
  }
}

// 推測・要確認マークを付ける（同じ顧客の既存マークは上書き）。
export async function setPackageReview(supabase, providerId, input) {
  const key = reviewKey(input);
  if (!key) throw new Error('package_review: 顧客が指定されていません');
  const items = await loadPackageReviews(supabase, providerId);
  const review = normalizeReview(input, items[key]);
  if (!review) throw new Error('package_review: kind が不正です');
  items[key] = review;
  await saveItems(supabase, providerId, items);
  return review;
}

// 確定（バッジを消す）。誰がいつ確定したかは履歴として残すが、表示は通常に戻る。
export async function confirmPackageReview(supabase, providerId, { manual_id, user_id, customer_package_id, confirmed_by } = {}) {
  const items = await loadPackageReviews(supabase, providerId);
  const keys = [reviewKey({ manual_id }), reviewKey({ user_id })].filter(Boolean);
  let hit = keys.find(k => items[k]);
  if (!hit && customer_package_id) {
    hit = Object.keys(items).find(k => items[k]?.customer_package_id === customer_package_id);
  }
  if (!hit) return null;
  const prev = items[hit];
  delete items[hit];
  items.__history__ = [...(Array.isArray(items.__history__) ? items.__history__ : []),
    { ...prev, confirmed_at: new Date().toISOString(), confirmed_by: confirmed_by || null }].slice(-200);
  await saveItems(supabase, providerId, items);
  return prev;
}

// 一覧表示用に、顧客ごとの種別だけを引く。
export function reviewKindOf(items, { manual_id, user_id } = {}) {
  const r = items?.[reviewKey({ manual_id })] || items?.[reviewKey({ user_id })];
  return r && REVIEW_KINDS.includes(r.kind) ? r.kind : null;
}

export function reviewOf(items, { manual_id, user_id, customer_package_id } = {}) {
  const r = items?.[reviewKey({ manual_id })] || items?.[reviewKey({ user_id })]
    || (customer_package_id
      ? Object.values(items || {}).find(x => x && typeof x === 'object' && x.customer_package_id === customer_package_id)
      : null);
  return r && REVIEW_KINDS.includes(r.kind) ? r : null;
}
