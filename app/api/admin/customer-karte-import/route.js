// POST   /api/admin/customer-karte-import → 運営代行: 非会員顧客1人分のカルテ一括取り込み
// DELETE /api/admin/customer-karte-import → 上記で作った分の取り消し
// GET    /api/admin/customer-karte-import?provider_id=&manual_customer_id= → 件数照合
// 店舗パスワードを受け取らず、運営が店舗ID指定で初期設定を代行するための入口（2026-12-19）。
// dry_run で件数だけ確認でき、同名の非会員顧客が既にいれば 409 で止める（二重投入防止）。
// 途中で失敗したら、この投入で作った分を消してからエラーを返す。
// POST {action:'grant_package', provider_id, manual_customer_id, package, dry_run}
//   → 投入済み顧客へ回数券だけ後付け（2026-12-20）。既に回数券があれば 409。
// DELETE {package_only:true, ...} → 後付けした回数券だけ取り消し（カルテは残す）。
// 回数券の推測・要確認バッジ（2026-12-20）：grant_package の package.review
//   {kind:'estimated', note, source_url} で推測バッジ付き付与。
// POST {action:'mark_unknown', provider_id, manual_customer_id, note, source_url}
//   → 回数券が不明な顧客に「回数券 要確認」バッジを付ける。
// POST {action:'clear_review', provider_id, manual_customer_id} → バッジを消す（確定）。
// POST {action:'normalize_packages', provider_id, tickets, definitions, assignments, dry_run}
//   → チケット→回数券定義の順に作り、既存顧客の回数券の参照先だけ付け替える
//     （2026-12-22、代行投入で自動生成された定義の是正）。顧客側の総数・使用・
//     残り・購入日・推測/要確認バッジは変えない。付け替え前のIDを返し、
//     参照されなくなった旧定義・旧チケットは無効化する。
// POST {action:'append_entries', provider_id, manual_customer_id, fields, entries, dry_run}
//   → 投入済み顧客へカルテ記録だけ追記（2026-12-22、読み落とし補完）。
//     顧客・回数券・バッジには触れない。日付・メモ・メニュー・測定値が
//     完全一致する既存記録は二重追記せず skipped として数える。
export const dynamic = 'force-dynamic';
export const maxDuration = 120;
import { getSupabase } from '@/lib/supabase';
import { ensureManualLinked } from '@/lib/customer-accounts';
import { loadPackageReviews, setPackageReview, confirmPackageReview, reviewOf } from '@/lib/package-review';

const supabase = new Proxy({}, { get(_, p) { return getSupabase()[p]; } });
const ADMIN_KEY = process.env.ADMIN_API_KEY || '';

function checkAdmin(request) {
  const key = request.headers.get('x-admin-key') || request.headers.get('x-internal-key');
  return key && ADMIN_KEY && key === ADMIN_KEY;
}
const jstNoon = d => `${d}T12:00:00+09:00`;

async function rollback(created) {
  const errors = [];
  const del = async (table, col, val) => {
    if (!val) return;
    const { error } = await supabase.from(table).delete().eq(col, val);
    if (error) errors.push(`${table}: ${error.message}`);
  };
  if (created.customer_package_id) await del('package_usages', 'customer_package_id', created.customer_package_id);
  await del('customer_packages', 'id', created.customer_package_id);
  await del('provider_karte_entries', 'manual_customer_id', created.manual_customer_id);
  await del('provider_customer_profiles', 'manual_customer_id', created.manual_customer_id);
  if (created.user_id) await del('provider_customer_profiles', 'user_id', created.user_id);
  await del('provider_manual_customers', 'id', created.manual_customer_id);
  for (const fid of created.field_ids || []) await del('provider_karte_fields', 'id', fid);
  await del('service_packages', 'id', created.service_package_id);
  await del('provider_tickets', 'id', created.ticket_id);
  return errors;
}


