-- Social System Pro — schema PostgreSQL 32 bảng (giao dạng .sql).

-- Hiện server Go chạy snapshot JSON (hangrong-social.json) trên CÙNG server;

-- schema này để migration khi chuyển DB, KHÔNG tuyên bố đang chạy Postgres.

-- Player ID dùng chung hệ hiện có: accounts.name (khóa xã hội social.go).



CREATE TABLE IF NOT EXISTS social_profiles (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_social_profiles_player ON social_profiles(player_name);

CREATE TABLE IF NOT EXISTS friend_categories (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_friend_categories_player ON friend_categories(player_name);

CREATE TABLE IF NOT EXISTS friend_notes (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_friend_notes_player ON friend_notes(player_name);

CREATE TABLE IF NOT EXISTS presence_states (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_presence_states_player ON presence_states(player_name);

CREATE TABLE IF NOT EXISTS private_chats (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_private_chats_player ON private_chats(player_name);

CREATE TABLE IF NOT EXISTS chat_channels (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_channels_player ON chat_channels(player_name);

CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_player ON chat_messages(player_name);

CREATE TABLE IF NOT EXISTS chat_read_receipts (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_read_receipts_player ON chat_read_receipts(player_name);

CREATE TABLE IF NOT EXISTS chat_reactions (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_chat_reactions_player ON chat_reactions(player_name);

CREATE TABLE IF NOT EXISTS notifications (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_player ON notifications(player_name);

CREATE TABLE IF NOT EXISTS groups (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_groups_player ON groups(player_name);

CREATE TABLE IF NOT EXISTS group_members (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_group_members_player ON group_members(player_name);

CREATE TABLE IF NOT EXISTS gifts (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gifts_player ON gifts(player_name);

CREATE TABLE IF NOT EXISTS visits (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_visits_player ON visits(player_name);

CREATE TABLE IF NOT EXISTS emotes (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_emotes_player ON emotes(player_name);

CREATE TABLE IF NOT EXISTS duo_emotes (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_duo_emotes_player ON duo_emotes(player_name);

CREATE TABLE IF NOT EXISTS guild_roles (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_guild_roles_player ON guild_roles(player_name);

CREATE TABLE IF NOT EXISTS guild_warehouse (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_guild_warehouse_player ON guild_warehouse(player_name);

CREATE TABLE IF NOT EXISTS guild_quests (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_guild_quests_player ON guild_quests(player_name);

CREATE TABLE IF NOT EXISTS parties (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_parties_player ON parties(player_name);

CREATE TABLE IF NOT EXISTS party_members (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_party_members_player ON party_members(player_name);

CREATE TABLE IF NOT EXISTS relationships (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_relationships_player ON relationships(player_name);

CREATE TABLE IF NOT EXISTS couples (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_couples_player ON couples(player_name);

CREATE TABLE IF NOT EXISTS social_events (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_social_events_player ON social_events(player_name);

CREATE TABLE IF NOT EXISTS event_participants (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_event_participants_player ON event_participants(player_name);

CREATE TABLE IF NOT EXISTS feed_posts (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_feed_posts_player ON feed_posts(player_name);

CREATE TABLE IF NOT EXISTS feed_likes (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_feed_likes_player ON feed_likes(player_name);

CREATE TABLE IF NOT EXISTS feed_comments (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_feed_comments_player ON feed_comments(player_name);

CREATE TABLE IF NOT EXISTS reputation_ratings (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reputation_ratings_player ON reputation_ratings(player_name);

CREATE TABLE IF NOT EXISTS reports (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reports_player ON reports(player_name);

CREATE TABLE IF NOT EXISTS moderation_actions (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_moderation_actions_player ON moderation_actions(player_name);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_log_player ON audit_log(player_name);
