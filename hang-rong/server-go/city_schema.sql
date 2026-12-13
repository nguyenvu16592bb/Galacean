-- City Pro — schema PostgreSQL tham chiếu (22 bảng lõi + audit/giao dịch/cấu hình).
--
-- HIỆN TRẠNG THẬT: game chạy trên CÙNG server Go (server-go/), lưu snapshot
-- JSON ra file trên volume (DATA_FILE + các file *-pro.json), KHÔNG Node,
-- KHÔNG Postgres, KHÔNG Redis. File .sql này là bản đồ dữ liệu để đối chiếu
-- khi cần chuyển sang Postgres sau này; server Go hiện tại KHÔNG đọc file này
-- và không cần chạy nó để chơi. Ví/kho dùng chung account hiện có
-- (account.Cash/Inventory trong main.go) — không tạo ví/kho thứ hai;
-- player_name là khóa logic nối với account đó.
--
-- Quy ước: tiền = BIGINT đồng (không float), hệ số = NUMERIC, tọa độ phố
-- phẳng x/z = DOUBLE PRECISION (mét, mặt phẳng cố định hybrid 2.5D),
-- tx_id UNIQUE để chống giao dịch trùng (idempotency), mọi ghi admin vào
-- audit_log. Chạy được lặp lại (IF NOT EXISTS).

BEGIN;