// 回数券の種類（同名・同回数があれば再利用）と顧客への付与＋使用記録。
// created には取り消し用に、この呼び出しで作った分のIDだけを記録する。
async function grantPackage(provider_id, manual_customer_id, pkg, created) {
  let { data: sp } = await supabase.from('service_packages')
    .select('id, name, total_sessions, ticket_id').eq('provider_id', provider_id)
    .eq('name', pkg.name).eq('total_sessions', pkg.total_sessions).maybeSingle();
  if (!sp) {
    const { data: tk, error: tkErr } = await supabase.from('provider_tickets')
      .insert({ provider_id, name: pkg.name }).select('id').single();
    if (tkErr) throw new Error(`provider_tickets: ${tkErr.message}`);
    created.ticket_id = tk.id;
    const { data, error } = await supabase.from('service_packages').insert({
      provider_id, name: pkg.name, total_sessions: pkg.total_sessions,
      price: Number.isFinite(pkg.price) ? pkg.price : null,
      validity_days: null, expires_on: null, package_type: 'fixed_count', ticket_id: tk.id,
    }).select('id, name, total_sessions, ticket_id').single();
    if (error) throw new Error(`service_packages: ${error.message}`);
    sp = data;
    created.service_package_id = sp.id;
  }
  const linked = await ensureManualLinked(provider_id, manual_customer_id).catch(e => ({ error: e.message }));
  if (linked.error) throw new Error(`ensureManualLinked: ${linked.error}`);
  created.user_id = linked.userId;
  const { data: cp, error: cpErr } = await supabase.from('customer_packages').insert({
    provider_id, package_id: sp.id, user_id: linked.userId, package_name: sp.name,
    total_sessions: sp.total_sessions, package_type: 'fixed_count',
    purchased_at: pkg.purchased_at ? jstNoon(pkg.purchased_at) : null,
    expires_at: null, ticket_id: sp.ticket_id || null, source: 'import',
  }).select('id').single();
  if (cpErr) throw new Error(`customer_packages: ${cpErr.message}`);
  created.customer_package_id = cp.id;
  const usages = (pkg.used_dates || []).map(d => ({ customer_package_id: cp.id, used_at: jstNoon(d) }));
  if (usages.length) {
    const { error } = await supabase.from('package_usages').insert(usages);
    if (error) throw new Error(`package_usages: ${error.message}`);
  }
  return { service_package_id: sp.id, customer_package_id: cp.id,
    total_sessions: sp.total_sessions, used: usages.length,
    remaining: sp.total_sessions - usages.length, purchased_at: pkg.purchased_at || null };
}

// 投入済み顧客への回数券後付け。二重付与防止に、既存の回数券が1件でもあれば止める。
async function grantPackageToExisting(body) {
  const { provider_id, manual_customer_id, dry_run, package: pkg } = body;
  if (!provider_id || !manual_customer_id || !pkg?.name || !Number.isInteger(pkg.total_sessions) || pkg.total_sessions <= 0) {
    return Response.json({ error: 'provider_id / manual_customer_id / package.name / package.total_sessions は必須です' }, { status: 400 });
  }
  const usedDates = pkg.used_dates || [];
  if (!Array.isArray(usedDates) || usedDates.length > pkg.total_sessions
      || usedDates.some(d => !/^\d{4}-\d{2}-\d{2}$/.test(d))
      || (pkg.purchased_at && !/^\d{4}-\d{2}-\d{2}$/.test(pkg.purchased_at))) {
    return Response.json({ error: 'package.used_dates / purchased_at の形式が不正です' }, { status: 400 });
  }
  const { data: provider } = await supabase.from('providers').select('id, slug').eq('id', provider_id).maybeSingle();
  if (!provider) return Response.json({ error: '店舗が見つかりません' }, { status: 404 });
  const { data: mc } = await supabase.from('provider_manual_customers')
    .select('id, linked_user_id').eq('id', manual_customer_id).eq('provider_id', provider_id).maybeSingle();
  if (!mc) return Response.json({ error: '顧客が見つかりません' }, { status: 404 });
  if (mc.linked_user_id) {
    const { data: cps } = await supabase.from('customer_packages')
      .select('id').eq('provider_id', provider_id).eq('user_id', mc.linked_user_id);
    if (cps?.length) {
      return Response.json({ error: 'この顧客には既に回数券が付いています', existing_count: cps.length }, { status: 409 });
    }
  }
  const review = pkg.review && pkg.review.kind === 'estimated' ? pkg.review : null;
  const summary = { provider_slug: provider.slug, manual_customer_id,
    package: { name: pkg.name, total_sessions: pkg.total_sessions,
      used: usedDates.length, remaining: pkg.total_sessions - usedDates.length },
    review: review ? { kind: 'estimated', note: review.note || null, source_url: review.source_url || null } : null };
  if (dry_run) return Response.json({ dry_run: true, ...summary });
  const created = { field_ids: [] };
  try {
    const packageResult = await grantPackage(provider_id, manual_customer_id, pkg, created);
    let savedReview = null;
    if (review) {
      savedReview = await setPackageReview(supabase, provider_id, {
        kind: 'estimated', note: review.note, source_url: review.source_url,
        manual_id: manual_customer_id, user_id: created.user_id || mc.linked_user_id || null,
        customer_package_id: packageResult.customer_package_id,
      });
    }
    return Response.json({ ok: true, ...summary, review: savedReview,
      ticket_id: created.ticket_id || null, package_result: packageResult });
  } catch (e) {
    // 後付けで作った回数券まわりだけ消す（カルテ・顧客は残す）
    const rollbackErrors = await rollback({ customer_package_id: created.customer_package_id,
      service_package_id: created.service_package_id, ticket_id: created.ticket_id, field_ids: [] });
    return Response.json({ error: e.message, rolled_back: rollbackErrors.length === 0, rollback_errors: rollbackErrors }, { status: 500 });
  }
}

