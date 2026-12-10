-- ⚠️ 未適用（Supabase SQLエディタで実行が必要）
-- 臨時開業日（定休日の曜日を、その日だけ営業日にする例外。provider_closed_dates の裏返し）。
-- business_hours は曜日ごとの固定パターンのみで、「定休日の特定の1日だけ開ける」を
-- 表現できなかった。日付と、その日の営業時間（open/close）を指定して個別に登録する。
-- このSQLを実行するまでは provider_open_dates テーブルは存在しない。コード側は
-- テーブルが無くても既存の予約・空き枠計算が壊れないよう fail-soft に実装してある
-- （lib/availability-engine.js の loadContext、app/api/reservations/route.js の定休日チェック）。
CREATE TABLE IF NOT EXISTS public.provider_open_dates (
  provider_id UUID NOT NULL REFERENCES public.providers(id) ON DELETE CASCADE,
  date        DATE NOT NULL,
  open        TEXT,
  close       TEXT,
  reason      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (provider_id, date)
);
ALTER TABLE public.provider_open_dates ENABLE ROW LEVEL SECURITY;
-- service_role（APIルート）からのみ操作するためポリシーは不要
