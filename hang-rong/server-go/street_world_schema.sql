-- Street World (sw*) — schema PostgreSQL tham chiếu cho thế giới phố
-- 8 khu: vị trí bền, khám phá khu, quest hoàn thành, tiến trình
-- tương tác ngày, giao dịch idempotent.
--
-- HIỆN TRẠNG THẬT: game chạy trên CÙNG server Go (server-go/), lưu
-- snapshot JSON ra STREET_WORLD_DATA_FILE (mặc định
-- ./hangrong-street-world.json, Railway: /data/hangrong-street-world.json)
-- trên volume — KHÔNG Node, KHÔNG Postgres, KHÔNG Redis. Server Go
-- hiện tại KHÔNG đọc file .sql này và không cần chạy nó để chơi;
-- đây là bản đồ dữ liệu để đối chiếu khi cần chuyển sang Postgres
-- sau này, phía sau CÙNG một server Go. Tiền/XP/cấp dùng chung
-- account hiện có (account.Cash/Level/XP trong main.go) — không tạo
-- ví thứ hai; account_key là khóa nối với account đó (hash token).
--
-- Quy ước: tiền = BIGINT đồng (không float), tọa độ phố phẳng x/z =
-- DOUBLE PRECISION (mét, mặt phẳng cố định hybrid 2.5D, biên map
-- x -160..160 / z -120..120), tx_id UNIQUE theo account để chống
-- giao dịch trùng (idempotency). Chạy được lặp lại (IF NOT EXISTS).

BEGIN;

-- ---------- Catalog 8 khu (server quyết, swState công khai) ----------
CREATE TABLE IF NOT EXISTS street_world_districts (
  id              TEXT PRIMARY KEY,               -- vd 'pho-co'
  name            TEXT NOT NULL,
  unlock_level    INT NOT NULL DEFAULT 1 CHECK (unlock_level BETWEEN 1 AND 200),
  fast_travel_fee BIGINT NOT NULL DEFAULT 0 CHECK (fast_travel_fee >= 0),
  spawn_x         DOUBLE PRECISION NOT NULL CHECK (spawn_x BETWEEN -160 AND 160),
  spawn_z         DOUBLE PRECISION NOT NULL CHECK (spawn_z BETWEEN -120 AND 120),
  min_x           DOUBLE PRECISION NOT NULL,
  max_x           DOUBLE PRECISION NOT NULL,
  min_z           DOUBLE PRECISION NOT NULL,
  max_z           DOUBLE PRECISION NOT NULL,
  explore_reward_cash BIGINT NOT NULL DEFAULT 0 CHECK (explore_reward_cash >= 0),
  explore_reward_xp   INT NOT NULL DEFAULT 0 CHECK (explore_reward_xp >= 0),
  sort_order      INT NOT NULL DEFAULT 0,
  CHECK (min_x < max_x AND min_z < max_z)
);

INSERT INTO street_world_districts
  (id, name, unlock_level, fast_travel_fee, spawn_x, spawn_z,
   min_x, max_x, min_z, max_z, explore_reward_cash, explore_reward_xp, sort_order)
VALUES
  ('pho-co',        'Phố Cổ',                1, 0,     -120, -60, -160, -80, -120, 0,   30000, 15, 1),
  ('lang-que',      'Làng Quê — Chợ Quê',    1, 3000,  -40,  -60, -80,  0,   -120, 0,   30000, 15, 2),
  ('khu-chung-cu',  'Khu Chung Cư',          2, 5000,  40,   -60, 0,    80,  -120, 0,   40000, 20, 3),
  ('khu-cong-nhan', 'Khu Công Nhân',         2, 5000,  120,  -60, 80,   160, -120, 0,   40000, 20, 4),
  ('cho-ben-thanh', 'Chợ Bến Thành',         3, 8000,  -120, 60,  -160, -80, 0,    120, 50000, 25, 5),
  ('pho-am-thuc',   'Phố Ẩm Thực Đêm',       3, 8000,  -40,  60,  -80,  0,   0,    120, 50000, 25, 6),
  ('ben-song',      'Bến Sông — Chợ Nổi Mini', 4, 10000, 40, 60,  0,    80,  0,    120, 60000, 30, 7),
  ('pho-di-bo',     'Phố Đi Bộ',             4, 10000, 120,  60,  80,   160, 0,    120, 60000, 30, 8)
