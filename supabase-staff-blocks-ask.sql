-- ✅ 本番適用済 2026-12-03
-- 予約カレンダーの「要問い合わせ」（2026-12-03 渡邉要望）。休憩・外出（kind='block'）と同じ表に、
-- 即時予約は受けないが、お客様が問い合わせ（予約リクエスト）を送れる時間（kind='ask'）を足す。
-- reason：ask の時はお客様の予約画面に出す一言。service_ids：問い合わせできるメニュー（空＝すべて）。
-- 表は今まで通り service_role 専用（RLS有効・anon/authenticated の権限なし）
alter table provider_staff_blocks add column if not exists kind text not null default 'block';
alter table provider_staff_blocks add column if not exists service_ids uuid[] not null default '{}';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'provider_staff_blocks_kind_check') then
    alter table provider_staff_blocks add constraint provider_staff_blocks_kind_check check (kind in ('block', 'ask'));
  end if;
end $$;
