-- ✅ 本番適用済 2026-12-04
-- お客様の紐付け・統合（2026-12-04 実店舗の声：紐付けた時に回数券・カルテ・予約がどうなるか分からない）。
-- 以前は provider_manual_customers.linked_user_id を立てるだけで、基本情報・メモ・タグ・予約・POSの会計が会員側から見えなくなっていた。
-- どれも1回の呼び出し＝1つのトランザクション。途中で失敗したら全部元に戻る。行は消さない（会員番号が重なる時の手動側の番号だけは、会員の番号を残す）。
-- サービスロールだけが呼べる（anon / authenticated には実行権を付けない）。店舗の確認は呼び出し元のAPIが行い、ここでも provider_id で絞る。

-- アカウントの状態（お店が作っただけで本人が使えないアカウントか）。メールアドレスは返さない
create or replace function store_account_states(p_users uuid[])
returns table (user_id uuid, placeholder boolean)
language sql stable security definer set search_path = public as $$
  select u.id, (u.email like '%@noemail.fineme.invalid' and u.last_sign_in_at is null) from auth.users u where u.id = any(p_users)
$$;

-- 基本情報・メモ・タグを会員側へ移す共通部分（会員側の空欄だけ埋める。食い違う値はメモに残す）
create or replace function store_merge_profile(p_provider uuid, p_src provider_customer_profiles, p_to uuid)
returns text language plpgsql security definer set search_path = public as $$
declare d provider_customer_profiles; diff text := '';
begin
  if p_src.id is null then return ''; end if;
  select * into d from provider_customer_profiles where provider_id = p_provider and user_id = p_to for update;
  if d.id is null then
    insert into provider_customer_profiles (provider_id, user_id, last_name, first_name, last_name_kana, first_name_kana, email, phone, gender, birthday,
      postal_code, prefecture, city, address1, address2, emergency_name, emergency_relation, emergency_phone, mail_opt_in, updated_by)
    values (p_provider, p_to, p_src.last_name, p_src.first_name, p_src.last_name_kana, p_src.first_name_kana, p_src.email, p_src.phone, p_src.gender, p_src.birthday,
      p_src.postal_code, p_src.prefecture, p_src.city, p_src.address1, p_src.address2, p_src.emergency_name, p_src.emergency_relation, p_src.emergency_phone, p_src.mail_opt_in, '会員との紐付け');
    return '';
  end if;
  if nullif(p_src.phone,'') is not null and nullif(d.phone,'') is not null and regexp_replace(p_src.phone,'\D','','g') <> regexp_replace(d.phone,'\D','','g') then diff := diff || '／電話 ' || p_src.phone; end if;
  if nullif(p_src.email,'') is not null and nullif(d.email,'') is not null and lower(p_src.email) <> lower(d.email) then diff := diff || '／メール ' || p_src.email; end if;
  if p_src.birthday is not null and d.birthday is not null and p_src.birthday <> d.birthday then diff := diff || '／生年月日 ' || p_src.birthday; end if;
  if nullif(concat(p_src.last_name, p_src.first_name),'') is not null and nullif(concat(d.last_name, d.first_name),'') is not null
     and concat(p_src.last_name, p_src.first_name) <> concat(d.last_name, d.first_name) then diff := diff || '／お名前 ' || concat_ws(' ', p_src.last_name, p_src.first_name); end if;
  -- 住所・緊急連絡先はひとまとまりで扱う（別々の人・場所の値が混ざらないように）
  if nullif(concat(p_src.postal_code, p_src.prefecture, p_src.city, p_src.address1, p_src.address2),'') is not null
     and nullif(concat(d.postal_code, d.prefecture, d.city, d.address1, d.address2),'') is not null
     and concat(p_src.postal_code, p_src.prefecture, p_src.city, p_src.address1, p_src.address2) <> concat(d.postal_code, d.prefecture, d.city, d.address1, d.address2)
     then diff := diff || '／住所 ' || concat_ws(' ', p_src.postal_code, p_src.prefecture, p_src.city, p_src.address1, p_src.address2); end if;
  if nullif(concat(p_src.emergency_name, p_src.emergency_phone),'') is not null
     and nullif(concat(d.emergency_name, d.emergency_phone),'') is not null
     and concat(p_src.emergency_name, p_src.emergency_phone) <> concat(d.emergency_name, d.emergency_phone)
     then diff := diff || '／緊急連絡先 ' || concat_ws(' ', p_src.emergency_name, p_src.emergency_relation, p_src.emergency_phone); end if;
  update provider_customer_profiles t set
    last_name = case when nullif(concat(d.last_name,d.first_name),'') is null then p_src.last_name else d.last_name end,
    first_name = case when nullif(concat(d.last_name,d.first_name),'') is null then p_src.first_name else d.first_name end,
    last_name_kana = case when nullif(concat(d.last_name_kana,d.first_name_kana),'') is null then p_src.last_name_kana else d.last_name_kana end,
    first_name_kana = case when nullif(concat(d.last_name_kana,d.first_name_kana),'') is null then p_src.first_name_kana else d.first_name_kana end,
    email = coalesce(nullif(d.email,''), p_src.email), phone = coalesce(nullif(d.phone,''), p_src.phone),
    gender = coalesce(d.gender, p_src.gender), birthday = coalesce(d.birthday, p_src.birthday),
    postal_code = case when a.keep then d.postal_code else p_src.postal_code end, prefecture = case when a.keep then d.prefecture else p_src.prefecture end,
    city = case when a.keep then d.city else p_src.city end, address1 = case when a.keep then d.address1 else p_src.address1 end, address2 = case when a.keep then d.address2 else p_src.address2 end,
    emergency_name = case when a.keep_e then d.emergency_name else p_src.emergency_name end, emergency_relation = case when a.keep_e then d.emergency_relation else p_src.emergency_relation end,
    emergency_phone = case when a.keep_e then d.emergency_phone else p_src.emergency_phone end,
    updated_at = now(), updated_by = '会員との紐付け'
  from (select nullif(concat(d.postal_code,d.prefecture,d.city,d.address1,d.address2),'') is not null keep,
               nullif(concat(d.emergency_name,d.emergency_phone),'') is not null keep_e) a
  where t.id = d.id;
  return diff;
