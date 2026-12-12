-- Ông Chủ Chợ Lớn — PvP Combat System Pro: schema PostgreSQL (15 bảng).
-- LƯU Ý: server hiện tại chạy Go + snapshot JSON (hangrong-pvp.json riêng
-- cho PvP), KHÔNG chạy PostgreSQL. File này là thiết kế để chuyển DB sau
-- này phía sau CÙNG một server Go (cùng port 8084), không phải tuyên bố
-- đang dùng Postgres.
CREATE TABLE IF NOT EXISTS pvp_players (
  account_key TEXT PRIMARY KEY, name TEXT NOT NULL, level INT NOT NULL DEFAULT 1,
  mmr INT NOT NULL DEFAULT 1000, rank_tier TEXT NOT NULL DEFAULT 'Bronze',
  wins INT NOT NULL DEFAULT 0, losses INT NOT NULL DEFAULT 0, draws INT NOT NULL DEFAULT 0,
  kos INT NOT NULL DEFAULT 0, deaths INT NOT NULL DEFAULT 0,
  damage_dealt BIGINT NOT NULL DEFAULT 0, damage_taken BIGINT NOT NULL DEFAULT 0,
  best_combo INT NOT NULL DEFAULT 0, season_id INT NOT NULL DEFAULT 1,
  pvp_enabled BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS pvp_seasons (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL, active BOOLEAN NOT NULL DEFAULT FALSE);
CREATE TABLE IF NOT EXISTS pvp_rooms (
  code TEXT PRIMARY KEY, mode TEXT NOT NULL, map_id TEXT NOT NULL DEFAULT 'vo-lam',
  private BOOLEAN NOT NULL DEFAULT FALSE, password_hash TEXT NOT NULL DEFAULT '',
  max_players INT NOT NULL DEFAULT 2, phase TEXT NOT NULL DEFAULT 'waiting',
  host_account TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS pvp_matches (
  id TEXT PRIMARY KEY, room_code TEXT REFERENCES pvp_rooms(code), mode TEXT NOT NULL,
  map_id TEXT NOT NULL, ranked BOOLEAN NOT NULL DEFAULT FALSE, season_id INT NOT NULL DEFAULT 1,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(), finished_at TIMESTAMPTZ,
  winner_account TEXT, winner_team INT, reason TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS pvp_match_players (
  match_id TEXT REFERENCES pvp_matches(id), account_key TEXT NOT NULL, team INT NOT NULL DEFAULT -1,
  kos INT NOT NULL DEFAULT 0, deaths INT NOT NULL DEFAULT 0, assists INT NOT NULL DEFAULT 0,
  damage_dealt BIGINT NOT NULL DEFAULT 0, score INT NOT NULL DEFAULT 0, mvp BOOLEAN NOT NULL DEFAULT FALSE,
  mmr_before INT NOT NULL DEFAULT 1000, mmr_after INT NOT NULL DEFAULT 1000,
  PRIMARY KEY (match_id, account_key));
CREATE TABLE IF NOT EXISTS pvp_challenges (
  id TEXT PRIMARY KEY, from_account TEXT NOT NULL, to_account TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'duel', status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL,
  responded_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS pvp_blocks (
  account_key TEXT NOT NULL, blocked_account TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (account_key, blocked_account));
CREATE TABLE IF NOT EXISTS pvp_skills (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, skill_group TEXT NOT NULL,
  damage_mul DOUBLE PRECISION NOT NULL, range_m DOUBLE PRECISION NOT NULL,
  angle_deg DOUBLE PRECISION NOT NULL, cooldown_ms INT NOT NULL, energy_cost INT NOT NULL,
  stamina_cost INT NOT NULL, effect TEXT NOT NULL DEFAULT '', effect_ms INT NOT NULL DEFAULT 0,
  knockback DOUBLE PRECISION NOT NULL DEFAULT 0, enabled BOOLEAN NOT NULL DEFAULT TRUE,
  version INT NOT NULL DEFAULT 1, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS pvp_rewards (
  idempotency_key TEXT PRIMARY KEY, account_key TEXT NOT NULL, match_id TEXT,
  kind TEXT NOT NULL, amount BIGINT NOT NULL DEFAULT 0, exp INT NOT NULL DEFAULT 0,
  points INT NOT NULL DEFAULT 0, title_id TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS pvp_history (
  id BIGSERIAL PRIMARY KEY, account_key TEXT NOT NULL, match_id TEXT NOT NULL,
  result TEXT NOT NULL, opponent TEXT NOT NULL DEFAULT '', mmr_delta INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS pvp_reports (
  id BIGSERIAL PRIMARY KEY, reporter_account TEXT NOT NULL, reported_account TEXT NOT NULL,
  match_id TEXT, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), resolved_at TIMESTAMPTZ, resolved_by TEXT);
CREATE TABLE IF NOT EXISTS pvp_penalties (
  id BIGSERIAL PRIMARY KEY, account_key TEXT NOT NULL, kind TEXT NOT NULL,
  reason TEXT NOT NULL, starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ, created_by TEXT NOT NULL DEFAULT 'system');
CREATE TABLE IF NOT EXISTS pvp_replays (
  match_id TEXT PRIMARY KEY REFERENCES pvp_matches(id), tick_count INT NOT NULL DEFAULT 0,
  log JSONB NOT NULL DEFAULT '[]'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS pvp_admin_audit (
  id BIGSERIAL PRIMARY KEY, admin_account TEXT NOT NULL, action TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS pvp_config (
  key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT NOT NULL DEFAULT 'system');
CREATE INDEX IF NOT EXISTS idx_pvp_players_mmr ON pvp_players (season_id, mmr DESC);
CREATE INDEX IF NOT EXISTS idx_pvp_history_account ON pvp_history (account_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pvp_reports_status ON pvp_reports (status, created_at);