// 回数券まわりが不明な顧客への「回数券 要確認」バッジ付け／確定（バッジ消去）。
async function reviewAction(body) {
  const { provider_id, manual_customer_id, dry_run } = body;
  if (!provider_id || !manual_customer_id) {
    return Response.json({ error: 'provider_id / manual_customer_id は必須です' }, { status: 400 });
  }
  const { data: mc } = await supabase.from('provider_manual_customers')
    .select('id, linked_user_id').eq('id', manual_customer_id).eq('provider_id', provider_id).maybeSingle();
  if (!mc) return Response.json({ error: '顧客が見つかりません' }, { status: 404 });
  if (body.action === 'mark_unknown') {
    const input = { kind: 'unknown', note: body.note, source_url: body.source_url,
      manual_id: manual_customer_id, user_id: mc.linked_user_id || null };
    if (dry_run) return Response.json({ dry_run: true, manual_customer_id, review: input });
    const review = await setPackageReview(supabase, provider_id, input);
    return Response.json({ ok: true, manual_customer_id, review });
  }
  // clear_review
  if (dry_run) return Response.json({ dry_run: true, manual_customer_id, clear_review: true });
  const prev = await confirmPackageReview(supabase, provider_id,
    { manual_id: manual_customer_id, user_id: mc.linked_user_id, confirmed_by: '運営代行' });
  return Response.json({ ok: true, manual_customer_id, cleared: prev });
}

