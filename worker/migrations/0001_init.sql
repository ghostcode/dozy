-- Dozy D1 schema
-- 原则：user_id 与 guest_id 分离；UUID 全局唯一；软删除墓碑；version 乐观锁；operation id 幂等；增量游标

-- 正式账号（游客阶段不产生记录）
CREATE TABLE IF NOT EXISTS users (
  id           TEXT PRIMARY KEY,          -- uuid
  email        TEXT NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  last_login_at INTEGER
);

-- 邮箱验证码：只存哈希，限流 + 过期 + 尝试次数
CREATE TABLE IF NOT EXISTS email_codes (
  email        TEXT PRIMARY KEY,
  code_hash    TEXT NOT NULL,             -- HMAC(secret, code)
  expires_at   INTEGER NOT NULL,
  attempts     INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

-- 会话：只存 token 哈希，支持主动登出撤销
CREATE TABLE IF NOT EXISTS sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- 设备同步状态：last_cursor 记录该设备已拉取到的变更序号
CREATE TABLE IF NOT EXISTS sync_devices (
  id           TEXT PRIMARY KEY,          -- local_device_id（非安全凭证）
  user_id      TEXT NOT NULL,
  last_cursor  INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 任务：id 使用客户端 UUID，迁移时保留；按 user_id 隔离
CREATE TABLE IF NOT EXISTS todos (
  id           TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  title        TEXT NOT NULL,
  notes        TEXT NOT NULL DEFAULT '',
  completed    INTEGER NOT NULL DEFAULT 0,
  category_id  TEXT,
  priority     TEXT NOT NULL DEFAULT 'none',
  due_date     TEXT,
  created_at   INTEGER NOT NULL,           -- 迁移时保留原始创建时间
  updated_at   INTEGER NOT NULL,
  completed_at INTEGER,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  deleted_at   INTEGER,                    -- 软删除墓碑
  version      INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (id, user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_todos_user_updated ON todos(user_id, updated_at);

CREATE TABLE IF NOT EXISTS categories (
  id           TEXT NOT NULL,
  user_id      TEXT NOT NULL,
  name         TEXT NOT NULL,
  color        TEXT NOT NULL DEFAULT 'mint',
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  deleted_at   INTEGER,
  version      INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (id, user_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_categories_user_updated ON categories(user_id, updated_at);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id      TEXT PRIMARY KEY,
  settings     TEXT NOT NULL,              -- JSON
  updated_at   INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 变更日志：seq 自增作增量游标；op_id 唯一保证幂等
CREATE TABLE IF NOT EXISTS sync_changes (
  seq          INTEGER PRIMARY KEY AUTOINCREMENT,
  op_id        TEXT NOT NULL UNIQUE,       -- 客户端 operation id，幂等
  user_id      TEXT NOT NULL,
  entity       TEXT NOT NULL,              -- todo | category
  entity_id    TEXT NOT NULL,
  action       TEXT NOT NULL,              -- create | update | delete
  payload      TEXT,                       -- JSON 快照
  version      INTEGER NOT NULL DEFAULT 1,
  created_at   INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_changes_user_seq ON sync_changes(user_id, seq);
