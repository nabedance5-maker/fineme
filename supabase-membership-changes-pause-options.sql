-- ⚠️ 未適用（Supabase SQLエディタで実行が必要）
-- 締め日統一の残課題（2026-12-10）：休会費・続けるオプションを店舗が初期設定から変えた休会も、
-- 他の変更と同じく「適用待ち（scheduled）」として予定に残せるようにする。
-- これまでは予定として保存する欄が無く、変えた操作だけその場で反映していた
-- （黙って別の金額で予定される事故を避けるため）。承認した時点の休会費・続けるオプションを
-- 変更の記録に残し、期日が来たら cron（membership-scheduled-changes）がその内容で適用する。
-- 休会費の表し方は provider_memberships.pause_fee と同じ（整数・円）。
-- 続けるオプションは provider_membership_option_items の id の配列（jsonb）。
--
-- このSQLを実行するまでは新しいカラムへの書き込みがエラーになり、休会の承認・操作は
-- 「適用待ちの保存に失敗しました」で止まります（黙って即時反映にはなりません）。
-- すでに適用待ちになっている休会・プラン変更は、カラムが null のまま＝従来どおり
-- お店の設定で適用されるので、影響はありません。

alter table provider_membership_changes add column if not exists pause_fee integer
  check (pause_fee is null or (pause_fee >= 0 and pause_fee <= 1000000)); -- 予定した休会の休会費（月額・円）。null＝未指定（お店の設定で適用）
alter table provider_membership_changes add column if not exists keep_option_item_ids jsonb; -- 予定した休会で、休会中も続けるオプション（provider_membership_option_items の id の配列）。null＝未指定（お店の設定で適用）