// 投入済み顧客へのカルテ記録の追記（読み落とし補完）。削除・再投入はしない。
// 完全一致（日付・メモ・メニュー・測定値）の既存記録は skipped にして再実行でも増えない。
async function appendEntriesToExisting(body) {
  const { provider_id, manual_customer_id, dry_run, fields, entries } = body;
  if (!provider_id || !manual_customer_id || !Array.isArray(entries) || entries.length === 0 || entries.length > 200) {
    return Response.json({ error: 'provider_id / manual_customer_id / entries（1〜200件）は必須です' }, { status: 400 });
  }
  if (entries.some(e => !/^\d{4}-\d{2}-\d{2}$/.test(e?.date || '')
      || (e.note != null && typeof e.note !== 'string')
      || (e.menu_name != null && typeof e.menu_name !== 'string')
      || (e.measures != null && (typeof e.measures !== 'object' || Array.isArray(e.measures)
          || Object.values(e.measures).some(v => v != null && !Number.isFinite(v)))))) {
    return Response.json({ error: 'entries の形式が不正です' }, { status: 400 });
  }
  const { data: provider } = await supabase.from('providers').select('id, slug').eq('id', provider_id).maybeSingle();
  if (!provider) return Response.json({ error: '店舗が見つかりません' }, { status: 404 });
  const { data: mc } = await supabase.from('provider_manual_customers')
    .select('id').eq('id', manual_customer_id).eq('provider_id', provider_id).maybeSingle();
  if (!mc) return Response.json({ error: '顧客が見つかりません' }, { status: 404 });

  const fieldLabels = [...new Set([...(fields || []).map(f => f.label),
    ...entries.flatMap(e => Object.keys(e.measures || {}))].filter(Boolean))];
  const { data: existingFields } = await supabase.from('provider_karte_fields')
    .select('id, label, sort_order').eq('provider_id', provider_id);
  const fieldIdByLabel = {};
  for (const label of fieldLabels) {
    const hit = (existingFields || []).find(f => f.label === label);
    if (hit) fieldIdByLabel[label] = hit.id;
  }
  const missingLabels = fieldLabels.filter(l => !fieldIdByLabel[l]);
  if (missingLabels.length && dry_run) {
    return Response.json({ error: `カルテ項目が存在しません: ${missingLabels.join(', ')}` }, { status: 400 });
  }

  const { data: existing, error: exErr } = await supabase.from('provider_karte_entries')
    .select('id, custom_values, menu_name, note, created_at')
    .eq('provider_id', provider_id).eq('manual_customer_id', manual_customer_id);
  if (exErr) return Response.json({ error: `karte_entries: ${exErr.message}` }, { status: 500 });
  const keyOf = (date, note, menu, values) => JSON.stringify([date, note || null, menu || null,
    Object.fromEntries(Object.entries(values || {}).sort(([a], [b]) => a < b ? -1 : 1))]);
  const existingKeys = new Set((existing || []).map(e =>
    keyOf(String(e.created_at).slice(0, 10), e.note, e.menu_name, e.custom_values)));
  const toInsert = [];
  let skipped = 0;
  for (const e of entries) {
    const values = Object.fromEntries(fieldLabels
      .filter(l => e.measures?.[l] != null && fieldIdByLabel[l])
      .map(l => [fieldIdByLabel[l], e.measures[l]]));
    const key = keyOf(e.date, e.note, e.menu_name, values);
    if (existingKeys.has(key)) { skipped++; continue; }
    existingKeys.add(key);
    toInsert.push({ provider_id, manual_customer_id, note: e.note || null,
      menu_name: e.menu_name || null, custom_values: values, created_at: jstNoon(e.date) });
  }
  const summary = { provider_slug: provider.slug, manual_customer_id,
    existing_entries: existing?.length || 0, requested: entries.length,
    would_insert: toInsert.length, skipped_duplicates: skipped,
    date_from: entries.map(e => e.date).sort()[0],
    date_to: entries.map(e => e.date).sort().at(-1) };
  if (dry_run) return Response.json({ dry_run: true, ...summary });

  const insertedIds = [];
  try {
    let sortOrder = Math.max(0, ...(existingFields || []).map(f => f.sort_order || 0));
    for (const label of missingLabels) {
      const { data, error } = await supabase.from('provider_karte_fields')
        .insert({ provider_id, label, field_type: 'number', sort_order: ++sortOrder }).select('id').single();
      if (error) throw new Error(`karte_fields: ${error.message}`);
      fieldIdByLabel[label] = data.id;
    }
    // 項目を新規作成した場合は測定値を付け直す（通常は既存項目のみ）
    if (missingLabels.length) {
      let n = 0;
      for (const e of entries) {
        const values = Object.fromEntries(fieldLabels
          .filter(l => e.measures?.[l] != null).map(l => [fieldIdByLabel[l], e.measures[l]]));
        if (n < toInsert.length && toInsert[n].created_at === jstNoon(e.date)
            && toInsert[n].note === (e.note || null) && toInsert[n].menu_name === (e.menu_name || null)) {
          toInsert[n].custom_values = values; n++;
        }
      }
    }
    for (let i = 0; i < toInsert.length; i += 100) {
      const { data, error } = await supabase.from('provider_karte_entries')
        .insert(toInsert.slice(i, i + 100)).select('id');
      if (error) throw new Error(`karte_entries: ${error.message}`);
      insertedIds.push(...(data || []).map(r => r.id));
    }
    return Response.json({ ok: true, ...summary, inserted: insertedIds.length,
      inserted_ids: insertedIds, entries_after: (existing?.length || 0) + insertedIds.length });
  } catch (e) {
    const rollbackErrors = [];
    if (insertedIds.length) {
      const { error } = await supabase.from('provider_karte_entries').delete().in('id', insertedIds);
      if (error) rollbackErrors.push(`karte_entries: ${error.message}`);
    }
    return Response.json({ error: e.message, rolled_back: rollbackErrors.length === 0,
      rollback_errors: rollbackErrors }, { status: 500 });
  }
}

