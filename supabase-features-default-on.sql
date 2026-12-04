-- ✅ 本番適用済 2026-12-04
-- 新しいお店の機能の初期値（2026-12-04 実店舗の声：オフだと存在に気づけない）。
-- 以前は7つの機能だけ明示的にオフ等を入れていた。空にして、lib/feature-flags.js の defaultOn（原則オン）に任せる。既存のお店の行は変えない。
alter table providers alter column enabled_features set default '{}'::jsonb;
