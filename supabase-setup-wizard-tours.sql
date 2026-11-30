-- ✅ 本番適用済 2026-11-30
-- 管理画面の初回利用改善（2026-11-30 初回利用評価）
-- ① 初期設定ウィザード：いまどの手順にいるかだけを持つ（終わったかどうかは lib/setup-guide.js がお店の実データから判定。状態の正は1つ）
alter table provider_onboarding add column if not exists setup_wizard_step text;
alter table provider_onboarding add column if not exists setup_wizard_started_at timestamptz;
alter table provider_onboarding add column if not exists setup_wizard_finished_at timestamptz;
-- ③ お店への提案：却下・あとで の履歴 { "<提案キー>": { "dismissed_at": "...", "snooze_until": "..." } }
alter table provider_onboarding add column if not exists suggestion_state jsonb not null default '{}'::jsonb;

-- ② 画面の案内（コーチマーク）：ログインした人ごとに、見た画面を記録する（スタッフのログインも本人ごと）
create table if not exists provider_tour_views (
  user_id uuid not null,
  provider_id uuid not null references providers(id) on delete cascade,
  tour_key text not null,
  seen_at timestamptz not null default now(),
  primary key (user_id, provider_id, tour_key)
);
-- 読み書きはサーバーのAPI（/api/provider/tours・ログインの印で本人を決める）からだけ。お店やお客様のブラウザから直接は触れない
alter table provider_tour_views enable row level security;
revoke all on provider_tour_views from anon, authenticated;