// 代行投入で付与のたびに自動生成された回数券定義を、推測できるチケットと
// 回数券定義へ付け替える是正。まずチケット、次に回数券定義を作り、最後に
// 既存顧客の customer_packages の参照先（package_id / ticket_id / package_name）
// だけを更新する。総数・使用記録・購入日・バッジには触れない。
async function normalizePackages(body) {
  const { provider_id, dry_run, tickets, definitions, assignments } = body;
  if (!provider_id || !Array.isArray(tickets) || !tickets.length
      || !Array.isArray(definitions) || !definitions.length
      || !Array.isArray(assignments) || !assignments.length || assignments.length > 200) {
    return Response.json({ error: 'provider_id / tickets / definitions / assignments は必須です' }, { status: 400 });
  }
  const ticketKeys = new Set(tickets.map(t => t.key));
  const defKeys = new Set(definitions.map(d => d.key));
  if (tickets.some(t => !t.key || !t.name?.trim())
      || definitions.some(d => !d.key || !d.name?.trim() || !ticketKeys.has(d.ticket_key)
          || !Number.isInteger(d.total_sessions) || d.total_sessions <= 0
          || (d.price != null && !Number.isFinite(d.price)))
      || assignments.some(a => !a.manual_customer_id || !defKeys.has(a.definition_key))
      || new Set(assignments.map(a => a.manual_customer_id)).size !== assignments.length) {
    return Response.json({ error: 'tickets / definitions / assignments の形式が不正です' }, { status: 400 });
  }
  const { data: provider } = await supabase.from('providers').select('id, slug').eq('id', provider_id).maybeSingle();
  if (!provider) return Response.json({ error: '店舗が見つかりません' }, { status: 404 });

  const [{ data: existingTickets }, { data: existingDefs }, { data: manualCustomers }] = await Promise.all([
    supabase.from('provider_tickets').select('id, name, description, active, sort_order')
      .eq('provider_id', provider_id).order('sort_order').order('created_at'),
    supabase.from('service_packages')
      .select('id, name, total_sessions, price, ticket_id, package_type, active')
      .eq('provider_id', provider_id).order('created_at'),
    supabase.from('provider_manual_customers').select('id, linked_user_id')
      .eq('provider_id', provider_id).in('id', assignments.map(a => a.manual_customer_id)),
  ]);
  const mcById = Object.fromEntries((manualCustomers || []).map(m => [m.id, m]));
  if (Object.keys(mcById).length !== assignments.length
      || assignments.some(a => !mcById[a.manual_customer_id]?.linked_user_id)) {
    return Response.json({ error: '対象顧客が見つからない、または紐付けがありません' }, { status: 404 });
  }
  const userIds = assignments.map(a => mcById[a.manual_customer_id].linked_user_id);
  const { data: cps, error: cpErr } = await supabase.from('customer_packages')
    .select('id, user_id, package_id, ticket_id, package_name, total_sessions, purchased_at, expires_at')
    .eq('provider_id', provider_id).in('user_id', userIds);
  if (cpErr) return Response.json({ error: `customer_packages: ${cpErr.message}` }, { status: 500 });
  const cpByUser = {};
  for (const cp of cps || []) (cpByUser[cp.user_id] ||= []).push(cp);
  if (assignments.some(a => (cpByUser[mcById[a.manual_customer_id].linked_user_id] || []).length !== 1)) {
    return Response.json({ error: '対象顧客の回数券が1件ではありません' }, { status: 409 });
  }
  const { data: usages } = await supabase.from('package_usages')
    .select('customer_package_id').in('customer_package_id', (cps || []).map(c => c.id)).is('undone_at', null);
  const usedByCp = {};
  for (const u of usages || []) usedByCp[u.customer_package_id] = (usedByCp[u.customer_package_id] || 0) + 1;
  const reviewItems = await loadPackageReviews(supabase, provider_id);
  const before = assignments.map(a => {
    const mc = mcById[a.manual_customer_id];
    const cp = cpByUser[mc.linked_user_id][0];
    return { manual_customer_id: a.manual_customer_id, definition_key: a.definition_key,
      customer_package_id: cp.id, service_package_id: cp.package_id, ticket_id: cp.ticket_id,
      package_name: cp.package_name, total_sessions: cp.total_sessions,
      used: usedByCp[cp.id] || 0, remaining: cp.total_sessions - (usedByCp[cp.id] || 0),
      purchased_at: cp.purchased_at, expires_at: cp.expires_at,
      review_kind: reviewOf(reviewItems, { manual_id: a.manual_customer_id, user_id: mc.linked_user_id })?.kind || null };
  });
  const summary = { provider_slug: provider.slug,
    existing_tickets: existingTickets || [], existing_definitions: existingDefs || [],
    planned_tickets: tickets, planned_definitions: definitions, before };
  if (dry_run) return Response.json({ dry_run: true, ...summary });

  // 1) チケット（同名があれば再利用して有効化）
  const ticketByKey = {};
  let sortOrder = Math.max(0, ...(existingTickets || []).map(t => t.sort_order || 0));
  for (const t of tickets) {
    const hit = (existingTickets || []).find(x => x.name === t.name.trim());
    if (hit) {
      const { data, error } = await supabase.from('provider_tickets')
        .update({ description: t.description || hit.description || null, active: true })
        .eq('id', hit.id).eq('provider_id', provider_id).select('id, name').single();
      if (error) return Response.json({ error: `provider_tickets: ${error.message}`, before }, { status: 500 });
      ticketByKey[t.key] = data;
    } else {
      const { data, error } = await supabase.from('provider_tickets')
        .insert({ provider_id, name: t.name.trim(), description: t.description || null,
          sort_order: ++sortOrder }).select('id, name').single();
      if (error) return Response.json({ error: `provider_tickets: ${error.message}`, before }, { status: 500 });
      ticketByKey[t.key] = data;
    }
  }
  // 2) 回数券定義（同名・同回数・同チケットがあれば再利用して有効化）
  const defByKey = {};
  for (const d of definitions) {
    const ticketId = ticketByKey[d.ticket_key].id;
    const hit = (existingDefs || []).find(x => x.name === d.name.trim()
      && x.total_sessions === d.total_sessions && x.ticket_id === ticketId);
    if (hit) {
      const { data, error } = await supabase.from('service_packages')
        .update({ price: d.price ?? null, active: true, package_type: 'fixed_count' })
        .eq('id', hit.id).eq('provider_id', provider_id)
        .select('id, name, total_sessions, price, ticket_id').single();
      if (error) return Response.json({ error: `service_packages: ${error.message}`, before }, { status: 500 });
      defByKey[d.key] = data;
    } else {
      const { data, error } = await supabase.from('service_packages').insert({
        provider_id, name: d.name.trim(), total_sessions: d.total_sessions,
        price: d.price ?? null, validity_days: null, expires_on: null,
        package_type: 'fixed_count', ticket_id: ticketId,
      }).select('id, name, total_sessions, price, ticket_id').single();
      if (error) return Response.json({ error: `service_packages: ${error.message}`, before }, { status: 500 });
      defByKey[d.key] = data;
    }
  }
  // 3) 既存顧客の参照先だけ付け替え、1人ごとに不変項目を照合
  const after = [];
  for (const b of before) {
    const def = defByKey[b.definition_key];
    const { data, error } = await supabase.from('customer_packages')
      .update({ package_id: def.id, ticket_id: def.ticket_id, package_name: def.name })
      .eq('id', b.customer_package_id).eq('provider_id', provider_id)
      .select('id, package_id, ticket_id, package_name, total_sessions, purchased_at, expires_at').single();
    if (error) return Response.json({ error: `customer_packages: ${error.message}`, before, after }, { status: 500 });
    const { count: used } = await supabase.from('package_usages')
      .select('id', { count: 'exact', head: true })
      .eq('customer_package_id', b.customer_package_id).is('undone_at', null);
    const mc = mcById[b.manual_customer_id];
    const reviewKind = reviewOf(await loadPackageReviews(supabase, provider_id),
      { manual_id: b.manual_customer_id, user_id: mc.linked_user_id })?.kind || null;
    const ok = data.total_sessions === b.total_sessions && used === b.used
      && data.purchased_at === b.purchased_at && data.expires_at === b.expires_at
      && reviewKind === b.review_kind && data.package_id === def.id && data.ticket_id === def.ticket_id;
    after.push({ ...b, service_package_id_after: data.package_id, ticket_id_after: data.ticket_id,
      package_name_after: data.package_name, verified: ok });
    if (!ok) return Response.json({ error: '付け替え後の照合が一致しません', before, after }, { status: 500 });
  }
  // 4) 参照されなくなった旧定義・旧チケットを無効化（メニュー等で使われているチケットは残す）
  const [{ data: allCps }, { data: svcs }, { data: classes }, { data: plans }] = await Promise.all([
    supabase.from('customer_packages').select('package_id, ticket_id').eq('provider_id', provider_id),
    supabase.from('provider_services').select('ticket_ids').eq('provider_id', provider_id),
    supabase.from('provider_classes').select('ticket_ids').eq('provider_id', provider_id),
    supabase.from('provider_membership_plans').select('ticket_grants').eq('provider_id', provider_id),
  ]);
  const usedDefIds = new Set((allCps || []).map(c => c.package_id).filter(Boolean));
  const newDefIds = new Set(Object.values(defByKey).map(d => d.id));
  const { data: defsNow } = await supabase.from('service_packages')
    .select('id, name, ticket_id, active').eq('provider_id', provider_id);
  const deactivatedDefs = [];
  for (const d of defsNow || []) {
    // 店が自分で作った定義は、今回使わなくても無効化しない。
    // 代行投入で自動生成された「コース…」名の定義だけを整理対象にする。
    if (newDefIds.has(d.id) || usedDefIds.has(d.id) || d.active === false
        || !d.name.startsWith('コース')) continue;
    const { error } = await supabase.from('service_packages')
      .update({ active: false }).eq('id', d.id).eq('provider_id', provider_id);
    if (!error) deactivatedDefs.push({ id: d.id, name: d.name });
  }
  const menuTicketIds = new Set([
    ...(svcs || []).flatMap(x => x.ticket_ids || []),
    ...(classes || []).flatMap(x => x.ticket_ids || []),
    ...(plans || []).flatMap(x => (x.ticket_grants || []).map(g => g.ticket_id)),
  ]);
  const liveTicketIds = new Set([
    ...(allCps || []).map(c => c.ticket_id).filter(Boolean),
    ...(defsNow || []).filter(d => newDefIds.has(d.id) || usedDefIds.has(d.id)).map(d => d.ticket_id).filter(Boolean),
    ...menuTicketIds,
  ]);
  const { data: ticketsNow } = await supabase.from('provider_tickets')
    .select('id, name, active').eq('provider_id', provider_id);
  const deactivatedTickets = [];
  for (const t of ticketsNow || []) {
    if (liveTicketIds.has(t.id) || t.active === false || !t.name.startsWith('コース')) continue;
    const { error } = await supabase.from('provider_tickets')
      .update({ active: false }).eq('id', t.id).eq('provider_id', provider_id);
    if (!error) deactivatedTickets.push({ id: t.id, name: t.name });
  }
  return Response.json({ ok: true, provider_slug: provider.slug,
    tickets: ticketByKey, definitions: defByKey, before, after,
    deactivated_definitions: deactivatedDefs, deactivated_tickets: deactivatedTickets });
}