-- ---------- Khu / phố / công trình ----------
CREATE TABLE IF NOT EXISTS districts (
  id              TEXT PRIMARY KEY,               -- vd 'pho-co'
  name            TEXT NOT NULL,
  theme           TEXT NOT NULL DEFAULT '',
  price_mul       NUMERIC(6,3) NOT NULL DEFAULT 1 CHECK (price_mul > 0),
  customer_density NUMERIC(6,3) NOT NULL DEFAULT 1 CHECK (customer_density >= 0),
  npc_density     NUMERIC(6,3) NOT NULL DEFAULT 1 CHECK (npc_density >= 0),
  max_players     INT NOT NULL DEFAULT 32 CHECK (max_players > 0),
  unlock_level    INT NOT NULL DEFAULT 1 CHECK (unlock_level BETWEEN 1 AND 200),
  unlock_cost     BIGINT NOT NULL DEFAULT 0 CHECK (unlock_cost >= 0),
  locked          BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order      INT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS street_segments (
  id          TEXT PRIMARY KEY,
  district_id TEXT NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
  name        TEXT NOT NULL DEFAULT '',
  x1 DOUBLE PRECISION NOT NULL, z1 DOUBLE PRECISION NOT NULL,
  x2 DOUBLE PRECISION NOT NULL, z2 DOUBLE PRECISION NOT NULL,
  width_m     DOUBLE PRECISION NOT NULL DEFAULT 6 CHECK (width_m > 0),
  walkable    BOOLEAN NOT NULL DEFAULT TRUE,
  buildable   BOOLEAN NOT NULL DEFAULT FALSE,     -- vỉa hè được bày sạp hay không
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_street_segments_district ON street_segments(district_id);

CREATE TABLE IF NOT EXISTS buildings (
  id          TEXT PRIMARY KEY,
  district_id TEXT NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,                      -- house/shop/hospital/police/bank/market/park/…
  name        TEXT NOT NULL DEFAULT '',
  x DOUBLE PRECISION NOT NULL, z DOUBLE PRECISION NOT NULL,
  width_m     DOUBLE PRECISION NOT NULL DEFAULT 4,
  depth_m     DOUBLE PRECISION NOT NULL DEFAULT 4,
  floors      INT NOT NULL DEFAULT 1 CHECK (floors > 0),
  model_id    TEXT NOT NULL DEFAULT '',
  enterable   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_buildings_district ON buildings(district_id);

CREATE TABLE IF NOT EXISTS objects (
  id          BIGSERIAL PRIMARY KEY,
  district_id TEXT NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
  owner_name  TEXT,                               -- NULL = vật trang trí của phố
  kind        TEXT NOT NULL,                      -- tree/lamp/bench/sign/decor/…
  model_id    TEXT NOT NULL DEFAULT '',
  x DOUBLE PRECISION NOT NULL, z DOUBLE PRECISION NOT NULL,
  rotation_y  DOUBLE PRECISION NOT NULL DEFAULT 0,
  scale       DOUBLE PRECISION NOT NULL DEFAULT 1 CHECK (scale > 0),
  blocking    BOOLEAN NOT NULL DEFAULT FALSE,     -- có chặn di chuyển/đặt sạp không
  payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_objects_district ON objects(district_id);
CREATE INDEX IF NOT EXISTS idx_objects_owner ON objects(owner_name);

-- ---------- Sạp ----------
CREATE TABLE IF NOT EXISTS stall_locations (
  id          TEXT PRIMARY KEY,
  district_id TEXT NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
  segment_id  TEXT REFERENCES street_segments(id) ON DELETE SET NULL,
  x DOUBLE PRECISION NOT NULL, z DOUBLE PRECISION NOT NULL,
  rotation_y  DOUBLE PRECISION NOT NULL DEFAULT 0,
  rent_per_day BIGINT NOT NULL DEFAULT 0 CHECK (rent_per_day >= 0),
  forbidden   BOOLEAN NOT NULL DEFAULT FALSE,     -- vị trí cấm bày (trước cổng, lòng đường…)
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stall_locations_district ON stall_locations(district_id);

CREATE TABLE IF NOT EXISTS player_stalls (
  id            BIGSERIAL PRIMARY KEY,
  player_name   TEXT NOT NULL,
  location_id   TEXT REFERENCES stall_locations(id) ON DELETE SET NULL,
  district_id   TEXT NOT NULL REFERENCES districts(id),
  business_type TEXT NOT NULL DEFAULT '',
  tier          INT NOT NULL DEFAULT 0 CHECK (tier >= 0),
  is_open       BOOLEAN NOT NULL DEFAULT FALSE,
  shelf         JSONB NOT NULL DEFAULT '[]'::jsonb,  -- itemId bày trên kệ theo thứ tự
  price_tier    INT NOT NULL DEFAULT 1 CHECK (price_tier BETWEEN 0 AND 2), -- rẻ/vừa/chát
  layout        JSONB NOT NULL DEFAULT '{}'::jsonb,  -- bố cục đã lưu (vị trí/xoay/trang trí)
  revenue_total BIGINT NOT NULL DEFAULT 0 CHECK (revenue_total >= 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (player_name, district_id)
);
CREATE INDEX IF NOT EXISTS idx_player_stalls_district ON player_stalls(district_id);
CREATE INDEX IF NOT EXISTS idx_player_stalls_open ON player_stalls(is_open);

CREATE TABLE IF NOT EXISTS stall_upgrades (
  id          BIGSERIAL PRIMARY KEY,
  stall_id    BIGINT NOT NULL REFERENCES player_stalls(id) ON DELETE CASCADE,
  from_tier   INT NOT NULL,
  to_tier     INT NOT NULL,
  cost        BIGINT NOT NULL CHECK (cost >= 0),
  tx_id       TEXT UNIQUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_stall_upgrades_stall ON stall_upgrades(stall_id);

CREATE TABLE IF NOT EXISTS decorations (
  id          BIGSERIAL PRIMARY KEY,
  stall_id    BIGINT REFERENCES player_stalls(id) ON DELETE CASCADE,
  owner_name  TEXT NOT NULL,
  decor_id    TEXT NOT NULL,
  x DOUBLE PRECISION NOT NULL DEFAULT 0, z DOUBLE PRECISION NOT NULL DEFAULT 0,
  rotation_y  DOUBLE PRECISION NOT NULL DEFAULT 0,
  price_paid  BIGINT NOT NULL DEFAULT 0 CHECK (price_paid >= 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_decorations_owner ON decorations(owner_name);

-- ---------- NPC / khách ----------
CREATE TABLE IF NOT EXISTS npcs (
  id          TEXT PRIMARY KEY,
  district_id TEXT NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'vendor',     -- vendor/customer/police/gangster/quest/…
  model_id    TEXT NOT NULL DEFAULT '',
  x DOUBLE PRECISION NOT NULL DEFAULT 0, z DOUBLE PRECISION NOT NULL DEFAULT 0,
  home_x DOUBLE PRECISION, home_z DOUBLE PRECISION,
  line        TEXT NOT NULL DEFAULT '',
  level       INT NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 200),
  enabled     BOOLEAN NOT NULL DEFAULT TRUE,
  payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_npcs_district ON npcs(district_id);

CREATE TABLE IF NOT EXISTS schedules (
  id          BIGSERIAL PRIMARY KEY,
  npc_id      TEXT NOT NULL REFERENCES npcs(id) ON DELETE CASCADE,
  day_of_week INT CHECK (day_of_week BETWEEN 0 AND 6),  -- NULL = mọi ngày
  start_hour  NUMERIC(4,2) NOT NULL CHECK (start_hour >= 0 AND start_hour < 24),
  end_hour    NUMERIC(4,2) NOT NULL CHECK (end_hour > 0 AND end_hour <= 24),
  activity    TEXT NOT NULL DEFAULT 'idle',       -- idle/walk/sell/patrol/sleep/…
  x DOUBLE PRECISION, z DOUBLE PRECISION,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_schedules_npc ON schedules(npc_id);

CREATE TABLE IF NOT EXISTS customer_profiles (
  id            TEXT PRIMARY KEY,                 -- normal/regular/vip/impatient/bargain/special
  name          TEXT NOT NULL,
  budget_min    BIGINT NOT NULL DEFAULT 0 CHECK (budget_min >= 0),
  budget_max    BIGINT NOT NULL DEFAULT 0 CHECK (budget_max >= budget_min),
  patience_sec  INT NOT NULL DEFAULT 30 CHECK (patience_sec > 0),
  bargain_chance NUMERIC(4,3) NOT NULL DEFAULT 0 CHECK (bargain_chance BETWEEN 0 AND 1),
  skip_chance   NUMERIC(4,3) NOT NULL DEFAULT 0 CHECK (skip_chance BETWEEN 0 AND 1), -- ăn quỵt/bỏ đi
  favorite_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  spawn_weight  NUMERIC(6,3) NOT NULL DEFAULT 1 CHECK (spawn_weight >= 0)
);

-- ---------- Hàng hóa / kho / chợ / đơn ----------
CREATE TABLE IF NOT EXISTS products (
  id            TEXT PRIMARY KEY,                 -- itemId dùng chung catalog hiện có
  name          TEXT NOT NULL,
  category      TEXT NOT NULL DEFAULT '',
  icon          TEXT NOT NULL DEFAULT '',
  base_price    BIGINT NOT NULL CHECK (base_price >= 0),
  wholesale_price BIGINT NOT NULL DEFAULT 0 CHECK (wholesale_price >= 0),
  max_stack     INT NOT NULL DEFAULT 999 CHECK (max_stack > 0),
  rarity        TEXT NOT NULL DEFAULT 'common',
  unlock_level  INT NOT NULL DEFAULT 1 CHECK (unlock_level BETWEEN 1 AND 200),
  enabled       BOOLEAN NOT NULL DEFAULT TRUE
);

-- Kho City Pro là lớp bày bán theo sạp; kho gốc vẫn là account.Inventory.
-- Bảng này chỉ ghi số lượng đang bày/giữ chỗ để chống bán trùng, không nhân đôi hàng.
CREATE TABLE IF NOT EXISTS inventory (
  id          BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  stall_id    BIGINT REFERENCES player_stalls(id) ON DELETE CASCADE,
  product_id  TEXT NOT NULL REFERENCES products(id),
  qty         INT NOT NULL DEFAULT 0 CHECK (qty >= 0),
  reserved    INT NOT NULL DEFAULT 0 CHECK (reserved >= 0 AND reserved <= qty),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (player_name, stall_id, product_id)
);
CREATE INDEX IF NOT EXISTS idx_inventory_player ON inventory(player_name);

CREATE TABLE IF NOT EXISTS market_listings (
  id          BIGSERIAL PRIMARY KEY,
  seller_name TEXT NOT NULL,
  product_id  TEXT NOT NULL REFERENCES products(id),
  qty         INT NOT NULL CHECK (qty > 0),
  unit_price  BIGINT NOT NULL CHECK (unit_price > 0),
  status      TEXT NOT NULL DEFAULT 'open',       -- open/sold/cancelled/expired
  tx_id       TEXT UNIQUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_market_listings_status ON market_listings(status);
CREATE INDEX IF NOT EXISTS idx_market_listings_seller ON market_listings(seller_name);

CREATE TABLE IF NOT EXISTS orders (
  id          BIGSERIAL PRIMARY KEY,
  buyer_name  TEXT NOT NULL,
  seller_name TEXT,                               -- NULL = khách NPC / chợ đầu mối
  stall_id    BIGINT REFERENCES player_stalls(id) ON DELETE SET NULL,
  product_id  TEXT REFERENCES products(id),
  qty         INT NOT NULL DEFAULT 1 CHECK (qty > 0),
  unit_price  BIGINT NOT NULL CHECK (unit_price >= 0),
  total       BIGINT NOT NULL CHECK (total >= 0),
  fee         BIGINT NOT NULL DEFAULT 0 CHECK (fee >= 0),
  status      TEXT NOT NULL DEFAULT 'completed',  -- pending/completed/refunded/rejected
  tx_id       TEXT UNIQUE,                        -- chống giao dịch trùng
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_name);
CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders(seller_name);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);

CREATE TABLE IF NOT EXISTS employees (
  id          BIGSERIAL PRIMARY KEY,
  stall_id    BIGINT NOT NULL REFERENCES player_stalls(id) ON DELETE CASCADE,
  owner_name  TEXT NOT NULL,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT 'seller',     -- seller/restocker/guard/…
  level       INT NOT NULL DEFAULT 1 CHECK (level >= 1),
  wage_per_day BIGINT NOT NULL DEFAULT 0 CHECK (wage_per_day >= 0),
  hired_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  fired_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_employees_stall ON employees(stall_id);

-- ---------- Sự kiện / nhiệm vụ / tiến độ khu ----------
CREATE TABLE IF NOT EXISTS events (
  id            TEXT PRIMARY KEY,
  district_id   TEXT REFERENCES districts(id) ON DELETE CASCADE, -- NULL = toàn phố
  name          TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  customer_mul  NUMERIC(6,3) NOT NULL DEFAULT 1 CHECK (customer_mul >= 0),
  price_mul     NUMERIC(6,3) NOT NULL DEFAULT 1 CHECK (price_mul > 0),
  status        TEXT NOT NULL DEFAULT 'scheduled', -- scheduled/active/ended/cancelled
  starts_at     TIMESTAMPTZ,
  ends_at       TIMESTAMPTZ,
  created_by    TEXT NOT NULL DEFAULT 'system',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_events_status ON events(status);

CREATE TABLE IF NOT EXISTS community_quests (
  id          TEXT PRIMARY KEY,
  district_id TEXT REFERENCES districts(id) ON DELETE CASCADE, -- NULL = toàn phố
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  metric      TEXT NOT NULL DEFAULT 'sold',       -- sold/revenue/visits/…
  target      BIGINT NOT NULL CHECK (target > 0),
  progress    BIGINT NOT NULL DEFAULT 0 CHECK (progress >= 0),
  reward      BIGINT NOT NULL DEFAULT 0 CHECK (reward >= 0),
  status      TEXT NOT NULL DEFAULT 'active',     -- active/completed/expired/cancelled
  starts_at   TIMESTAMPTZ,
  ends_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS district_progress (
  player_name TEXT NOT NULL,
  district_id TEXT NOT NULL REFERENCES districts(id) ON DELETE CASCADE,
  unlocked    BOOLEAN NOT NULL DEFAULT FALSE,
  sold_count  BIGINT NOT NULL DEFAULT 0 CHECK (sold_count >= 0),
  revenue     BIGINT NOT NULL DEFAULT 0 CHECK (revenue >= 0),
  quest_claimed BOOLEAN NOT NULL DEFAULT FALSE,
  first_visit_at TIMESTAMPTZ,
  last_visit_at  TIMESTAMPTZ,
  PRIMARY KEY (player_name, district_id)
);

-- ---------- Thời tiết / lượt thăm / thống kê ----------
CREATE TABLE IF NOT EXISTS weather (
  id          BIGSERIAL PRIMARY KEY,
  district_id TEXT REFERENCES districts(id) ON DELETE CASCADE, -- NULL = toàn phố
  kind        TEXT NOT NULL,                      -- nang/mua/may/gio
  customer_mul NUMERIC(6,3) NOT NULL DEFAULT 1 CHECK (customer_mul >= 0),
  game_hour   NUMERIC(4,2) CHECK (game_hour >= 0 AND game_hour < 24),
  starts_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_weather_district ON weather(district_id);

CREATE TABLE IF NOT EXISTS visits (
  id          BIGSERIAL PRIMARY KEY,
  visitor_name TEXT NOT NULL,
  target_name TEXT,                               -- thăm sạp/nhà người chơi
  district_id TEXT REFERENCES districts(id) ON DELETE SET NULL,
  stall_id    BIGINT REFERENCES player_stalls(id) ON DELETE SET NULL,
  kind        TEXT NOT NULL DEFAULT 'visit',      -- visit/gift/trade/quest/…
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_visits_visitor ON visits(visitor_name);
CREATE INDEX IF NOT EXISTS idx_visits_target ON visits(target_name);

CREATE TABLE IF NOT EXISTS business_statistics (
  id            BIGSERIAL PRIMARY KEY,
  player_name   TEXT,                             -- NULL = toàn phố
  district_id   TEXT REFERENCES districts(id) ON DELETE CASCADE,
  day           DATE NOT NULL,
  revenue       BIGINT NOT NULL DEFAULT 0,
  purchase_cost BIGINT NOT NULL DEFAULT 0,
  operating_cost BIGINT NOT NULL DEFAULT 0,
  profit        BIGINT NOT NULL DEFAULT 0,        -- revenue - purchase - operating
  served        INT NOT NULL DEFAULT 0 CHECK (served >= 0),
  items_sold    INT NOT NULL DEFAULT 0 CHECK (items_sold >= 0),
  lost_customers INT NOT NULL DEFAULT 0 CHECK (lost_customers >= 0),
  UNIQUE (player_name, district_id, day)
);
CREATE INDEX IF NOT EXISTS idx_business_statistics_day ON business_statistics(day);

-- ---------- Cấu hình / gian lận / audit ----------
CREATE TABLE IF NOT EXISTS city_config (
  key         TEXT PRIMARY KEY,                   -- priceMul/customerDensity/maxPlayersCity/…
  value       JSONB NOT NULL,
  updated_by  TEXT NOT NULL DEFAULT 'system',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fraud_flags (
  id          BIGSERIAL PRIMARY KEY,
  player_name TEXT NOT NULL,
  reason      TEXT NOT NULL DEFAULT '',
  severity    INT NOT NULL DEFAULT 1 CHECK (severity BETWEEN 1 AND 5),
  status      TEXT NOT NULL DEFAULT 'open',       -- open/cleared/penalized
  created_by  TEXT NOT NULL DEFAULT 'system',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_fraud_flags_player ON fraud_flags(player_name);

CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGSERIAL PRIMARY KEY,
  actor       TEXT NOT NULL,                      -- tên người chơi hoặc 'admin'
  action      TEXT NOT NULL,                      -- ctAdminDistrict/ctBuy/…
  target      TEXT NOT NULL DEFAULT '',
  detail      JSONB NOT NULL DEFAULT '{}'::jsonb, -- KHÔNG ghi admin key/token vào đây
  tx_id       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_log_actor ON audit_log(actor);
CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log(action);
CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at);

COMMIT;