ON CONFLICT (id) DO NOTHING;

-- ---------- Trạng thái người chơi (vị trí bền theo account) ----------
CREATE TABLE IF NOT EXISTS street_world_players (
  account_key   TEXT PRIMARY KEY,                 -- hash token của account chung
  name          TEXT NOT NULL DEFAULT '',
  x             DOUBLE PRECISION NOT NULL DEFAULT -120 CHECK (x BETWEEN -160 AND 160),
  z             DOUBLE PRECISION NOT NULL DEFAULT -60  CHECK (z BETWEEN -120 AND 120),
  district_id   TEXT NOT NULL DEFAULT 'pho-co'
                REFERENCES street_world_districts(id),
  anim          TEXT NOT NULL DEFAULT 'idle'
                CHECK (anim IN ('idle','walk','run','talk','wave','interact',
                                'buy','sell','carry','sit','emote')),
  seq           BIGINT NOT NULL DEFAULT 0,        -- seq move hợp lệ gần nhất
  has_pos       BOOLEAN NOT NULL DEFAULT FALSE,
  last_move_at  TIMESTAMPTZ,                      -- mốc tính tốc độ 9 m/s
  quest_reward_claimed BOOLEAN NOT NULL DEFAULT FALSE, -- thưởng đủ 8 khu, 1 lần
  quest_reward_at      TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Khám phá khu (thưởng đúng 1 lần / khu / account) ----------
CREATE TABLE IF NOT EXISTS street_world_explored (
  account_key TEXT NOT NULL REFERENCES street_world_players(account_key) ON DELETE CASCADE,
  district_id TEXT NOT NULL REFERENCES street_world_districts(id),
  reward_cash BIGINT NOT NULL CHECK (reward_cash >= 0),
  reward_xp   INT NOT NULL CHECK (reward_xp >= 0),
  explored_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_key, district_id)
);

-- ---------- Tiến trình tương tác ngày (trần chống farm) ----------
-- day_key theo giờ Việt Nam (UTC+7). Trần hiện tại phía server:
-- 5 lần có thưởng / kind / ngày và 20 lần / ngày mọi kind.
CREATE TABLE IF NOT EXISTS street_world_daily (
  account_key TEXT NOT NULL REFERENCES street_world_players(account_key) ON DELETE CASCADE,
  day_key     DATE NOT NULL,
  kind        TEXT NOT NULL
              CHECK (kind IN ('stall','shop','house','market','square',
                              'questboard','gate','event','npc')),
  rewarded_count INT NOT NULL DEFAULT 0 CHECK (rewarded_count BETWEEN 0 AND 5),
  reward_cash BIGINT NOT NULL DEFAULT 0 CHECK (reward_cash >= 0),
  reward_xp   INT NOT NULL DEFAULT 0 CHECK (reward_xp >= 0),
  PRIMARY KEY (account_key, day_key, kind)
);
CREATE INDEX IF NOT EXISTS idx_sw_daily_day
  ON street_world_daily(day_key);

-- ---------- Giao dịch idempotent (swInteract / swFastTravel) ----------
-- Chỉ ghi khi giao dịch thành công; gửi lại cùng tx_id trả
-- duplicate:true, không cộng/trừ tiền lần 2.
CREATE TABLE IF NOT EXISTS street_world_tx (
  account_key TEXT NOT NULL,
  tx_id       TEXT NOT NULL,
  action      TEXT NOT NULL CHECK (action IN ('swInteract','swFastTravel')),
  kind        TEXT NOT NULL DEFAULT '',           -- kind tương tác (nếu có)
  target_id   TEXT NOT NULL DEFAULT '',           -- id vật/NPC/khu đích
  cash_delta  BIGINT NOT NULL DEFAULT 0,          -- +thưởng / -phí fast travel
  xp_delta    INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_key, tx_id)
);
CREATE INDEX IF NOT EXISTS idx_sw_tx_created
  ON street_world_tx(created_at);

COMMIT;
