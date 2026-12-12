-- schema.sql — Inventory/Hòm đồ + Trang bị (Ông Chủ Chợ Lớn)
-- Giao dạng .sql cho tương lai PostgreSQL; HIỆN TẠI server chạy Go +
-- snapshot JSON riêng INVENTORY_DATA_FILE (server-go/inventory_pro.go),
-- không tuyên bố đang chạy Postgres. Khóa account = hash token như
-- snapshot chính; tiền/túi đồ chồng vẫn ở account (Cash/Inventory).

CREATE TABLE IF NOT EXISTS inv_profiles (
    account_key   TEXT PRIMARY KEY,          -- hash SHA-256 token
    name          TEXT NOT NULL DEFAULT '',
    bag_expand    INT  NOT NULL DEFAULT 0 CHECK (bag_expand BETWEEN 0 AND 10),
    updated_at    BIGINT NOT NULL DEFAULT 0  -- unix ms
);

-- Instance trang bị/trang phục/đặc biệt đeo được (uid riêng từng món).
CREATE TABLE IF NOT EXISTS inv_instances (
    uid           TEXT PRIMARY KEY,
    account_key   TEXT NOT NULL REFERENCES inv_profiles(account_key),
    item_id       TEXT NOT NULL,             -- catalog tools/gen-inventory.py
    loc           TEXT NOT NULL CHECK (loc IN ('bag','home','stall','equipped')),
    upgrade       INT  NOT NULL DEFAULT 0 CHECK (upgrade BETWEEN 0 AND 10),
    enhance       INT  NOT NULL DEFAULT 0 CHECK (enhance BETWEEN 0 AND 15),
    sockets       JSONB NOT NULL DEFAULT '[]'::jsonb,  -- gem itemId, "" = trống
    durability    INT  NOT NULL DEFAULT 100,
    max_durability INT NOT NULL DEFAULT 100,
    locked        BOOLEAN NOT NULL DEFAULT FALSE,
    acquired_at   BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS inv_instances_account_loc
    ON inv_instances(account_key, loc);

-- Đồ chồng trong 3 kho. Túi (bag) đồng bộ tổng với account.Inventory.
CREATE TABLE IF NOT EXISTS inv_stacks (
    stack_id      TEXT PRIMARY KEY,
    account_key   TEXT NOT NULL REFERENCES inv_profiles(account_key),
    loc           TEXT NOT NULL CHECK (loc IN ('bag','home','stall')),
    item_id       TEXT NOT NULL,
    qty           INT  NOT NULL CHECK (qty > 0),
    locked        BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS inv_stacks_account_loc
    ON inv_stacks(account_key, loc, item_id);

-- Ô trang bị đang mặc: slot -> instance uid (hat/shirt/pants/shoes/
-- gloves/weapon/accessory; xe dùng account.ActiveVehicle của save_pro).
CREATE TABLE IF NOT EXISTS inv_equipped (
    account_key   TEXT NOT NULL REFERENCES inv_profiles(account_key),
    slot          TEXT NOT NULL,
    instance_uid  TEXT NOT NULL REFERENCES inv_instances(uid),
    PRIMARY KEY (account_key, slot)
);

-- Buff tiêu hao có hạn (invUse).
CREATE TABLE IF NOT EXISTS inv_buffs (
    account_key   TEXT NOT NULL REFERENCES inv_profiles(account_key),
    stat          TEXT NOT NULL,             -- hp|atk|def|speed|crit|all
    pct           DOUBLE PRECISION NOT NULL,
    until_ms      BIGINT NOT NULL,
    from_item     TEXT NOT NULL DEFAULT ''
);

-- Idempotency txId cho action ghi (mua/bán/nâng cấp...).
CREATE TABLE IF NOT EXISTS inv_tx_ids (
    account_key   TEXT NOT NULL REFERENCES inv_profiles(account_key),
    tx_id         TEXT NOT NULL,
    created_at    BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (account_key, tx_id)
);

-- Lịch sử giao dịch hòm đồ (giữ 200 mục gần nhất mỗi account ở bản JSON).
CREATE TABLE IF NOT EXISTS inv_history (
    id            BIGSERIAL PRIMARY KEY,
    account_key   TEXT NOT NULL REFERENCES inv_profiles(account_key),
    ts            BIGINT NOT NULL,
    kind          TEXT NOT NULL,  -- buy|sell|drop|equip|upgrade|enhance|socket|repair|move|use|expand
    item_id       TEXT NOT NULL DEFAULT '',
    qty           INT  NOT NULL DEFAULT 0,
    cash          BIGINT NOT NULL DEFAULT 0,  -- + nhận / − chi
    note          TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS inv_history_account_ts
    ON inv_history(account_key, ts DESC);
