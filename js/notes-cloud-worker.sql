// Notes 自有云端备份·D1表结构（Cloudflare D1 / SQLite 兼容）
// 部署：npx wrangler d1 execute otome-notes --file=./worker/schema.sql --remote
// 说明：只存加密后的结构化数据；图片二进制不上传云端，R2 在本方案中不存放用户截图。
PRAGMA foreign_keys = ON;

// 空间：一个 Notes 账号对应一个 space
CREATE TABLE IF NOT EXISTS spaces (
  space_id       TEXT PRIMARY KEY,
  created_at     INTEGER NOT NULL,
  primary_device TEXT,
  max_versions   INTEGER NOT NULL DEFAULT 3,
  expires_at     INTEGER NOT NULL,   -- 365 天有效期
  recovered_at   INTEGER            -- 到期后 30 天回收期内可恢复
);

// DEK 双凭证封装：迁移码封装一行，Recovery Key 封装一行
CREATE TABLE IF NOT EXISTS wraps (
  space_id TEXT NOT NULL,
  kind     TEXT NOT NULL,           -- migration | recovery
  iv       TEXT NOT NULL,
  cipher   TEXT NOT NULL,
  PRIMARY KEY (space_id, kind)
);

// 备份版本：每空间最多 max_versions 个，超出由 Worker 淘汰最旧
CREATE TABLE IF NOT EXISTS versions (
  space_id   TEXT NOT NULL,
  version_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  size       INTEGER NOT NULL,
  payload    TEXT NOT NULL,         -- AES-256-GCM 密封后的 JSON（base64url）
  meta       TEXT,                  -- 记录数等非敏感统计
  PRIMARY KEY (space_id, version_id)
);

// 设备：一台主要设备可写，其余设备只读
CREATE TABLE IF NOT EXISTS devices (
  space_id  TEXT NOT NULL,
  device_id TEXT NOT NULL,
  role      TEXT NOT NULL DEFAULT 'secondary', -- primary | secondary
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (space_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_versions_space_created ON versions (space_id, created_at DESC);
