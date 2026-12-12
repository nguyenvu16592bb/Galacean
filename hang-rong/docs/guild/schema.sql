-- schema.sql — Bang hội + Cờ bang (Ông Chủ Chợ Lớn)
-- Giao dạng .sql cho tương lai PostgreSQL; HIỆN TẠI server chạy Go +
-- snapshot JSON riêng GUILD_DATA_FILE (server-go/guild_pro.go), không
-- tuyên bố đang chạy Postgres. Guild cũ (h.guilds + account.Guild) và
-- socGuildPro vẫn là nguồn đồng bộ 2 chiều trong bản Go + JSON.

CREATE TABLE IF NOT EXISTS guilds (
    name          TEXT PRIMARY KEY,
    leader_name   TEXT NOT NULL,
    desc_text     TEXT NOT NULL DEFAULT '',
    notice        TEXT NOT NULL DEFAULT '',
    fund          BIGINT NOT NULL DEFAULT 0 CHECK (fund >= 0),
    exp           BIGINT NOT NULL DEFAULT 0 CHECK (exp >= 0), -- cấp 1..200 suy từ EXP
    flag_color    TEXT NOT NULL DEFAULT '#c62828',
    flag_color2   TEXT NOT NULL DEFAULT '#f9a825',
    flag_emblem   TEXT NOT NULL DEFAULT 'lantern',
    flag_border   TEXT NOT NULL DEFAULT 'thin',
    flag_pattern  TEXT NOT NULL DEFAULT 'stripe',
    flag_show_back BOOLEAN NOT NULL DEFAULT TRUE,
    flag_rev      BIGINT NOT NULL DEFAULT 1,
    hq_level      INT NOT NULL DEFAULT 0 CHECK (hq_level BETWEEN 0 AND 20),
    join_mode     TEXT NOT NULL DEFAULT 'apply'
                  CHECK (join_mode IN ('open','apply','invite')),
    min_level     INT NOT NULL DEFAULT 1 CHECK (min_level BETWEEN 1 AND 200),
    wins          INT NOT NULL DEFAULT 0,
    losses        INT NOT NULL DEFAULT 0,
    draws         INT NOT NULL DEFAULT 0,
    war_points    INT NOT NULL DEFAULT 0,
    created_at    BIGINT NOT NULL DEFAULT 0 -- unix ms
);

CREATE TABLE IF NOT EXISTS guild_members (
    guild_name    TEXT NOT NULL REFERENCES guilds(name) ON DELETE CASCADE,
    member_name   TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'member'
                  CHECK (role IN ('leader','vice','elder','elite','member')),
    joined_at     BIGINT NOT NULL DEFAULT 0,
    contribution  BIGINT NOT NULL DEFAULT 0,
    contrib_week  BIGINT NOT NULL DEFAULT 0,
    contrib_week_key TEXT NOT NULL DEFAULT '',
    points        INT NOT NULL DEFAULT 0,
    claimed       JSONB NOT NULL DEFAULT '{}'::jsonb, -- questId -> periodKey
    welfare_day   TEXT NOT NULL DEFAULT '',
    welfare_week  TEXT NOT NULL DEFAULT '',
    withdraw_day  TEXT NOT NULL DEFAULT '',
    withdrawn     BIGINT NOT NULL DEFAULT 0,
    wh_day        TEXT NOT NULL DEFAULT '',
    wh_qty        INT NOT NULL DEFAULT 0,
    muted_until   BIGINT NOT NULL DEFAULT 0,
    warns         INT NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_name, member_name)
);
CREATE UNIQUE INDEX IF NOT EXISTS guild_members_one_leader
    ON guild_members(guild_name) WHERE role = 'leader';
CREATE INDEX IF NOT EXISTS guild_members_member ON guild_members(member_name);

