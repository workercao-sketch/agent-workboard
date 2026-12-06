/**
 * SQLite 数据层：连接、PRAGMA、建表、迁移。
 * 运行时要求 node:sqlite（Node 22.13+ / 24+ 内置）。WAL + 外键 + busy_timeout。
 * 所有时间字段保存 UTC ISO 字符串，界面层负责本地化显示。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export type Db = {
  /** 面向业务的统一接口（node:sqlite DatabaseSync）。 */
  raw: import('node:sqlite').DatabaseSync;
  dataDir: string;
  dbPath: string;
  close: () => void;
};

export const SCHEMA_VERSION = 5;

const PRAGMAS = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
PRAGMA synchronous = NORMAL;
`;

const MIGRATIONS: string[] = [
  // v1（meta 表由 migrate() 提前创建，用于记录 schema_version）
  `
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  task_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  original_title TEXT NOT NULL,
  original_description TEXT NOT NULL DEFAULT '',
  project TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','in_progress','pending_review','completed','cancelled','blocked')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX idx_tasks_project ON tasks(project);
CREATE INDEX idx_tasks_status ON tasks(status);
CREATE INDEX idx_tasks_deleted ON tasks(deleted_at);

CREATE TABLE work_logs (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  source TEXT NOT NULL CHECK (source IN ('user','agent','session-event')),
  session_id TEXT,
  author TEXT NOT NULL,
  stage TEXT,
  content TEXT NOT NULL,
  progress INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_logs_task ON work_logs(task_id, created_at);
CREATE INDEX idx_logs_created ON work_logs(created_at DESC);

CREATE TABLE task_sessions (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  session_id TEXT NOT NULL,
  session_title TEXT,
  directory TEXT,
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active','unlinked','stale')),
  linked_at TEXT NOT NULL,
  last_seen_at TEXT,
  unlinked_at TEXT,
  UNIQUE (task_id, session_id)
);
CREATE INDEX idx_sessions_session ON task_sessions(session_id);

CREATE TABLE agent_change_requests (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('create','update')),
  task_id TEXT REFERENCES tasks(id),
  payload TEXT NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  requested_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  decided_note TEXT,
  applied_at TEXT
);

CREATE TABLE completion_reports (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  session_id TEXT,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  submitted_by TEXT NOT NULL,
  status_before TEXT NOT NULL,
  expected_version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  decided_note TEXT
);

CREATE TABLE task_revisions (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  version INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  created_by TEXT NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (task_id, version)
);

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user','agent','system')),
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  detail TEXT
);
CREATE INDEX idx_audit_at ON audit_events(at DESC);

CREATE TABLE task_tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE task_tag_links (
  task_id TEXT NOT NULL REFERENCES tasks(id),
  tag_id TEXT NOT NULL REFERENCES task_tags(id),
  UNIQUE (task_id, tag_id)
);
`,
  // v2：需求来源与阻塞点
  `
ALTER TABLE tasks ADD COLUMN requirement_url TEXT;
ALTER TABLE tasks ADD COLUMN requirement_doc_url TEXT;
ALTER TABLE tasks ADD COLUMN blocker TEXT;
`,
  // v3：项目路径统一为正斜杠并去掉尾部斜杠，合并同一目录的不同写法
  `
UPDATE tasks SET project = replace(project, char(92), '/')
  WHERE project IS NOT NULL AND instr(project, char(92)) > 0;
UPDATE tasks SET project = rtrim(project, '/')
  WHERE project IS NOT NULL AND length(project) > 1 AND substr(project, -1) = '/';
UPDATE tasks SET project = NULL WHERE project = '';
`,
  // v4：待办
  `
ALTER TABLE tasks ADD COLUMN todo TEXT;
`,
  // v5：工作记录功能已移除，删除遗留表
  `
DROP TABLE IF EXISTS work_logs;
`,
];

export const openDb = (dataDir: string): Db => {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'workboard.sqlite');
  // node:sqlite 在部分旧运行时是实验特性，动态引入以便给出明确错误而不是崩溃。
  const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
  const raw = new DatabaseSync(dbPath);
  raw.exec(PRAGMAS);
  migrate(raw);
  return { raw, dataDir, dbPath, close: () => raw.close() };
};

/** 检查当前运行时是否具备 node:sqlite。 */
export const sqliteAvailable = (): boolean => {
  try {
    require('node:sqlite');
    return true;
  } catch {
    return false;
  }
};

const migrate = (db: import('node:sqlite').DatabaseSync): void => {
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get('schema_version') as
    | { value: string }
    | undefined;
  const current = row ? Number(row.value) : 0;
  if (current >= SCHEMA_VERSION) return;
  for (let v = current; v < SCHEMA_VERSION; v += 1) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(MIGRATIONS[v]);
      db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run('schema_version', String(v + 1));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
};

