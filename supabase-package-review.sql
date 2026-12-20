-- 回数券の推測入力・要確認バッジ（2026-12-20 渡邉要望）の将来移行先。
-- 現在はDDL本番適用手段が無いため lib/package-review.js が
-- provider_customer_segments の予約名行（__package_review__）のjsonbに保持している。
-- このテーブルを適用したら、lib/package-review.js の読み書きだけを差し替える。
-- ⚠️ 未適用（2026-12-20時点）。
create table if not exists provider_package_reviews (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references providers(id) on delete cascade,
  manual_id uuid references provider_manual_customers(id) on delete cascade,
  user_id uuid,
  customer_package_id uuid references customer_packages(id) on delete set null,
  kind text not null check (kind in ('estimated', 'unknown')),
  note text,
  source_url text,
  confirmed_at timestamptz,
  confirmed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (manual_id is not null or user_id is not null)
);
create index if not exists idx_provider_package_reviews_p on provider_package_reviews(provider_id, kind);
alter table provider_package_reviews enable row level security;
-- service_role専用（店舗・運営向けAPIだけが返し、お客様本人には見せない）