CREATE TABLE IF NOT EXISTS guild_applications (
    id         TEXT PRIMARY KEY,
    guild_name TEXT NOT NULL REFERENCES guilds(name) ON DELETE CASCADE,
    member_name TEXT NOT NULL,
    text       TEXT NOT NULL DEFAULT '',
    status     TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending','approved','rejected','expired')),
    ts         BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS guild_apps_pending
    ON guild_applications(guild_name, status);

CREATE TABLE IF NOT EXISTS guild_invites (
    id         TEXT PRIMARY KEY,
    guild_name TEXT NOT NULL REFERENCES guilds(name) ON DELETE CASCADE,
    from_name  TEXT NOT NULL,
    to_name    TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending','accepted','declined','expired')),
    ts         BIGINT NOT NULL DEFAULT 0,
    expires    BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS guild_invites_to ON guild_invites(to_name, status);

CREATE TABLE IF NOT EXISTS guild_warehouse (
    guild_name TEXT NOT NULL REFERENCES guilds(name) ON DELETE CASCADE,
    item_id    TEXT NOT NULL,
    qty        INT NOT NULL CHECK (qty > 0),
    PRIMARY KEY (guild_name, item_id)
);

CREATE TABLE IF NOT EXISTS guild_logs (
    id         TEXT PRIMARY KEY,
    guild_name TEXT NOT NULL REFERENCES guilds(name) ON DELETE CASCADE,
    kind       TEXT NOT NULL, -- fund|warehouse|member|war|flag|hq|quest|welfare|discipline
    actor      TEXT NOT NULL DEFAULT '',
    target     TEXT NOT NULL DEFAULT '',
    amount     BIGINT NOT NULL DEFAULT 0,
    item_id    TEXT NOT NULL DEFAULT '',
    qty        INT NOT NULL DEFAULT 0,
    text       TEXT NOT NULL DEFAULT '',
    ts         BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS guild_logs_guild_ts ON guild_logs(guild_name, ts DESC);

CREATE TABLE IF NOT EXISTS guild_chat (
    id         TEXT PRIMARY KEY,
    guild_name TEXT NOT NULL REFERENCES guilds(name) ON DELETE CASCADE,
    from_name  TEXT NOT NULL,
    role       TEXT NOT NULL DEFAULT 'member',
    text       TEXT NOT NULL,
    ts         BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS guild_chat_guild_ts ON guild_chat(guild_name, ts DESC);

CREATE TABLE IF NOT EXISTS guild_quest_progress (
    guild_name TEXT NOT NULL REFERENCES guilds(name) ON DELETE CASCADE,
    quest_id   TEXT NOT NULL,
    period     TEXT NOT NULL, -- yyyy-mm-dd hoặc yyyy-Www
    progress   BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (guild_name, quest_id, period)
);

CREATE TABLE IF NOT EXISTS guild_bans (
    guild_name TEXT NOT NULL REFERENCES guilds(name) ON DELETE CASCADE,
    member_name TEXT NOT NULL,
    until_ms   BIGINT NOT NULL,
    PRIMARY KEY (guild_name, member_name)
);

CREATE TABLE IF NOT EXISTS guild_wars (
    id          TEXT PRIMARY KEY,
    attacker    TEXT NOT NULL,
    defender    TEXT NOT NULL,
    area        TEXT NOT NULL,
    state       TEXT NOT NULL DEFAULT 'pending'
                CHECK (state IN ('pending','active','done','declined','expired','cancelled')),
    stake       BIGINT NOT NULL CHECK (stake > 0), -- ký quỹ mỗi bên
    score_a     INT NOT NULL DEFAULT 0,
    score_d     INT NOT NULL DEFAULT 0,
    parts       JSONB NOT NULL DEFAULT '{}'::jsonb, -- name -> điểm cá nhân
    winner      TEXT NOT NULL DEFAULT '',
    reward_paid BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  BIGINT NOT NULL DEFAULT 0,
    ends_at     BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS guild_wars_state ON guild_wars(state);

CREATE TABLE IF NOT EXISTS guild_territories (
    area          TEXT PRIMARY KEY,
    owner         TEXT NOT NULL DEFAULT '',
    since_ms      BIGINT NOT NULL DEFAULT 0,
    defense_until BIGINT NOT NULL DEFAULT 0,
    points        JSONB NOT NULL DEFAULT '{}'::jsonb -- guild -> điểm khu
);

CREATE TABLE IF NOT EXISTS guild_notifies (
    id         TEXT PRIMARY KEY,
    to_name    TEXT NOT NULL,
    kind       TEXT NOT NULL,
    text       TEXT NOT NULL,
    from_name  TEXT NOT NULL DEFAULT '',
    guild_name TEXT NOT NULL DEFAULT '',
    read       BOOLEAN NOT NULL DEFAULT FALSE,
    ts         BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS guild_notifies_to ON guild_notifies(to_name, ts DESC);

-- Idempotency giao dịch tiền/kho/chiến (txId bắt buộc phía Go).
CREATE TABLE IF NOT EXISTS guild_tx_ids (
    member_name TEXT NOT NULL,
    tx_id       TEXT NOT NULL,
    action      TEXT NOT NULL,
    ts          BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (member_name, tx_id)
);