end $$;

create or replace function store_append_note(p_provider uuid, p_user uuid, p_text text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if nullif(trim(coalesce(p_text,'')),'') is null then return; end if;
  insert into provider_customer_notes (provider_id, user_id, note) values (p_provider, p_user, p_text)
  on conflict (provider_id, user_id) do update set
    note = case when nullif(provider_customer_notes.note,'') is null then excluded.note else provider_customer_notes.note || E'\n' || excluded.note end, updated_at = now();
end $$;

create or replace function store_merge_labels(p_provider uuid, p_type uuid, p_tags uuid[], p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_type is null and coalesce(array_length(p_tags,1),0) = 0 then return; end if;
  update provider_customer_labels set
    member_type_id = coalesce(member_type_id, p_type),
    tag_ids = (select coalesce(array_agg(distinct x), '{}') from unnest(tag_ids || coalesce(p_tags,'{}')) x), updated_at = now()
  where provider_id = p_provider and user_id = p_user;
  if not found then
    insert into provider_customer_labels (provider_id, user_id, member_type_id, tag_ids) values (p_provider, p_user, p_type, coalesce(p_tags,'{}'));
  end if;
end $$;

-- お店で登録したお客様（Fineme未登録）→ 会員。p_reservations は画面でお店が選んだ手入力の予約
create or replace function store_link_manual(p_provider uuid, p_manual uuid, p_user uuid, p_reservations uuid[], p_via text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare mc provider_manual_customers; src provider_customer_profiles; lb provider_customer_labels; diff text; nm int := 0; np int := 0; has_no boolean;
begin
  select * into mc from provider_manual_customers where id = p_manual and provider_id = p_provider for update;
  if mc.id is null then raise exception 'NOT_FOUND'; end if;
  if mc.linked_user_id is not null and mc.linked_user_id <> p_user then raise exception 'ALREADY_LINKED'; end if;
  if mc.linked_user_id = p_user then return jsonb_build_object('already', true); end if;
  select * into src from provider_customer_profiles where provider_id = p_provider and manual_customer_id = p_manual;
  diff := store_merge_profile(p_provider, src, p_user);
  perform store_append_note(p_provider, p_user, mc.memo);
  if diff <> '' then perform store_append_note(p_provider, p_user, '【紐付け前の情報】' || substr(diff, 2)); end if;
  select * into lb from provider_customer_labels where provider_id = p_provider and manual_id = p_manual;
  if lb.id is not null then perform store_merge_labels(p_provider, lb.member_type_id, lb.tag_ids, p_user); end if;
  select exists(select 1 from provider_customer_numbers where provider_id = p_provider and user_id = p_user) into has_no;
  if has_no then delete from provider_customer_numbers where provider_id = p_provider and manual_customer_id = p_manual;
  else update provider_customer_numbers set user_id = p_user, manual_customer_id = null where provider_id = p_provider and manual_customer_id = p_manual; end if;
  update reservations set user_id = p_user where provider_id = p_provider::text and user_id is null and id = any(coalesce(p_reservations,'{}'));
  get diagnostics nm = row_count;
  update provider_pos_transactions set customer_user_id = p_user where provider_id = p_provider and customer_manual_id = p_manual and customer_user_id is null;
  get diagnostics np = row_count;
  update encompass_menus set customer_ref = 'u:' || p_user where provider_id = p_provider and customer_ref = 'm:' || p_manual;
  update encompass_logs set customer_ref = 'u:' || p_user where provider_id = p_provider and customer_ref = 'm:' || p_manual;
  delete from provider_customer_removals where provider_id = p_provider and user_id = p_user;
  update provider_manual_customers set linked_user_id = p_user, linked_at = now(), linked_via = coalesce(p_via, linked_via) where id = p_manual;
  return jsonb_build_object('reservations', nm, 'pos', np);
end $$;

-- お店が作っただけのアカウント（本人が使えない）→ 本人のアカウント。このお店の記録だけを付け替える
create or replace function store_merge_member(p_provider uuid, p_from uuid, p_to uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare src provider_customer_profiles; lb provider_customer_labels; diff text; n text; has_no boolean; staff uuid; pk int; rs int; ka int;
begin
  if p_from = p_to then raise exception 'SAME'; end if;
  perform pg_advisory_xact_lock(hashtext(p_provider::text || p_from::text));
  if not exists (select 1 from auth.users where id = p_from and email like '%@noemail.fineme.invalid' and last_sign_in_at is null) then raise exception 'NOT_PLACEHOLDER'; end if;
  if not exists (select 1 from auth.users where id = p_to and email not like '%.invalid') then raise exception 'BAD_TARGET'; end if;
  -- カードで自動のお支払いが動いているものは、決済側の記録と食い違わせないため、ここでは移さない
  if exists (select 1 from provider_memberships where provider_id = p_provider and user_id = p_from and status in ('active','pending_approval') )
     or exists (select 1 from provider_customer_cards where provider_id = p_provider and user_id = p_from)
     or exists (select 1 from provider_locker_contracts where provider_id = p_provider and user_id = p_from and status = 'active')
     or exists (select 1 from customer_packages where provider_id = p_provider and user_id = p_from and subscription_status = 'active')
     then raise exception 'HAS_BILLING'; end if;
  select * into src from provider_customer_profiles where provider_id = p_provider and user_id = p_from;
  diff := store_merge_profile(p_provider, src, p_to);
  select note, assigned_staff_id into n, staff from provider_customer_notes where provider_id = p_provider and user_id = p_from;
  perform store_append_note(p_provider, p_to, n);
  if diff <> '' then perform store_append_note(p_provider, p_to, '【統合前の情報】' || substr(diff, 2)); end if;
  if staff is not null then
    insert into provider_customer_notes (provider_id, user_id, assigned_staff_id) values (p_provider, p_to, staff)
    on conflict (provider_id, user_id) do update set assigned_staff_id = coalesce(provider_customer_notes.assigned_staff_id, excluded.assigned_staff_id);
  end if;
  select * into lb from provider_customer_labels where provider_id = p_provider and user_id = p_from;
  if lb.id is not null then perform store_merge_labels(p_provider, lb.member_type_id, lb.tag_ids, p_to); end if;
  select exists(select 1 from provider_customer_numbers where provider_id = p_provider and user_id = p_to) into has_no;
  if has_no then delete from provider_customer_numbers where provider_id = p_provider and user_id = p_from;
  else update provider_customer_numbers set user_id = p_to where provider_id = p_provider and user_id = p_from; end if;
  update customer_packages set user_id = p_to where provider_id = p_provider and user_id = p_from; get diagnostics pk = row_count;
  update reservations set user_id = p_to where provider_id = p_provider::text and user_id = p_from; get diagnostics rs = row_count;
  update provider_karte_entries set user_id = p_to where provider_id = p_provider and user_id = p_from; get diagnostics ka = row_count;
  update provider_posture_entries set user_id = p_to where provider_id = p_provider and user_id = p_from;
  update provider_health_advice_entries set user_id = p_to where provider_id = p_provider and user_id = p_from;
  update customer_contract_documents set user_id = p_to where provider_id = p_provider and user_id = p_from;
  update provider_invoices set user_id = p_to where provider_id = p_provider and user_id = p_from;
  update provider_checkins set user_id = p_to where provider_id = p_provider and user_id = p_from;
  update provider_class_enrollments set user_id = p_to where provider_id = p_provider and user_id = p_from;
  update provider_locker_contracts set user_id = p_to where provider_id = p_provider and user_id = p_from;
  update provider_memberships set user_id = p_to where provider_id = p_provider and user_id = p_from;
  update provider_pos_transactions set customer_user_id = p_to where provider_id = p_provider and customer_user_id = p_from;
  update provider_survey_responses s set user_id = p_to where provider_id = p_provider and user_id = p_from
    and not exists (select 1 from provider_survey_responses x where x.survey_id = s.survey_id and x.user_id = p_to);
  insert into provider_broadcast_optouts (provider_id, user_id) select p_provider, p_to from provider_broadcast_optouts where provider_id = p_provider and user_id = p_from on conflict do nothing;
  update encompass_menus set customer_ref = 'u:' || p_to where provider_id = p_provider and customer_ref = 'u:' || p_from;
  update encompass_logs set customer_ref = 'u:' || p_to where provider_id = p_provider and customer_ref = 'u:' || p_from;
  delete from provider_customer_removals where provider_id = p_provider and user_id = p_to;
  update provider_manual_customers set linked_user_id = p_to where provider_id = p_provider and linked_user_id = p_from;
  -- 元の基本情報の行は、一覧に二重に出ないようメンバー一覧から外す（行は残す。「削除したメンバー」から元に戻せる）
  insert into provider_customer_removals (provider_id, user_id, removed_by) values (p_provider, p_from, '会員の統合') on conflict do nothing;
  return jsonb_build_object('packages', pk, 'reservations', rs, 'karte', ka);
end $$;

revoke all on function store_account_states(uuid[]) from public, anon, authenticated;
revoke all on function store_merge_profile(uuid, provider_customer_profiles, uuid) from public, anon, authenticated;
revoke all on function store_append_note(uuid, uuid, text) from public, anon, authenticated;
revoke all on function store_merge_labels(uuid, uuid, uuid[], uuid) from public, anon, authenticated;
revoke all on function store_link_manual(uuid, uuid, uuid, uuid[], text) from public, anon, authenticated;
revoke all on function store_merge_member(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function store_account_states(uuid[]), store_link_manual(uuid, uuid, uuid, uuid[], text), store_merge_member(uuid, uuid, uuid) to service_role;
