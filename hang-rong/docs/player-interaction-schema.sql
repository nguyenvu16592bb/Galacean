-- Player Interaction Pro — schema PostgreSQL (giao dạng .sql).
-- Hiện server Go chạy snapshot JSON riêng INTERACTION_DATA_FILE
-- (mặc định ./hangrong-interaction.json) trên CÙNG server/hub/tài khoản;
-- schema này để migration khi chuyển DB, KHÔNG tuyên bố đang chạy Postgres.
-- Player ID dùng chung hệ hiện có: accounts.name (khóa xã hội social.go).
-- Tiền/kho KHÔNG có bảng riêng ở đây: vẫn là account.Cash/Inventory của
-- snapshot chính; các bảng dưới chỉ ghi privacy/quà/phiên giao dịch/
-- lịch sử/báo cáo/thông báo/idempotency.

CREATE TABLE IF NOT EXISTS interaction_privacy (
  player_name  TEXT PRIMARY KEY,
  friend       TEXT NOT NULL DEFAULT 'everyone'
               CHECK (friend IN ('everyone','friends','neighbors','none')),
  neighbor     TEXT NOT NULL DEFAULT 'everyone'
               CHECK (neighbor IN ('everyone','friends','neighbors','none')),
  pvp          TEXT NOT NULL DEFAULT 'everyone'
               CHECK (pvp IN ('everyone','friends','neighbors','none')),
  trade        TEXT NOT NULL DEFAULT 'everyone'
               CHECK (trade IN ('everyone','friends','neighbors','none')),
  profile      TEXT NOT NULL DEFAULT 'everyone'
               CHECK (profile IN ('everyone','friends','neighbors','none')),
  visit        TEXT NOT NULL DEFAULT 'everyone'
               CHECK (visit IN ('everyone','friends','neighbors','none')),
  dm           TEXT NOT NULL DEFAULT 'everyone'
               CHECK (dm IN ('everyone','friends','neighbors','none')),
  gift         TEXT NOT NULL DEFAULT 'everyone'
               CHECK (gift IN ('everyone','friends','neighbors','none')),
  show_online  TEXT NOT NULL DEFAULT 'everyone'
               CHECK (show_online IN ('everyone','friends','neighbors','none')),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS gift_transactions (
  id          TEXT PRIMARY KEY,
  tx_id       TEXT NOT NULL DEFAULT '',
  from_name   TEXT NOT NULL,
  to_name     TEXT NOT NULL CHECK (to_name <> from_name),
  item_id     TEXT NOT NULL DEFAULT '',
  qty         INT  NOT NULL DEFAULT 0 CHECK (qty >= 0 AND qty <= 100),
  cash        BIGINT NOT NULL DEFAULT 0 CHECK (cash >= 0 AND cash <= 1000000),
  card        TEXT NOT NULL DEFAULT '',
  message     TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Idempotency: cùng người gửi + txId chỉ chốt một lần.
CREATE UNIQUE INDEX IF NOT EXISTS uq_gift_tx
  ON gift_transactions (from_name, tx_id) WHERE tx_id <> '';
CREATE INDEX IF NOT EXISTS idx_gift_from ON gift_transactions (from_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_gift_to   ON gift_transactions (to_name, created_at DESC);

CREATE TABLE IF NOT EXISTS gift_daily_limits (
  player_name TEXT NOT NULL,
  day         DATE NOT NULL,
  gift_count  INT NOT NULL DEFAULT 0 CHECK (gift_count <= 20),
  cash_total  BIGINT NOT NULL DEFAULT 0 CHECK (cash_total <= 2000000),
  item_total  INT NOT NULL DEFAULT 0 CHECK (item_total <= 200),
  PRIMARY KEY (player_name, day)
);

CREATE TABLE IF NOT EXISTS trade_sessions (
  trade_id    TEXT PRIMARY KEY,
  a_name      TEXT NOT NULL,
  b_name      TEXT NOT NULL CHECK (b_name <> a_name),
  status      TEXT NOT NULL
              CHECK (status IN ('requested','open','completed','cancelled','declined','expired')),
  reason      TEXT NOT NULL DEFAULT '',
  offer_a     JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {itemId: qty}
  offer_b     JSONB NOT NULL DEFAULT '{}'::jsonb,
  cash_a      BIGINT NOT NULL DEFAULT 0 CHECK (cash_a >= 0 AND cash_a <= 5000000),
  cash_b      BIGINT NOT NULL DEFAULT 0 CHECK (cash_b >= 0 AND cash_b <= 5000000),
  lock_a      BOOLEAN NOT NULL DEFAULT FALSE,
  lock_b      BOOLEAN NOT NULL DEFAULT FALSE,
  confirm_a   BOOLEAN NOT NULL DEFAULT FALSE,
  confirm_b   BOOLEAN NOT NULL DEFAULT FALSE,
  version     INT NOT NULL DEFAULT 1,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL,
  ended_at    TIMESTAMPTZ
);
-- Một người chỉ ở trong tối đa một phiên đang mở.
CREATE UNIQUE INDEX IF NOT EXISTS uq_trade_open_a
  ON trade_sessions (a_name) WHERE status IN ('requested','open');
CREATE UNIQUE INDEX IF NOT EXISTS uq_trade_open_b
  ON trade_sessions (b_name) WHERE status IN ('requested','open');
CREATE INDEX IF NOT EXISTS idx_trade_expires
  ON trade_sessions (expires_at) WHERE status IN ('requested','open');

CREATE TABLE IF NOT EXISTS trade_history (
  id          BIGSERIAL PRIMARY KEY,
  trade_id    TEXT NOT NULL,
  a_name      TEXT NOT NULL,
  b_name      TEXT NOT NULL,
  status      TEXT NOT NULL
              CHECK (status IN ('completed','cancelled','declined','expired')),
  reason      TEXT NOT NULL DEFAULT '',
  offer_a     JSONB NOT NULL DEFAULT '{}'::jsonb,
  offer_b     JSONB NOT NULL DEFAULT '{}'::jsonb,
  cash_a      BIGINT NOT NULL DEFAULT 0,
  cash_b      BIGINT NOT NULL DEFAULT 0,
  tx_id       TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL,
  ended_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_trade_hist_a ON trade_history (a_name, ended_at DESC);
CREATE INDEX IF NOT EXISTS idx_trade_hist_b ON trade_history (b_name, ended_at DESC);

-- Idempotency cho ixTradeConfirm (và mở rộng cho action ghi khác).
CREATE TABLE IF NOT EXISTS interaction_idempotency_keys (
  player_name TEXT NOT NULL,
  tx_id       TEXT NOT NULL,
  kind        TEXT NOT NULL,            -- gift|trade_confirm
  ref_id      TEXT NOT NULL,            -- gift id / tradeId đã chốt
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (player_name, tx_id, kind)
);

CREATE TABLE IF NOT EXISTS player_reports (
  id          TEXT PRIMARY KEY,
  from_name   TEXT NOT NULL,
  target_name TEXT NOT NULL CHECK (target_name <> from_name),
  reason      TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'open'
              CHECK (status IN ('open','warned','muted','dismissed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_report_target ON player_reports (target_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_report_from   ON player_reports (from_name, created_at DESC);

-- Gương của account.Blocked (nguồn sự thật hiện tại vẫn là snapshot chính).
CREATE TABLE IF NOT EXISTS player_blocks (
  player_name TEXT NOT NULL,
  blocked_name TEXT NOT NULL CHECK (blocked_name <> player_name),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (player_name, blocked_name)
);

CREATE TABLE IF NOT EXISTS interaction_notifications (
  id          TEXT PRIMARY KEY,
  to_name     TEXT NOT NULL,
  kind        TEXT NOT NULL,            -- gift|trade|invite
  from_name   TEXT NOT NULL,
  text        TEXT NOT NULL,
  ref_id      TEXT NOT NULL DEFAULT '',
  read        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ix_notify_to
  ON interaction_notifications (to_name, created_at DESC);

CREATE TABLE IF NOT EXISTS interaction_audit (
  id          BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  target_name TEXT NOT NULL DEFAULT '',
  action      TEXT NOT NULL,            -- ixGift|ixTradeConfirm|ixReport|...
  tx_id       TEXT NOT NULL DEFAULT '',
  ok          BOOLEAN NOT NULL,
  reason      TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ix_audit_player
  ON interaction_audit (player_name, created_at DESC);
