-- 指名料の開始日指定（2026-12-25 渡邉要望）
-- booking_fee_start_date: この日以降の「来店日」の予約だけ指名料が付く。null＝常時有効（従来どおり）
-- 適用: Supabase SQL Editor で実行（カラム追加のみ・既存データ無変更）
alter table provider_staff add column if not exists booking_fee_start_date date;