export async function POST(request) {
  if (!checkAdmin(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (body.action === 'grant_package') return grantPackageToExisting(body);
  if (body.action === 'normalize_packages') return normalizePackages(body);
  if (body.action === 'append_entries') return appendEntriesToExisting(body);
  if (body.action === 'mark_unknown' || body.action === 'clear_review') return reviewAction(body);
  const { provider_id, dry_run, customer, fields, entries, package: pkg } = body;
  if (!provider_id || !customer?.name?.trim() || !Array.isArray(entries)) {
    return Response.json({ error: 'provider_id / customer.name / entries は必須です' }, { status: 400 });
  }
  const { data: provider } = await supabase.from('providers').select('id, slug, plan').eq('id', provider_id).maybeSingle();
  if (!provider) return Response.json({ error: '店舗が見つかりません' }, { status: 404 });

  const name = customer.name.trim();
  const { data: dup } = await supabase.from('provider_manual_customers')
    .select('id').eq('provider_id', provider_id).eq('display_name', name);
  if (dup?.length) {
    return Response.json({ error: '同名のFineme未登録顧客が既に存在します', duplicate_count: dup.length }, { status: 409 });
  }

  const fieldLabels = (fields || []).map(f => f.label).filter(Boolean);
  const { data: existingFields } = await supabase.from('provider_karte_fields')
    .select('id, label, field_type, sort_order').eq('provider_id', provider_id);
  const summary = {
    provider_slug: provider.slug,
    entries: entries.length,
    date_from: entries.length ? entries.map(e => e.date).sort()[0] : null,
    date_to: entries.length ? entries.map(e => e.date).sort().at(-1) : null,
    fields: fieldLabels.map(label => ({
      label,
      filled: entries.filter(e => e.measures?.[label] != null).length,
      exists: (existingFields || []).some(f => f.label === label),
    })),
    package: pkg ? { name: pkg.name, total_sessions: pkg.total_sessions, used: (pkg.used_dates || []).length,
      remaining: pkg.total_sessions - (pkg.used_dates || []).length } : null,
  };
  if (dry_run) return Response.json({ dry_run: true, ...summary });

  const created = { field_ids: [] };
  try {
    // カルテ項目（測定）: 同名があれば再利用、無ければ number 型で作成
    const fieldIdByLabel = {};
    let sortOrder = Math.max(0, ...(existingFields || []).map(f => f.sort_order || 0));
    for (const label of fieldLabels) {
      const hit = (existingFields || []).find(f => f.label === label);
      if (hit) { fieldIdByLabel[label] = hit.id; continue; }
      const { data, error } = await supabase.from('provider_karte_fields')
        .insert({ provider_id, label, field_type: 'number', sort_order: ++sortOrder }).select('id').single();
      if (error) throw new Error(`karte_fields: ${error.message}`);
      fieldIdByLabel[label] = data.id;
      created.field_ids.push(data.id);
    }

    const { data: mc, error: mcErr } = await supabase.from('provider_manual_customers')
      .insert({ provider_id, display_name: name, memo: customer.memo || null }).select('id').single();
    if (mcErr) throw new Error(`manual_customers: ${mcErr.message}`);
    created.manual_customer_id = mc.id;

    if (customer.birthday) {
      const { error } = await supabase.from('provider_customer_profiles')
        .insert({ provider_id, manual_customer_id: mc.id, birthday: customer.birthday, updated_by: '運営代行取り込み' });
      if (error) throw new Error(`customer_profiles: ${error.message}`);
    }

    const rows = entries.map(e => ({
      provider_id,
      manual_customer_id: mc.id,
      note: e.note || null,
      menu_name: e.menu_name || null,
      custom_values: Object.fromEntries(fieldLabels
        .filter(l => e.measures?.[l] != null)
        .map(l => [fieldIdByLabel[l], e.measures[l]])),
      created_at: jstNoon(e.date),
    }));
    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await supabase.from('provider_karte_entries').insert(rows.slice(i, i + 100));
      if (error) throw new Error(`karte_entries: ${error.message}`);
    }

    const packageResult = pkg ? await grantPackage(provider_id, mc.id, pkg, created) : null;

    return Response.json({ ok: true, ...summary, manual_customer_id: mc.id,
      created_field_ids: created.field_ids, field_ids: fieldIdByLabel,
      ticket_id: created.ticket_id || null, package_result: packageResult });
  } catch (e) {
    const rollbackErrors = await rollback(created);
    return Response.json({ error: e.message, rolled_back: rollbackErrors.length === 0, rollback_errors: rollbackErrors }, { status: 500 });
  }
}

export async function GET(request) {
  if (!checkAdmin(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const { searchParams } = new URL(request.url);
  const provider_id = searchParams.get('provider_id');
  const manual_customer_id = searchParams.get('manual_customer_id');
  if (!provider_id || !manual_customer_id) return Response.json({ error: 'provider_id / manual_customer_id は必須です' }, { status: 400 });
  const { data: mc } = await supabase.from('provider_manual_customers')
    .select('id, linked_user_id, created_at').eq('id', manual_customer_id).eq('provider_id', provider_id).maybeSingle();
  if (!mc) return Response.json({ error: '顧客が見つかりません' }, { status: 404 });
  const [{ data: entries }, { data: fields }] = await Promise.all([
    supabase.from('provider_karte_entries').select('id, custom_values, menu_name, note, created_at')
      .eq('provider_id', provider_id).eq('manual_customer_id', manual_customer_id).order('created_at'),
    supabase.from('provider_karte_fields').select('id, label').eq('provider_id', provider_id),
  ]);
  const labelById = Object.fromEntries((fields || []).map(f => [f.id, f.label]));
  const filled = {};
  for (const e of entries || []) {
    for (const k of Object.keys(e.custom_values || {})) {
      if (k === '__karte_photo_paths') continue;
      const label = labelById[k] || k;
      filled[label] = (filled[label] || 0) + 1;
    }
  }
  let packages = [];
  if (mc.linked_user_id) {
    const { data: cps } = await supabase.from('customer_packages')
      .select('id, package_id, ticket_id, package_name, total_sessions, purchased_at, expires_at')
      .eq('provider_id', provider_id).eq('user_id', mc.linked_user_id);
    for (const cp of cps || []) {
      const { data: usages } = await supabase.from('package_usages')
        .select('id').eq('customer_package_id', cp.id).is('undone_at', null);
      packages.push({ ...cp, used: usages?.length || 0, remaining: cp.total_sessions - (usages?.length || 0) });
    }
  }
  const reviewItems = await loadPackageReviews(supabase, provider_id);
  return Response.json({
    manual_customer_id, linked: !!mc.linked_user_id,
    review: reviewOf(reviewItems, { manual_id: manual_customer_id, user_id: mc.linked_user_id }),
    entries: entries?.length || 0,
    date_from: entries?.length ? entries[0].created_at : null,
    date_to: entries?.length ? entries.at(-1).created_at : null,
    measure_filled: filled,
    menu_filled: (entries || []).filter(e => e.menu_name).length,
    note_filled: (entries || []).filter(e => e.note).length,
    packages,
  });
}

export async function DELETE(request) {
  if (!checkAdmin(request)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const { provider_id, manual_customer_id } = body;
  if (!provider_id || !manual_customer_id) return Response.json({ error: 'provider_id / manual_customer_id は必須です' }, { status: 400 });
  const { data: mc } = await supabase.from('provider_manual_customers')
    .select('id, linked_user_id').eq('id', manual_customer_id).eq('provider_id', provider_id).maybeSingle();
  if (!mc) return Response.json({ error: '顧客が見つかりません' }, { status: 404 });
  let customer_package_id = body.customer_package_id || null;
  if (!customer_package_id && mc.linked_user_id) {
    const { data: cps } = await supabase.from('customer_packages')
      .select('id').eq('provider_id', provider_id).eq('user_id', mc.linked_user_id).eq('source', 'import');
    if (cps?.length === 1) customer_package_id = cps[0].id;
  }
  const errors = body.package_only
    ? await rollback({ customer_package_id,
        service_package_id: body.service_package_id || null,
        ticket_id: body.ticket_id || null, field_ids: [] })
    : await rollback({
        manual_customer_id, user_id: mc.linked_user_id, customer_package_id,
        field_ids: body.field_ids || [], service_package_id: body.service_package_id || null,
        ticket_id: body.ticket_id || null,
      });
  return Response.json({ ok: errors.length === 0, rollback_errors: errors });
}
