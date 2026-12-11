-- 2026-12-12 店舗指摘への対応（要・本番適用）
-- 1) 回数券を「月額プラン契約者限定」にできるようにする
--    members_only=true の回数券は、月額プラン契約中のお客様にだけ表示・販売される
--    （コードはカラム未適用でも壊れない作り。適用後に店舗がチェックを付けられる）
ALTER TABLE service_packages ADD COLUMN IF NOT EXISTS members_only BOOLEAN NOT NULL DEFAULT false;

-- 2) 月会費の請求日・締め日に29日・30日も選べるようにする
--    （従来は1〜28日と31日＝末日のみ。29〜31日は短い月では月末に寄せる。lib/membership-cycle.js）
ALTER TABLE provider_membership_settings DROP CONSTRAINT IF EXISTS provider_membership_settings_billing_day_check;
ALTER TABLE provider_membership_settings ADD CONSTRAINT provider_membership_settings_billing_day_check CHECK (billing_day BETWEEN 1 AND 31);
ALTER TABLE provider_membership_settings DROP CONSTRAINT IF EXISTS provider_membership_settings_cancel_cutoff_day_check;
ALTER TABLE provider_membership_settings ADD CONSTRAINT provider_membership_settings_cancel_cutoff_day_check CHECK (cancel_cutoff_day BETWEEN 1 AND 31);
