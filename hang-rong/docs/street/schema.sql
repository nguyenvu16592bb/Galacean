-- Ông Chủ Chợ Lớn — Đánh nhau đường phố cấp 1–200: schema PostgreSQL.
-- LƯU Ý: server hiện tại chạy Go + snapshot JSON riêng STREET_DATA_FILE
-- (mặc định ./hangrong-street.json) trên cùng server Go chung, KHÔNG
-- chạy PostgreSQL. File này là thiết kế để chuyển DB sau này phía sau
-- CÙNG một server Go, không phải tuyên bố đang dùng Postgres.
CREATE TABLE IF NOT EXISTS street_profiles (
  account_key TEXT PRIMARY KEY, name TEXT NOT NULL,
  points INT NOT NULL DEFAULT 0, wins INT NOT NULL DEFAULT 0,
  losses INT NOT NULL DEFAULT 0, pvp_wins INT NOT NULL DEFAULT 0,
  pvp_losses INT NOT NULL DEFAULT 0, kos INT NOT NULL DEFAULT 0,
  best_combo INT NOT NULL DEFAULT 0, best_rank TEXT NOT NULL DEFAULT '',
  wanted INT NOT NULL DEFAULT 0, injured_until BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS street_boss_kills (
  account_key TEXT NOT NULL, boss_level INT NOT NULL,
  kills INT NOT NULL DEFAULT 0, PRIMARY KEY (account_key, boss_level));
CREATE TABLE IF NOT EXISTS street_affinity (
  account_key TEXT NOT NULL, zone_id TEXT NOT NULL,
  affinity INT NOT NULL DEFAULT 0, PRIMARY KEY (account_key, zone_id));
CREATE TABLE IF NOT EXISTS street_gear (
  account_key TEXT NOT NULL, track_id TEXT NOT NULL,
  tier INT NOT NULL DEFAULT 0 CHECK (tier BETWEEN 0 AND 10),
  PRIMARY KEY (account_key, track_id));
CREATE TABLE IF NOT EXISTS street_titles (
  account_key TEXT NOT NULL, title_id TEXT NOT NULL,
  earned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_key, title_id));
CREATE TABLE IF NOT EXISTS street_quest_claims (
  account_key TEXT NOT NULL, claim_key TEXT NOT NULL,
  claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_key, claim_key));
CREATE TABLE IF NOT EXISTS street_history (
  id TEXT PRIMARY KEY, account_key TEXT NOT NULL,
  kind TEXT NOT NULL, zone_id TEXT NOT NULL, opponent TEXT NOT NULL,
  opp_level INT NOT NULL DEFAULT 0, result TEXT NOT NULL,
  cash BIGINT NOT NULL DEFAULT 0, xp INT NOT NULL DEFAULT 0,
  combo INT NOT NULL DEFAULT 0, rank TEXT NOT NULL DEFAULT '',
  at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS street_history_account_at
  ON street_history (account_key, at DESC);
CREATE INDEX IF NOT EXISTS street_profiles_points
  ON street_profiles (points DESC);
