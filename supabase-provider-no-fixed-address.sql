-- ✅ 本番適用済 2026-11-30
-- 固定の住所がないお店（2026-11-30 初回利用評価：レンタルルーム・出張・オンラインのお店が、初期設定の「住所」を終えられなかった）
-- true のお店は、プロフィールの住所・都道府県を必須にせず、初期設定の「お店の住所を入れる」を完了扱いにする（lib/setup-guide.js）
alter table providers add column if not exists no_fixed_address boolean not null default false;
