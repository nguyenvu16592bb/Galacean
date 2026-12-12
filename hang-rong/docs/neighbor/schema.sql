-- AI Neighbor System Pro — schema PostgreSQL 24 bảng (giao .sql).

-- Hiện chạy snapshot JSON hangrong-neighbor.json trên CÙNG server Go;

-- không tuyên bố đang chạy Postgres. Player ID: accounts.name.



CREATE TABLE IF NOT EXISTS neighborhoods (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_neighborhoods_player ON neighborhoods(player_name);

CREATE TABLE IF NOT EXISTS neighborhood_instances (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_neighborhood_instances_player ON neighborhood_instances(player_name);

CREATE TABLE IF NOT EXISTS houses (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_houses_player ON houses(player_name);

CREATE TABLE IF NOT EXISTS house_decorations (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_house_decorations_player ON house_decorations(player_name);

CREATE TABLE IF NOT EXISTS neighbor_relations (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_neighbor_relations_player ON neighbor_relations(player_name);

CREATE TABLE IF NOT EXISTS neighbor_requests (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_neighbor_requests_player ON neighbor_requests(player_name);

CREATE TABLE IF NOT EXISTS house_visits (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_house_visits_player ON house_visits(player_name);

CREATE TABLE IF NOT EXISTS neighbor_help_tasks (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_neighbor_help_tasks_player ON neighbor_help_tasks(player_name);

CREATE TABLE IF NOT EXISTS neighbor_shops (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_neighbor_shops_player ON neighbor_shops(player_name);

CREATE TABLE IF NOT EXISTS shop_transactions (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shop_transactions_player ON shop_transactions(player_name);

CREATE TABLE IF NOT EXISTS presence_states (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_presence_states_player ON presence_states(player_name);

CREATE TABLE IF NOT EXISTS notifications (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_player ON notifications(player_name);

CREATE TABLE IF NOT EXISTS daily_activities (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_daily_activities_player ON daily_activities(player_name);

CREATE TABLE IF NOT EXISTS weekly_activities (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_weekly_activities_player ON weekly_activities(player_name);

CREATE TABLE IF NOT EXISTS streaks (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_streaks_player ON streaks(player_name);

CREATE TABLE IF NOT EXISTS community_board (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_community_board_player ON community_board(player_name);

CREATE TABLE IF NOT EXISTS contests (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_contests_player ON contests(player_name);

CREATE TABLE IF NOT EXISTS community_buildings (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_community_buildings_player ON community_buildings(player_name);

CREATE TABLE IF NOT EXISTS neighborhood_events (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_neighborhood_events_player ON neighborhood_events(player_name);

CREATE TABLE IF NOT EXISTS event_participants (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_event_participants_player ON event_participants(player_name);

CREATE TABLE IF NOT EXISTS rankings (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rankings_player ON rankings(player_name);

CREATE TABLE IF NOT EXISTS neighbor_quests (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_neighbor_quests_player ON neighbor_quests(player_name);

CREATE TABLE IF NOT EXISTS reward_ledger (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reward_ledger_player ON reward_ledger(player_name);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  district TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_log_player ON audit_log(player_name);
