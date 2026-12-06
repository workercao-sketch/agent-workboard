// src/service/main.ts
import http from "node:http";
import crypto from "node:crypto";
import fs3 from "node:fs";
import os from "node:os";
import path3 from "node:path";
// node_modules/@openchamber/sdk/dist/scrollbar-style.js
var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
function installGuestScrollbarActivity(doc) {
  const root = doc.documentElement;
  if (root.hasAttribute("data-oc-scrollbar-activity"))
    return;
  root.setAttribute("data-oc-scrollbar-activity", "");
  const timers = new WeakMap;
  doc.addEventListener("scroll", (event) => {
    const target = event.target === doc ? root : event.target;
    if (!(target instanceof Element))
      return;
    if (!target.hasAttribute("data-oc-scrolling"))
      target.setAttribute("data-oc-scrolling", "");
    const pending = timers.get(target);
    if (pending !== undefined)
      clearTimeout(pending);
    timers.set(target, setTimeout(() => {
      timers.delete(target);
      target.removeAttribute("data-oc-scrolling");
    }, 1000));
  }, { capture: true, passive: true });
}
var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;
// node_modules/@openchamber/sdk/dist/manifest.js
var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);
// node_modules/@openchamber/sdk/dist/session-events.js
var GUEST_SESSION_EVENT_TYPES = [
  "turn-finished",
  "turn-failed",
  "permission-asked",
  "question-asked",
  "turn-started",
  "session-created",
  "session-archived",
  "session-deleted"
];
var SESSION_EVENTS_PATH = "/session-events";
var SESSION_EVENTS_WIRE_VERSION = 1;
var SESSION_EVENTS_IDLE_MS = 10 * 60000;
var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);
var isGuestSessionEventType = (value) => EVENT_TYPES.has(value);
var readSessionEventRequest = (body) => {
  let wire;
  try {
    const parsed = JSON.parse(body);
    if (Object(parsed) !== parsed || parsed === null)
      return null;
    wire = parsed;
  } catch {
    return null;
  }
  const { v, requestId, event, content } = wire;
  if (v !== SESSION_EVENTS_WIRE_VERSION)
    return null;
  if (String(requestId) !== requestId || requestId.length === 0)
    return null;
  if (Object(event) !== event || event === undefined)
    return null;
  const { id, type, at, session, project, linked, permission, question } = event;
  if (String(id) !== id || id.length === 0)
    return null;
  if (String(type) !== type || !isGuestSessionEventType(type))
    return null;
  if (!Number.isFinite(at))
    return null;
  if (Object(session) !== session || session === undefined)
    return null;
  const sessionId = session.id;
  if (String(sessionId) !== sessionId || sessionId.length === 0)
    return null;
  const parentId = session.parentId;
  if (parentId !== null && (String(parentId) !== parentId || parentId.length === 0))
    return null;
  if (Object(project) !== project || project === undefined)
    return null;
  const directory = project.directory;
  if (directory !== null && (String(directory) !== directory || directory.length === 0))
    return null;
  if (!Array.isArray(linked))
    return null;
  const request = {
    v: SESSION_EVENTS_WIRE_VERSION,
    requestId,
    event: { id, type, at: Number(at), session: { id: sessionId, parentId }, project: { directory }, linked }
  };
  if (permission !== undefined) {
    if (Object(permission) !== permission)
      return null;
    const permissionRequestId = permission.requestId;
    if (String(permissionRequestId) !== permissionRequestId || permissionRequestId.length === 0)
      return null;
    request.event.permission = { requestId: permissionRequestId };
  }
  if (question !== undefined) {
    if (Object(question) !== question)
      return null;
    const { kind, id: questionId } = question;
    if (kind !== "form" && kind !== "page")
      return null;
    if (String(questionId) !== questionId || questionId.length === 0)
      return null;
    request.event.question = { kind, id: questionId };
  }
  if (content !== undefined) {
    if (Object(content) !== content || content.type !== type)
      return null;
    request.content = content;
  }
  return request;
};
// node_modules/@openchamber/sdk/dist/service-host.js
var SERVICE_HOST_PATH = "/service/call";
var OPENCHAMBER_HOST_CALLBACK_URL_ENV = "OPENCHAMBER_HOST_CALLBACK_URL";
var SERVICE_HOST_TIMEOUT_MS = 30000;
var SERVICE_SCHEDULE_WIRE_VERSION = 1;
var SERVICE_SCHEDULE_IDLE_MS = 10 * 60000;
var readServiceScheduleRequest = (body) => {
  let wire;
  try {
    wire = JSON.parse(body);
  } catch {
    return null;
  }
  if (Object(wire) !== wire || wire === null)
    return null;
  const { v, requestId, id, at } = wire;
  if (v !== SERVICE_SCHEDULE_WIRE_VERSION)
    return null;
  if (String(requestId) !== requestId || requestId.length === 0)
    return null;
  if (String(id) !== id || id.length === 0)
    return null;
  if (!Number.isFinite(at))
    return null;
  return { v: SERVICE_SCHEDULE_WIRE_VERSION, requestId, id, at: Number(at) };
};
var MENTIONS_IDLE_MS = 10 * 60000;
class ServiceHostError extends Error {
  code;
  status;
  constructor(message, code, status) {
    super(message);
    this.name = "ServiceHostError";
    this.code = code;
    this.status = status;
  }
}
var createServiceHost = ({ env }) => {
  const call = async (method, input) => {
    const base = env[OPENCHAMBER_HOST_CALLBACK_URL_ENV];
    const token = env.OPENCHAMBER_SERVICE_TOKEN;
    if (!base || !token)
      throw new ServiceHostError("This service was not started by OpenChamber.", "HOST_UNAVAILABLE", 0);
    let response;
    try {
      response = await fetch(`${base.replace(/\/+$/, "")}${SERVICE_HOST_PATH}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ method, input }),
        signal: AbortSignal.timeout(SERVICE_HOST_TIMEOUT_MS)
      });
    } catch {
      throw new ServiceHostError("OpenChamber did not answer.", "HOST_UNAVAILABLE", 0);
    }
    const body = await response.json().catch(() => null);
    if (response.ok && body?.result !== undefined)
      return body.result;
    throw new ServiceHostError(body?.error?.message ?? `OpenChamber answered HTTP ${response.status}.`, body?.error?.code ?? "HOST_UNAVAILABLE", response.status);
  };
  return {
    sessions: {
      start: (input) => call("sessions.start", input),
      send: (sessionId, prompt) => call("sessions.send", { sessionId, prompt }),
      retry: (sessionId) => call("sessions.retry", { sessionId }),
      status: (sessionId) => call("sessions.status", { sessionId }),
      lastReply: (sessionId) => call("sessions.lastReply", { sessionId }),
      stop: (sessionId) => call("sessions.stop", { sessionId }),
      answerPermission: (sessionId, requestId, answer) => call("sessions.answerPermission", { sessionId, requestId, ...answer }),
      answerForm: (sessionId, formId, values, message) => call("sessions.answerForm", { sessionId, formId, values, ...message === undefined ? {} : { message } })
    },
    setInstructions: (directory, text) => call("instructions.set", { directory, text }),
    emit: (topic, data) => call("panels.emit", { topic, data }),
    readSettings: () => call("settings.read", {}).then(({ settings }) => settings),
    needsConfiguration: (message) => call("status.set", { needsConfiguration: message }),
    setMark: (target, mark) => call("marks.set", { target, mark }),
    providerAccounts: {
      list: () => call("providerAccounts.list", {}).then(({ providers }) => providers),
      activate: (input) => call("providerAccounts.activate", input)
    }
  };
};
// node_modules/@openchamber/sdk/dist/file-editor.js
var patternExpressions = new Map;
// node_modules/@openchamber/sdk/dist/contract.js
var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
var GUEST_GENERATE_LATE_KEEP_MS = 60 * 60000;
var HOST_REQUEST_ERROR_CODES = [
  "HOST_UNAVAILABLE",
  "HOST_TIMEOUT",
  "HOST_REJECTED",
  "DISCONNECTED",
  "DISABLED",
  "BAD_PATH",
  "NO_INTEGRATION",
  "NO_SERVICE",
  "SERVICE_FAILED",
  "REQUEST_FAILED",
  "RESPONSE_TOO_LARGE",
  "NO_SESSION",
  "SESSION_BUSY",
  "NOT_GRANTED",
  "NO_DIRECTORY",
  "NOT_FOUND",
  "FILE_TOO_LARGE",
  "DENIED",
  "NO_MODEL",
  "MODEL_FAILED",
  "UNSUPPORTED"
];
var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);
var HOST_PUSH_TYPES = new Set([
  "workspace",
  "shells",
  "ready",
  "directory",
  "session",
  "connection",
  "settings",
  "session-lifecycle",
  "item",
  "resolve",
  "action",
  "service-event",
  "status-control-event",
  "popover-closed",
  "file-open",
  "file-snapshot",
  "file-saved",
  "generate-late",
  "microphone-audio",
  "microphone-ended"
]);
// node_modules/@openchamber/sdk/dist/service-providers.js
var BROWSER_CONTROL_ACTIONS = [
  "browser.open",
  "browser.snapshot",
  "browser.click",
  "browser.type",
  "browser.select",
  "browser.scroll",
  "browser.back",
  "browser.forward",
  "browser.inspect",
  "browser.capture",
  "browser.resize",
  "browser.close"
];
var BROWSER_PROVIDER_IDLE_MS = 10 * 60000;
var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 60000;
var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 60000;
var TRACKER_PROVIDER_IDLE_MS = 10 * 60000;
var QUOTA_PROVIDER_IDLE_MS = 10 * 60000;
// node_modules/@openchamber/sdk/dist/service-surface.js
var SURFACE_CONTROLLERS = ["none", "agent", "user"];
var CONTROLLERS = new Set(SURFACE_CONTROLLERS);
// src/service/db.ts
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
var require2 = createRequire(import.meta.url);
var SCHEMA_VERSION = 5;
var PRAGMAS = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
PRAGMA synchronous = NORMAL;
`;
var MIGRATIONS = [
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
  `
ALTER TABLE tasks ADD COLUMN requirement_url TEXT;
ALTER TABLE tasks ADD COLUMN requirement_doc_url TEXT;
ALTER TABLE tasks ADD COLUMN blocker TEXT;
`,
  `
UPDATE tasks SET project = replace(project, char(92), '/')
  WHERE project IS NOT NULL AND instr(project, char(92)) > 0;
UPDATE tasks SET project = rtrim(project, '/')
  WHERE project IS NOT NULL AND length(project) > 1 AND substr(project, -1) = '/';
UPDATE tasks SET project = NULL WHERE project = '';
`,
  `
ALTER TABLE tasks ADD COLUMN todo TEXT;
`,
  `
DROP TABLE IF EXISTS work_logs;
`
];
var openDb = (dataDir) => {
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "workboard.sqlite");
  const { DatabaseSync } = require2("node:sqlite");
  const raw = new DatabaseSync(dbPath);
  raw.exec(PRAGMAS);
  migrate(raw);
  return { raw, dataDir, dbPath, close: () => raw.close() };
};
var sqliteAvailable = () => {
  try {
    require2("node:sqlite");
    return true;
  } catch {
    return false;
  }
};
var migrate = (db) => {
  db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get("schema_version");
  const current = row ? Number(row.value) : 0;
  if (current >= SCHEMA_VERSION)
    return;
  for (let v = current;v < SCHEMA_VERSION; v += 1) {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(MIGRATIONS[v]);
      db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run("schema_version", String(v + 1));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
};

// src/service/core.ts
import fs2 from "node:fs";
import path2 from "node:path";

// src/service/util.ts
var nowIso = () => new Date().toISOString();
var newId = () => {
  const time = Date.now().toString(36).toUpperCase().padStart(10, "0");
  const rand = cryptoRandomHex(10);
  return `${time}${rand}`;
};
var cryptoRandomHex = (bytes) => {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase().slice(0, bytes * 2);
};
var clampProgress = (value) => {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n))
    return 0;
  return Math.min(100, Math.max(0, Math.round(n)));
};
var isNonEmptyString = (value) => typeof value === "string" && value.trim().length > 0;
var truncate = (text, max) => text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;
var taskKeyOf = (n) => `WB-${String(n).padStart(4, "0")}`;

class HttpError extends Error {
  status;
  code;
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
var badRequest = (message) => new HttpError(400, "BAD_REQUEST", message);
var notFound = (message = "未找到") => new HttpError(404, "NOT_FOUND", message);
var conflict = (message) => new HttpError(409, "VERSION_CONFLICT", message);
var forbidden = (message) => new HttpError(403, "FORBIDDEN", message);

// src/service/core.ts
var TASK_STATUSES = ["pending", "in_progress", "pending_review", "completed", "cancelled", "blocked"];
var PRIORITIES = ["low", "normal", "high", "urgent"];
class Core {
  db;
  onChange = () => {
    return;
  };
  constructor(db) {
    this.db = db;
  }
  run(sql, ...params) {
    return this.db.raw.prepare(sql).run(...params);
  }
  get(sql, ...params) {
    return this.db.raw.prepare(sql).get(...params);
  }
  all(sql, ...params) {
    return this.db.raw.prepare(sql).all(...params);
  }
  transaction(fn) {
    this.db.raw.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.raw.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        this.db.raw.exec("ROLLBACK");
      } catch {}
      throw error;
    }
  }
  audit(role, actor, action, entity, entityId, detail) {
    this.run("INSERT INTO audit_events (id, at, actor, role, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", newId(), nowIso(), actor, role, action, entity ?? null, entityId ?? null, detail === undefined ? null : JSON.stringify(detail));
  }
  nextTaskKey() {
    const row = this.get("SELECT value FROM meta WHERE key = ?", "task_counter");
    const n = row ? Number(row.value) + 1 : 1;
    this.run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", "task_counter", String(n));
    return taskKeyOf(n);
  }
  createTask(role, actor, input) {
    if (role !== "user")
      throw new HttpError(403, "FORBIDDEN", "Agent 不能直接创建正式任务，请使用 workboard_request_create 申请");
    const title = String(input.title ?? "").trim();
    if (!title)
      throw badRequest("任务标题不能为空");
    const description = String(input.description ?? "").trim();
    const project = normalizeProjectOrNull(input.project);
    const priority = normalizePriority(input.priority);
    const requirementUrl = optionalString(input.requirement_url);
    const requirementDocUrl = optionalString(input.requirement_doc_url);
    const blocker = optionalString(input.blocker);
    const todo = optionalString(input.todo);
    const id = newId();
    const at = nowIso();
    this.transaction(() => {
      this.run(`INSERT INTO tasks (id, task_key, title, description, original_title, original_description, project, priority, requirement_url, requirement_doc_url, blocker, todo, status, progress, version, created_by, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 1, ?, ?, ?, NULL)`, id, this.nextTaskKey(), title, description, title, description, project, priority, requirementUrl, requirementDocUrl, blocker, todo, actor, at, at);
      this.setTags(id, toArrayOfStrings(input.tags));
      this.snapshotRevision(id, 1, actor, "创建任务");
      this.audit(role, actor, "task.create", "task", id, { title });
    });
    this.onChange({ kind: "task.created" });
    return this.getTaskOrThrow(id);
  }
  getTaskOrThrow(idOrKey) {
    const row = this.findTask(idOrKey);
    if (!row)
      throw notFound(`任务不存在：${idOrKey}`);
    return row;
  }
  findTask(idOrKey) {
    return this.get("SELECT * FROM tasks WHERE (id = ? OR task_key = ?) AND deleted_at IS NULL", idOrKey, idOrKey);
  }
  updateTask(role, actor, idOrKey, input) {
    if (role !== "user")
      throw new HttpError(403, "FORBIDDEN", "Agent 不能直接修改任务，请使用 workboard_request_update 申请");
    const task = this.getTaskOrThrow(idOrKey);
    if (task.status === "pending_review") {
      throw badRequest("任务正在等待完成报告审核，不能编辑；请先批准或驳回报告");
    }
    const expected = input.expected_version;
    const expectedVersion = typeof expected === "number" ? expected : Number(expected);
    if (!Number.isInteger(expectedVersion))
      throw badRequest("必须携带 expected_version 以做乐观锁校验");
    const fields = [];
    if (input.title !== undefined) {
      const title = String(input.title).trim();
      if (!title)
        throw badRequest("任务标题不能为空");
      fields.push({ sql: "title = ?", value: title });
    }
    if (input.description !== undefined)
      fields.push({ sql: "description = ?", value: String(input.description).trim() });
    if (input.project !== undefined) {
      fields.push({ sql: "project = ?", value: normalizeProjectOrNull(input.project) });
    }
    if (input.priority !== undefined)
      fields.push({ sql: "priority = ?", value: normalizePriority(input.priority) });
    if (input.requirement_url !== undefined)
      fields.push({ sql: "requirement_url = ?", value: optionalString(input.requirement_url) });
    if (input.requirement_doc_url !== undefined)
      fields.push({ sql: "requirement_doc_url = ?", value: optionalString(input.requirement_doc_url) });
    if (input.blocker !== undefined)
      fields.push({ sql: "blocker = ?", value: optionalString(input.blocker) });
    if (input.todo !== undefined)
      fields.push({ sql: "todo = ?", value: optionalString(input.todo) });
    if (input.status !== undefined) {
      const status = normalizeStatus(input.status);
      if (status === "completed") {
        throw badRequest("completed 状态只能通过完成报告审核设置（在“待审核”里批准报告）");
      }
      if (status === "pending_review")
        throw badRequest("pending_review 状态由 Agent 提交完成报告自动进入");
      fields.push({ sql: "status = ?", value: status });
    }
    if (input.progress !== undefined)
      fields.push({ sql: "progress = ?", value: clampProgress(input.progress) });
    if (fields.length === 0 && input.tags === undefined)
      throw badRequest("没有任何要修改的字段");
    if (task.version !== expectedVersion) {
      throw conflict(`版本冲突：当前 version=${task.version}，请求携带 expected_version=${expectedVersion}`);
    }
    const newVersion = task.version + 1;
    const at = nowIso();
    this.transaction(() => {
      const sets = fields.map((f) => f.sql).join(", ");
      const sql = `UPDATE tasks SET ${sets}${fields.length ? ", " : ""}version = ?, updated_at = ? WHERE id = ? AND version = ?`;
      const result = this.run(sql, ...fields.map((f) => f.value), newVersion, at, task.id, expectedVersion);
      if (result.changes === 0)
        throw conflict("版本冲突：任务已被并发修改");
      if (input.tags !== undefined)
        this.setTags(task.id, toArrayOfStrings(input.tags));
      this.snapshotRevision(task.id, newVersion, actor, "用户修改任务");
      this.audit(role, actor, "task.update", "task", task.id, { fields: fields.map((f) => f.sql), from_version: task.version, to_version: newVersion });
    });
    this.onChange({ kind: "task.updated" });
    return this.getTaskOrThrow(task.id);
  }
  deleteTask(role, actor, idOrKey) {
    if (role !== "user")
      throw new HttpError(403, "FORBIDDEN", "Agent 不能删除任务");
    const task = this.getTaskOrThrow(idOrKey);
    const at = nowIso();
    this.transaction(() => {
      this.run("UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ?", at, at, task.id);
      this.run("UPDATE agent_change_requests SET status = 'rejected', decided_at = ?, decided_note = ? WHERE task_id = ? AND status = 'pending'", at, "任务已删除", task.id);
      this.run("UPDATE completion_reports SET status = 'rejected', decided_at = ?, decided_note = ? WHERE task_id = ? AND status = 'pending'", at, "任务已删除", task.id);
      this.audit(role, actor, "task.delete", "task", task.id, { title: task.title });
    });
    this.onChange({ kind: "task.deleted" });
  }
  restoreTask(role, actor, idOrKey) {
    if (role !== "user")
      throw new HttpError(403, "FORBIDDEN", "Agent 不能恢复任务");
    const task = this.get("SELECT * FROM tasks WHERE (id = ? OR task_key = ?) AND deleted_at IS NOT NULL", idOrKey, idOrKey);
    if (!task)
      throw notFound("回收站中没有该任务");
    this.run("UPDATE tasks SET deleted_at = NULL, updated_at = ? WHERE id = ?", nowIso(), task.id);
    this.audit(role, actor, "task.restore", "task", task.id);
    this.onChange({ kind: "task.restored" });
    return this.getTaskOrThrow(task.id);
  }
  purgeTask(role, actor, idOrKey) {
    if (role !== "user")
      throw new HttpError(403, "FORBIDDEN", "Agent 不能彻底删除任务");
    const task = this.get("SELECT * FROM tasks WHERE id = ? OR task_key = ?", idOrKey, idOrKey);
    if (!task)
      throw notFound("任务不存在");
    if (!task.deleted_at)
      throw badRequest("任务尚未进入回收站，先删除再彻底删除");
    this.transaction(() => {
      this.run("DELETE FROM task_tag_links WHERE task_id = ?", task.id);
      this.run("DELETE FROM task_revisions WHERE task_id = ?", task.id);
      this.run("DELETE FROM task_sessions WHERE task_id = ?", task.id);
      this.run("DELETE FROM completion_reports WHERE task_id = ?", task.id);
      this.run("DELETE FROM agent_change_requests WHERE task_id = ?", task.id);
      this.run("DELETE FROM tasks WHERE id = ?", task.id);
      this.audit(role, actor, "task.purge", "task", task.id, { title: task.title });
    });
    this.onChange({ kind: "task.purged" });
  }
  listTasks(query) {
    const where = [];
    const params = [];
    if (query.includeDeleted) {
      where.push("deleted_at IS NOT NULL");
    } else {
      where.push("deleted_at IS NULL");
    }
    if (query.project) {
      where.push("project = ?");
      params.push(normalizeProjectOrNull(query.project));
    }
    if (query.status && query.status !== "all") {
      where.push("status = ?");
      params.push(query.status);
    }
    if (query.q) {
      where.push("(title LIKE ? OR description LIKE ? OR task_key = ? OR requirement_url LIKE ? OR requirement_doc_url LIKE ? OR blocker LIKE ? OR todo LIKE ?)");
      const like = `%${query.q}%`;
      params.push(like, like, query.q.toUpperCase(), like, like, like, like);
    }
    if (query.tag) {
      where.push("id IN (SELECT l.task_id FROM task_tag_links l JOIN task_tags t ON t.id = l.tag_id WHERE t.name = ?)");
      params.push(query.tag);
    }
    const limit = Math.min(Math.max(1, Number(query.limit) || 200), 500);
    const offset = Math.max(0, Math.floor(Number(query.offset) || 0));
    const sql = `SELECT tasks.*,
      (SELECT COUNT(*) FROM task_sessions s WHERE s.task_id = tasks.id AND s.state = 'active') AS session_count
      FROM tasks WHERE ${where.join(" AND ")} ORDER BY updated_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`;
    const rows = this.all(sql, ...params);
    this.attachTags(rows);
    return rows;
  }
  attachTags(rows) {
    if (rows.length === 0)
      return;
    const ids = rows.map((row) => row.id);
    const links = this.all(`SELECT l.task_id, t.name FROM task_tag_links l JOIN task_tags t ON t.id = l.tag_id
       WHERE l.task_id IN (${ids.map(() => "?").join(",")}) ORDER BY t.name`, ...ids);
    const byTask = new Map;
    for (const link of links) {
      const list = byTask.get(link.task_id) ?? [];
      list.push(link.name);
      byTask.set(link.task_id, list);
    }
    for (const row of rows)
      row.tags = byTask.get(row.id) ?? [];
  }
  setTags(taskId, names) {
    this.run("DELETE FROM task_tag_links WHERE task_id = ?", taskId);
    for (const name of names) {
      let tag = this.get("SELECT id FROM task_tags WHERE name = ?", name);
      if (!tag) {
        const tagId = newId();
        this.run("INSERT INTO task_tags (id, name) VALUES (?, ?)", tagId, name);
        tag = { id: tagId };
      }
      this.run("INSERT INTO task_tag_links (task_id, tag_id) VALUES (?, ?) ON CONFLICT DO NOTHING", taskId, tag.id);
    }
  }
  tagsOf(taskId) {
    return this.all("SELECT t.name FROM task_tag_links l JOIN task_tags t ON t.id = l.tag_id WHERE l.task_id = ? ORDER BY t.name", taskId).map((r) => r.name);
  }
  listTags() {
    return this.all(`
      SELECT t.name, COUNT(k.id) AS n
      FROM task_tags t
      LEFT JOIN task_tag_links l ON l.tag_id = t.id
      LEFT JOIN tasks k ON k.id = l.task_id AND k.deleted_at IS NULL
      GROUP BY t.id, t.name
      ORDER BY n DESC, t.name
    `);
  }
  renameTag(role, actor, input) {
    if (role !== "user")
      throw new HttpError(403, "FORBIDDEN", "只有用户可以重命名标签");
    const from = normalizeTagName(input.from);
    const to = normalizeTagName(input.to);
    if (from === to)
      return { name: to, merged: false, changed: false };
    const source = this.get("SELECT id FROM task_tags WHERE name = ?", from);
    if (!source)
      throw notFound(`标签不存在：${from}`);
    const target = this.get("SELECT id FROM task_tags WHERE name = ?", to);
    this.transaction(() => {
      if (target) {
        this.run("INSERT OR IGNORE INTO task_tag_links (task_id, tag_id) SELECT task_id, ? FROM task_tag_links WHERE tag_id = ?", target.id, source.id);
        this.run("DELETE FROM task_tag_links WHERE tag_id = ?", source.id);
        this.run("DELETE FROM task_tags WHERE id = ?", source.id);
      } else {
        this.run("UPDATE task_tags SET name = ? WHERE id = ?", to, source.id);
      }
      this.audit(role, actor, "tag.rename", "tag", source.id, { from, to, merged: Boolean(target) });
    });
    this.onChange({ kind: "tag.renamed" });
    return { name: to, merged: Boolean(target), changed: true };
  }
  deleteTag(role, actor, input) {
    if (role !== "user")
      throw new HttpError(403, "FORBIDDEN", "只有用户可以删除标签");
    const name = normalizeTagName(input.name);
    const tag = this.get("SELECT id FROM task_tags WHERE name = ?", name);
    if (!tag)
      throw notFound(`标签不存在：${name}`);
    let removed = 0;
    this.transaction(() => {
      removed = Number(this.get("SELECT COUNT(*) AS n FROM task_tag_links WHERE tag_id = ?", tag.id)?.n ?? 0);
      this.run("DELETE FROM task_tag_links WHERE tag_id = ?", tag.id);
      this.run("DELETE FROM task_tags WHERE id = ?", tag.id);
      this.audit(role, actor, "tag.delete", "tag", tag.id, { name, tasks: removed });
    });
    this.onChange({ kind: "tag.deleted" });
    return { name, removed };
  }
  reportProgress(role, actor, taskId, input) {
    const task = this.getTaskOrThrow(taskId);
    if (task.status === "completed") {
      throw badRequest("任务已完成，不能汇报进度；如需重开，请由用户在任务详情中修改状态");
    }
    if (task.status === "pending_review") {
      throw badRequest("任务正在等待完成报告审核，不能修改进度；请先批准或驳回报告");
    }
    if (task.status === "cancelled") {
      throw badRequest("任务已取消，不能汇报进度");
    }
    const progress = clampProgress(input.progress);
    let status = null;
    if (input.status !== undefined) {
      const requested = normalizeStatus(input.status);
      if (requested !== "in_progress" && requested !== "blocked") {
        throw badRequest("汇报进度只能将任务切换为 in_progress 或 blocked；完成请提交完成报告");
      }
      status = requested;
    }
    const newVersion = task.version + 1;
    const at = nowIso();
    this.transaction(() => {
      let effectiveStatus = status;
      if (!effectiveStatus && task.status === "pending")
        effectiveStatus = "in_progress";
      if (effectiveStatus === "completed" || effectiveStatus === "pending_review") {
        throw badRequest("进度汇报不能进入 completed / pending_review");
      }
      const result = this.run("UPDATE tasks SET progress = ?, status = COALESCE(?, status), version = ?, updated_at = ? WHERE id = ? AND version = ?", progress, effectiveStatus, newVersion, at, task.id, task.version);
      if (result.changes === 0)
        throw conflict("版本冲突：任务已被并发修改，请重新读取任务");
      this.snapshotRevision(task.id, newVersion, actor, `进度汇报 ${progress}%`);
      this.audit(role, actor, "task.progress", "task", task.id, { progress, status: effectiveStatus });
    });
    this.onChange({ kind: "task.updated" });
    return this.getTaskOrThrow(task.id);
  }
  linkSession(role, actor, taskId, sessionId, title, directory) {
    const task = this.getTaskOrThrow(taskId);
    if (!isNonEmptyString(sessionId))
      throw badRequest("sessionId 不能为空");
    const existing = this.get("SELECT id, state FROM task_sessions WHERE task_id = ? AND session_id = ?", task.id, sessionId);
    const at = nowIso();
    if (existing) {
      this.run("UPDATE task_sessions SET state = ?, linked_at = ?, last_seen_at = ?, unlinked_at = NULL, session_title = COALESCE(?, session_title), directory = COALESCE(?, directory) WHERE id = ?", "active", at, at, title ?? null, directory ?? null, existing.id);
    } else {
      this.run("INSERT INTO task_sessions (id, task_id, session_id, session_title, directory, state, linked_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", newId(), task.id, sessionId, title ?? null, directory ?? null, "active", at, at);
      this.audit(role, actor, "session.link", "task", task.id, { sessionId });
    }
    this.onChange({ kind: "session.linked" });
  }
  unlinkSession(role, actor, taskId, sessionId) {
    if (role !== "user" && role !== "agent")
      throw badRequest("未知角色");
    const task = this.getTaskOrThrow(taskId);
    const row = this.get("SELECT id FROM task_sessions WHERE task_id = ? AND session_id = ?", task.id, sessionId);
    if (!row)
      throw notFound("该会话未关联到此任务");
    this.run("UPDATE task_sessions SET state = ?, unlinked_at = ? WHERE id = ?", "unlinked", nowIso(), row.id);
    this.audit(role, actor, "session.unlink", "task", task.id, { sessionId });
    this.onChange({ kind: "session.unlinked" });
  }
  touchSession(taskId, sessionId, directory) {
    const at = nowIso();
    const existing = this.get("SELECT id FROM task_sessions WHERE task_id = ? AND session_id = ?", taskId, sessionId);
    if (existing) {
      this.run("UPDATE task_sessions SET last_seen_at = ?, directory = COALESCE(?, directory) WHERE id = ?", at, directory ?? null, existing.id);
    } else {
      this.run("INSERT INTO task_sessions (id, task_id, session_id, directory, state, linked_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)", newId(), taskId, sessionId, directory ?? null, "active", at, at);
      this.audit("agent", sessionId, "session.link", "task", taskId, { auto: true });
    }
  }
  sessionsOf(taskId) {
    return this.all("SELECT id, session_id, session_title, directory, state, linked_at, last_seen_at, unlinked_at FROM task_sessions WHERE task_id = ? ORDER BY COALESCE(last_seen_at, linked_at) DESC", taskId);
  }
  sessionsById(sessionId) {
    return this.all("SELECT task_id, state FROM task_sessions WHERE session_id = ?", sessionId);
  }
  updateSessionTitle(sessionId, title) {
    if (!isNonEmptyString(title))
      return;
    this.run("UPDATE task_sessions SET session_title = ? WHERE session_id = ?", truncate(title, 300), sessionId);
  }
  requestCreate(role, actor, input) {
    if (role !== "agent")
      throw badRequest("只有 Agent 需要走申请流程；用户可直接创建任务");
    const title = String(input.title ?? "").trim();
    if (!title)
      throw badRequest("任务标题不能为空");
    const payload = {
      title,
      description: String(input.description ?? "").trim(),
      project: normalizeProjectOrNull(input.project),
      priority: normalizePriority(input.priority),
      tags: toArrayOfStrings(input.tags),
      requirement_url: optionalString(input.requirement_url),
      requirement_doc_url: optionalString(input.requirement_doc_url),
      blocker: optionalString(input.blocker),
      todo: optionalString(input.todo)
    };
    const id = newId();
    this.run("INSERT INTO agent_change_requests (id, kind, task_id, payload, reason, status, requested_by, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?)", id, "create", JSON.stringify(payload), optionalString(input.reason), "pending", actor, nowIso());
    this.audit(role, actor, "request.create", "change_request", id, { title });
    this.onChange({ kind: "request.created" });
    return { id };
  }
  requestUpdate(role, actor, input) {
    if (role !== "agent")
      throw badRequest("只有 Agent 需要走申请流程；用户可直接修改任务");
    const task = this.getTaskOrThrow(String(input.task_id ?? input.taskId ?? ""));
    if (task.status === "pending_review") {
      throw badRequest("任务正在等待完成报告审核，不能申请修改；请先批准或驳回报告");
    }
    const changes = input.changes ?? {};
    if (!changes || typeof changes !== "object")
      throw badRequest("缺少 changes");
    if (changes.status === "completed")
      throw badRequest("完成状态请通过 workboard_submit_completion 提交完成报告");
    const expectedVersion = Number(input.expected_version ?? input.expectedVersion);
    if (!Number.isInteger(expectedVersion))
      throw badRequest("必须携带 expected_version");
    const payload = {
      task_id: task.id,
      task_key: task.task_key,
      expected_version: expectedVersion,
      changes: sanitizeUpdateChanges(changes)
    };
    const id = newId();
    this.run("INSERT INTO agent_change_requests (id, kind, task_id, payload, reason, status, requested_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, "update", task.id, JSON.stringify(payload), optionalString(input.reason), "pending", actor, nowIso());
    this.audit(role, actor, "request.update", "change_request", id, { task: task.task_key });
    this.onChange({ kind: "request.created" });
    return { id };
  }
  listRequests() {
    return this.all(`
      SELECT r.*, t.task_key, t.title AS task_title
      FROM agent_change_requests r LEFT JOIN tasks t ON t.id = r.task_id
      WHERE r.status <> 'pending' OR r.task_id IS NULL OR t.deleted_at IS NULL
      ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC
    `);
  }
  decideRequest(role, actor, requestId, decision, note) {
    if (role !== "user")
      throw new HttpError(403, "FORBIDDEN", "只有用户可以批准或拒绝申请");
    const request = this.get("SELECT * FROM agent_change_requests WHERE id = ?", requestId);
    if (!request)
      throw notFound("申请不存在");
    if (request.status !== "pending")
      throw badRequest("该申请已处理");
    const payload = JSON.parse(request.payload);
    this.transaction(() => {
      if (decision === "approved" && request.kind === "create") {
        const id = newId();
        const at = nowIso();
        const createdBy = `agent:${request.requested_by.replace(/^session:/, "")}`;
        this.run(`INSERT INTO tasks (id, task_key, title, description, original_title, original_description, project, priority, requirement_url, requirement_doc_url, blocker, todo, status, progress, version, created_by, created_at, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 1, ?, ?, ?, NULL)`, id, this.nextTaskKey(), payload.title, payload.description ?? "", payload.title, payload.description ?? "", normalizeProjectOrNull(payload.project), payload.priority ?? "normal", payload.requirement_url ?? null, payload.requirement_doc_url ?? null, payload.blocker ?? null, payload.todo ?? null, createdBy, at, at);
        this.setTags(id, Array.isArray(payload.tags) ? payload.tags.map(String) : []);
        this.snapshotRevision(id, 1, createdBy, "批准 Agent 创建申请");
      }
      if (decision === "approved" && request.kind === "update" && request.task_id) {
        const task = this.getTaskOrThrow(request.task_id);
        const changes = payload.changes ?? {};
        const expectedVersion = Number(payload.expected_version);
        if (task.version !== expectedVersion) {
          throw conflict(`任务当前 version=${task.version}，与申请时的 expected_version=${expectedVersion} 不一致，请让 Agent 重新申请`);
        }
        const fields = [];
        if (changes.title !== undefined) {
          const title = String(changes.title).trim();
          if (!title)
            throw badRequest("任务标题不能为空");
          fields.push({ sql: "title = ?", value: title });
        }
        if (changes.description !== undefined)
          fields.push({ sql: "description = ?", value: String(changes.description).trim() });
        if (changes.project !== undefined)
          fields.push({ sql: "project = ?", value: normalizeProjectOrNull(changes.project) });
        if (changes.priority !== undefined)
          fields.push({ sql: "priority = ?", value: normalizePriority(changes.priority) });
        if (changes.requirement_url !== undefined)
          fields.push({ sql: "requirement_url = ?", value: optionalString(changes.requirement_url) });
        if (changes.requirement_doc_url !== undefined)
          fields.push({ sql: "requirement_doc_url = ?", value: optionalString(changes.requirement_doc_url) });
        if (changes.blocker !== undefined)
          fields.push({ sql: "blocker = ?", value: optionalString(changes.blocker) });
        if (changes.todo !== undefined)
          fields.push({ sql: "todo = ?", value: optionalString(changes.todo) });
        if (changes.progress !== undefined)
          fields.push({ sql: "progress = ?", value: clampProgress(changes.progress) });
        if (changes.status !== undefined) {
          const status = normalizeStatus(changes.status);
          if (status === "completed" || status === "pending_review")
            throw badRequest("该状态不允许由修改申请设置");
          fields.push({ sql: "status = ?", value: status });
        }
        const newVersion = task.version + 1;
        const sets = fields.map((f) => f.sql).join(", ");
        const result = this.run(`UPDATE tasks SET ${sets ? sets + ", " : ""}version = ?, updated_at = ? WHERE id = ? AND version = ?`, ...fields.map((f) => f.value), newVersion, nowIso(), task.id, expectedVersion);
        if (result.changes === 0)
          throw conflict("版本冲突");
        if (changes.tags !== undefined)
          this.setTags(task.id, toArrayOfStrings(changes.tags));
        this.snapshotRevision(task.id, newVersion, `agent:${request.requested_by}`, "批准 Agent 修改申请");
      }
      this.run("UPDATE agent_change_requests SET status = ?, decided_at = ?, decided_note = ?, applied_at = ? WHERE id = ?", decision, nowIso(), optionalString(note), decision === "approved" ? nowIso() : null, requestId);
      this.audit(role, actor, `request.${decision}`, "change_request", requestId, {});
    });
    this.onChange({ kind: "request.decided" });
  }
  submitCompletion(role, actor, taskId, input) {
    const task = this.getTaskOrThrow(taskId);
    if (task.status === "completed")
      throw badRequest("任务已完成，无需重复提交报告");
    if (task.status === "pending_review")
      throw badRequest("任务已有一份待审核的完成报告");
    const summary = String(input.summary ?? "").trim();
    if (!summary)
      throw badRequest("完成报告摘要不能为空");
    const expectedVersion = Number(input.expected_version);
    if (!Number.isInteger(expectedVersion))
      throw badRequest("必须携带 expected_version");
    if (task.version !== expectedVersion) {
      throw conflict(`版本冲突：当前 version=${task.version}，请求携带 expected_version=${expectedVersion}`);
    }
    const id = newId();
    this.transaction(() => {
      this.run("INSERT INTO completion_reports (id, task_id, session_id, summary, status, submitted_by, status_before, expected_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", id, task.id, isNonEmptyString(input.session_id) ? input.session_id : null, truncate(summary, 8000), "pending", actor, task.status, expectedVersion, nowIso());
      const result = this.run("UPDATE tasks SET status = 'pending_review', version = ?, updated_at = ? WHERE id = ? AND version = ?", task.version + 1, nowIso(), task.id, expectedVersion);
      if (result.changes === 0)
        throw conflict("版本冲突");
      this.snapshotRevision(task.id, task.version + 1, actor, "提交完成报告");
      this.audit(role, actor, "completion.submit", "task", task.id, { report: id });
    });
    this.onChange({ kind: "completion.submitted" });
    return { id, task: this.getTaskOrThrow(task.id) };
  }
  listReports() {
    return this.all(`
      SELECT r.*, t.task_key, t.title AS task_title
      FROM completion_reports r JOIN tasks t ON t.id = r.task_id
      WHERE r.status <> 'pending' OR t.deleted_at IS NULL
      ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC
    `);
  }
  decideReport(role, actor, reportId, decision, note) {
    if (role !== "user")
      throw new HttpError(403, "FORBIDDEN", "只有用户可以审核完成报告");
    const report = this.get("SELECT * FROM completion_reports WHERE id = ?", reportId);
    if (!report)
      throw notFound("报告不存在");
    if (report.status !== "pending")
      throw badRequest("该报告已处理");
    this.transaction(() => {
      const task = this.getTaskOrThrow(report.task_id);
      if (task.status !== "pending_review") {
        throw conflict("任务已不在待审核状态，请刷新后重试");
      }
      if (task.version !== Number(report.expected_version) + 1) {
        throw conflict("任务在待审核期间被修改，请让提交人重新提交完成报告");
      }
      const newVersion = task.version + 1;
      if (decision === "approved") {
        this.run("UPDATE tasks SET status = 'completed', progress = 100, version = ?, updated_at = ? WHERE id = ?", newVersion, nowIso(), task.id);
        this.snapshotRevision(task.id, newVersion, actor, "审核通过完成报告");
      } else {
        this.run("UPDATE tasks SET status = ?, version = ?, updated_at = ? WHERE id = ?", report.status_before === "pending_review" ? "in_progress" : report.status_before, newVersion, nowIso(), task.id);
        this.snapshotRevision(task.id, newVersion, actor, "驳回完成报告");
      }
      this.run("UPDATE completion_reports SET status = ?, decided_at = ?, decided_note = ? WHERE id = ?", decision, nowIso(), optionalString(note), reportId);
      this.audit(role, actor, `completion.${decision}`, "task", task.id, { report: reportId });
    });
    this.onChange({ kind: "completion.decided" });
  }
  taskDetail(idOrKey) {
    const task = this.getTaskOrThrow(idOrKey);
    return {
      task,
      tags: this.tagsOf(task.id),
      sessions: this.sessionsOf(task.id),
      revisions: this.all("SELECT id, version, created_by, reason, created_at FROM task_revisions WHERE task_id = ? ORDER BY version DESC", task.id),
      reports: this.all("SELECT * FROM completion_reports WHERE task_id = ? ORDER BY created_at DESC", task.id),
      pending_requests: this.all("SELECT * FROM agent_change_requests WHERE task_id = ? AND status = 'pending' ORDER BY created_at DESC", task.id)
    };
  }
  overview() {
    const counts = Object.fromEntries(this.all("SELECT status, COUNT(*) AS n FROM tasks WHERE deleted_at IS NULL GROUP BY status").map((r) => [r.status, r.n]));
    for (const status of TASK_STATUSES)
      counts[status] ??= 0;
    const pendingRequests = this.get(`SELECT COUNT(*) AS n FROM agent_change_requests r LEFT JOIN tasks t ON t.id = r.task_id
       WHERE r.status = 'pending' AND (r.task_id IS NULL OR t.deleted_at IS NULL)`).n;
    const pendingReports = this.get(`SELECT COUNT(*) AS n FROM completion_reports r JOIN tasks t ON t.id = r.task_id
       WHERE r.status = 'pending' AND t.deleted_at IS NULL`).n;
    const projects = this.all("SELECT project, COUNT(*) AS n FROM tasks WHERE deleted_at IS NULL AND project IS NOT NULL GROUP BY project ORDER BY project");
    const activeSessions = this.all("SELECT s.task_id, t.task_key, t.title AS task_title, s.session_id, s.session_title, s.directory, s.last_seen_at FROM task_sessions s JOIN tasks t ON t.id = s.task_id WHERE s.state = 'active' AND t.deleted_at IS NULL ORDER BY COALESCE(s.last_seen_at, s.linked_at) DESC LIMIT 12");
    const trashed = this.get("SELECT COUNT(*) AS n FROM tasks WHERE deleted_at IS NOT NULL").n;
    return { counts, pendingRequests, pendingReports, projects, activeSessions, trashed };
  }
  listAudit(limit = 100) {
    const safe = Number.isFinite(limit) ? Math.min(Math.max(1, Math.trunc(limit)), 500) : 100;
    return this.all(`SELECT * FROM audit_events ORDER BY at DESC LIMIT ${safe}`);
  }
  snapshotRevision(taskId, version, actor, reason) {
    const task = this.get("SELECT * FROM tasks WHERE id = ?", taskId);
    if (!task)
      return;
    const snapshot = {
      title: task.title,
      description: task.description,
      project: task.project,
      priority: task.priority,
      status: task.status,
      progress: task.progress,
      tags: this.tagsOf(taskId),
      requirement_url: task.requirement_url,
      requirement_doc_url: task.requirement_doc_url,
      blocker: task.blocker,
      todo: task.todo
    };
    this.run("INSERT INTO task_revisions (id, task_id, version, snapshot, created_by, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", newId(), taskId, version, JSON.stringify(snapshot), actor, reason, nowIso());
  }
  onSessionEvent(event) {
    this.updateSessionTitle(event.sessionId, event.title ?? "");
    const links = this.sessionsById(event.sessionId);
    const targets = links.filter((l) => l.state === "active");
    if (targets.length === 0)
      return;
    const latest = this.all(`SELECT task_id FROM task_sessions WHERE session_id = ? AND state = 'active' ORDER BY COALESCE(last_seen_at, linked_at) DESC LIMIT 1`, event.sessionId)[0];
    if (!latest)
      return;
    this.run("UPDATE task_sessions SET last_seen_at = ? WHERE session_id = ? AND state = 'active'", nowIso(), event.sessionId);
  }
  backupDir() {
    return path2.join(this.db.dataDir, "backups");
  }
  exportBackup(actor) {
    const dir = this.backupDir();
    fs2.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const name = `workboard-backup-${stamp}.json`;
    const file = path2.join(dir, name);
    const dump = this.transaction(() => this.dumpAll());
    const payload = { format: "agent-workboard-backup", version: 1, exportedAt: nowIso(), data: dump };
    const tmp = `${file}.tmp`;
    fs2.writeFileSync(tmp, JSON.stringify(payload), "utf8");
    fs2.renameSync(tmp, file);
    this.pruneBackups(dir, 14);
    this.audit("system", actor, "backup.export", "backup", name);
    return { file, name };
  }
  listBackups() {
    const dir = this.backupDir();
    if (!fs2.existsSync(dir))
      return [];
    return fs2.readdirSync(dir).filter((n) => n.endsWith(".json") && n.startsWith("workboard-backup-")).map((name) => {
      const st = fs2.statSync(path2.join(dir, name));
      return { name, size: st.size, mtime: st.mtime.toISOString() };
    }).sort((a, b) => b.name.localeCompare(a.name));
  }
  restoreBackup(role, actor, name) {
    if (role !== "user")
      throw new HttpError(403, "FORBIDDEN", "只有用户可以恢复备份");
    if (!/^[A-Za-z0-9._-]+$/.test(name) || !name.startsWith("workboard-backup-"))
      throw badRequest("非法备份文件名");
    const file = path2.join(this.backupDir(), name);
    if (!fs2.existsSync(file))
      throw notFound("备份文件不存在");
    let parsed;
    try {
      parsed = JSON.parse(fs2.readFileSync(file, "utf8"));
    } catch {
      throw badRequest("备份文件不是有效 JSON");
    }
    if (parsed.format !== "agent-workboard-backup" || !parsed.data)
      throw badRequest("不是 Agent WorkBoard 备份文件");
    const data = parsed.data;
    this.transaction(() => {
      for (const table of ["task_tag_links", "task_revisions", "task_sessions", "completion_reports", "agent_change_requests", "task_tags", "tasks"]) {
        this.run(`DELETE FROM ${table}`);
      }
      const tables = ["tasks", "task_sessions", "agent_change_requests", "completion_reports", "task_revisions", "audit_events", "task_tags", "task_tag_links"];
      for (const table of tables) {
        const rows = data[table];
        if (!Array.isArray(rows))
          continue;
        const columns = new Set(this.all(`PRAGMA table_info(${table})`).map((row) => row.name));
        for (const row of rows) {
          const keys = Object.keys(row).filter((key) => columns.has(key));
          if (keys.length === 0)
            continue;
          const placeholders = keys.map(() => "?").join(", ");
          this.run(`INSERT OR REPLACE INTO ${table} (${keys.join(", ")}) VALUES (${placeholders})`, ...keys.map((k) => row[k]));
        }
      }
      const maxKey = this.all("SELECT task_key FROM tasks").reduce((acc, r) => {
        const n = Number(r.task_key.replace(/^WB-/, ""));
        return Number.isFinite(n) ? Math.max(acc, n) : acc;
      }, 0);
      this.run("INSERT INTO meta (key, value) VALUES ('task_counter', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(maxKey));
      this.run("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(SCHEMA_VERSION));
      this.audit("system", actor, "backup.restore", "backup", name);
    });
    this.onChange({ kind: "backup.restored" });
    return {
      tasks: Array.isArray(data.tasks) ? data.tasks.length : 0
    };
  }
  deleteBackup(role, actor, name) {
    if (role !== "user")
      throw new HttpError(403, "FORBIDDEN", "只有用户可以删除备份");
    if (!/^[A-Za-z0-9._-]+$/.test(name) || !name.startsWith("workboard-backup-"))
      throw badRequest("非法备份文件名");
    const file = path2.join(this.backupDir(), name);
    if (fs2.existsSync(file))
      fs2.unlinkSync(file);
    this.audit("system", actor, "backup.delete", "backup", name);
  }
  pruneBackups(dir, keep) {
    const names = fs2.readdirSync(dir).filter((n) => n.startsWith("workboard-backup-") && n.endsWith(".json")).sort((a, b) => b.localeCompare(a));
    for (const name of names.slice(keep)) {
      try {
        fs2.unlinkSync(path2.join(dir, name));
      } catch {}
    }
  }
  dumpAll() {
    const tables = ["tasks", "task_sessions", "agent_change_requests", "completion_reports", "task_revisions", "audit_events", "task_tags", "task_tag_links"];
    const out = {};
    for (const table of tables) {
      out[table] = this.all(`SELECT * FROM ${table}`);
    }
    return out;
  }
}
var normalizeStatus = (value) => {
  const s = String(value ?? "");
  if (!TASK_STATUSES.includes(s))
    throw badRequest(`未知任务状态：${s}`);
  return s;
};
var normalizePriority = (value) => {
  const s = String(value ?? "normal");
  return PRIORITIES.includes(s) ? s : "normal";
};
var toArrayOfStrings = (value) => {
  if (value === undefined || value === null)
    return [];
  if (Array.isArray(value))
    return value.map((v) => String(v).trim()).filter(Boolean).map((s) => truncate(s, 40)).slice(0, 16);
  if (typeof value === "string")
    return value.split(/[,，]/).map((s) => s.trim()).filter(Boolean).map((s) => truncate(s, 40)).slice(0, 16);
  return [];
};
var optionalString = (value) => {
  if (value === undefined || value === null)
    return null;
  const s = String(value).trim();
  return s ? truncate(s, 2000) : null;
};
var normalizeProjectOrNull = (value) => {
  const trimmed = String(value ?? "").trim();
  if (!trimmed)
    return null;
  const normalized = trimmed.replace(/\\/g, "/").replace(/\/+$/, "");
  return normalized || null;
};
var normalizeTagName = (value) => {
  const s = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!s)
    throw badRequest("标签名不能为空");
  if (/[,，]/.test(s))
    throw badRequest("标签名不能包含逗号");
  return truncate(s, 40);
};
var sanitizeUpdateChanges = (changes) => {
  const allowed = [
    "title",
    "description",
    "project",
    "priority",
    "status",
    "tags",
    "progress",
    "requirement_url",
    "requirement_doc_url",
    "blocker",
    "todo"
  ];
  const out = {};
  for (const key of allowed) {
    if (changes[key] !== undefined)
      out[key] = changes[key];
  }
  if (Object.keys(out).length === 0)
    throw badRequest("changes 中没有任何允许修改的字段");
  return out;
};

// src/service/main.ts
var port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
var hostToken = process.env.OPENCHAMBER_SERVICE_TOKEN ?? "";
var dataDirEnv = process.env.OPENCHAMBER_SERVICE_DATA_DIR;
var dataDir = dataDirEnv && dataDirEnv.trim() ? dataDirEnv : path3.join(process.cwd(), "workboard-data");
if (!port || !hostToken) {
  console.error("OPENCHAMBER_SERVICE_PORT and OPENCHAMBER_SERVICE_TOKEN are required");
  process.exit(1);
}
var pluginToken = newId() + newId();
var handshakeDir = process.env.OPENCHAMBER_WORKBOARD_HANDSHAKE_DIR ? path3.resolve(process.env.OPENCHAMBER_WORKBOARD_HANDSHAKE_DIR) : path3.join(os.homedir(), ".openchamber-workboard");
var handshakeFile = path3.join(handshakeDir, "handshake.json");
var dbReady = sqliteAvailable();
var db = dbReady ? openDb(dataDir) : null;
var core = db ? new Core(db) : null;
var host = createServiceHost({ env: process.env });
if (core) {
  core.onChange = (notice) => {
    host.emit("change", { ...notice, at: nowIso() }).catch(() => {
      return;
    });
  };
}
var safeEqual = (left, right) => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
var authenticate = (req) => {
  const header = req.headers.authorization ?? "";
  const userHeader = `Bearer ${hostToken}`;
  const agentHeader = `Bearer ${pluginToken}`;
  if (!safeEqual(header, userHeader) && !safeEqual(header, agentHeader))
    return null;
  if (safeEqual(header, userHeader))
    return { role: "user", actor: "user" };
  const sessionId = String(req.headers["x-workboard-session"] ?? "").trim();
  if (!sessionId)
    return null;
  return { role: "agent", actor: `session:${sessionId}` };
};
var json = (res, status, body) => {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(text);
};
var readBody = (req) => new Promise((resolve, reject) => {
  let size = 0;
  let tooLarge = false;
  const chunks = [];
  req.on("data", (chunk) => {
    if (tooLarge)
      return;
    size += chunk.length;
    if (size > 1e6) {
      tooLarge = true;
      reject(new HttpError(413, "TOO_LARGE", "请求体过大"));
      req.resume();
      return;
    }
    chunks.push(chunk);
  });
  req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  req.on("error", reject);
});
var parseJson = (text) => {
  if (!text.trim())
    return {};
  try {
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error;
    return parsed;
  } catch {
    throw badRequest("请求体不是有效 JSON 对象");
  }
};
var requireDb = () => {
  if (!core) {
    throw new HttpError(503, "DB_UNAVAILABLE", "当前运行时没有 node:sqlite，无法提供业务数据。请升级宿主（Node ≥ 22.13 / Electron 同级）。");
  }
  return core;
};
var requireUser = (auth) => {
  if (auth.role !== "user")
    throw forbidden("该操作仅限用户（Agent 通道无权执行）");
};
var requireAgent = (auth) => {
  if (auth.role !== "agent")
    throw forbidden("该接口仅限 Agent 通道调用");
};
var routes = [];
var route = (method, pattern, handler, options) => {
  routes.push({ method, pattern: new RegExp(`^${pattern}$`), handler, role: options?.role });
};
route("GET", "/api/overview", ({ auth }) => {
  requireUser(auth);
  return requireDb().overview();
});
route("GET", "/api/tasks", ({ auth, url }) => {
  requireUser(auth);
  return requireDb().listTasks({
    project: url.searchParams.get("project") || null,
    status: url.searchParams.get("status") ?? undefined,
    q: url.searchParams.get("q") ?? undefined,
    tag: url.searchParams.get("tag") ?? undefined,
    includeDeleted: url.searchParams.get("trash") === "1",
    limit: Number(url.searchParams.get("limit") ?? 200),
    offset: Number(url.searchParams.get("offset") ?? 0)
  });
});
route("POST", "/api/tasks", ({ auth, body }) => {
  requireUser(auth);
  return requireDb().createTask(auth.role, auth.actor, body);
});
route("GET", "/api/tasks/([A-Za-z0-9_-]+)", ({ auth, url }) => {
  requireUser(auth);
  return requireDb().taskDetail(url.pathname.split("/")[3]);
});
route("PATCH", "/api/tasks/([A-Za-z0-9_-]+)", ({ auth, url, body }) => {
  requireUser(auth);
  return requireDb().updateTask(auth.role, auth.actor, url.pathname.split("/")[3], body);
});
route("DELETE", "/api/tasks/([A-Za-z0-9_-]+)", ({ auth, url }) => {
  requireUser(auth);
  requireDb().deleteTask(auth.role, auth.actor, url.pathname.split("/")[3]);
  return { ok: true };
});
route("DELETE", "/api/tasks/([A-Za-z0-9_-]+)/purge", ({ auth, url }) => {
  requireUser(auth);
  requireDb().purgeTask(auth.role, auth.actor, url.pathname.split("/")[3]);
  return { ok: true };
});
route("POST", "/api/tasks/([A-Za-z0-9_-]+)/restore", ({ auth, url }) => {
  requireUser(auth);
  return requireDb().restoreTask(auth.role, auth.actor, url.pathname.split("/")[3]);
});
route("POST", "/api/tasks/([A-Za-z0-9_-]+)/progress", ({ auth, url, body }) => {
  requireUser(auth);
  return requireDb().reportProgress(auth.role, auth.actor, url.pathname.split("/")[3], body);
});
route("POST", "/api/tasks/([A-Za-z0-9_-]+)/completion", ({ auth, url, body }) => {
  requireUser(auth);
  return requireDb().submitCompletion(auth.role, auth.actor, url.pathname.split("/")[3], body);
});
route("POST", "/api/tasks/([A-Za-z0-9_-]+)/sessions", ({ auth, url, body }) => {
  requireUser(auth);
  requireDb().linkSession(auth.role, auth.actor, url.pathname.split("/")[3], String(body.sessionId ?? body.session_id ?? ""), typeof body.title === "string" ? body.title : null, typeof body.directory === "string" ? body.directory : null);
  return { ok: true };
});
route("DELETE", "/api/tasks/([A-Za-z0-9_-]+)/sessions/([A-Za-z0-9_-]+)", ({ auth, url }) => {
  requireUser(auth);
  const parts = url.pathname.split("/");
  requireDb().unlinkSession(auth.role, auth.actor, parts[3], parts[5]);
  return { ok: true };
});
route("GET", "/api/reviews", ({ auth }) => {
  requireUser(auth);
  return { requests: requireDb().listRequests(), reports: requireDb().listReports() };
});
route("POST", "/api/requests/([A-Za-z0-9_-]+)/decision", ({ auth, url, body }) => {
  requireUser(auth);
  const decision = body.decision === "approved" || body.decision === "rejected" ? body.decision : null;
  if (!decision)
    throw badRequest("decision 必须是 approved 或 rejected");
  requireDb().decideRequest(auth.role, auth.actor, url.pathname.split("/")[3], decision, typeof body.note === "string" ? body.note : undefined);
  return { ok: true };
});
route("POST", "/api/reports/([A-Za-z0-9_-]+)/decision", ({ auth, url, body }) => {
  requireUser(auth);
  const decision = body.decision === "approved" || body.decision === "rejected" ? body.decision : null;
  if (!decision)
    throw badRequest("decision 必须是 approved 或 rejected");
  requireDb().decideReport(auth.role, auth.actor, url.pathname.split("/")[3], decision, typeof body.note === "string" ? body.note : undefined);
  return { ok: true };
});
route("GET", "/api/projects", ({ auth }) => {
  requireUser(auth);
  return requireDb().overview().projects;
});
route("GET", "/api/tags", ({ auth }) => {
  requireUser(auth);
  return requireDb().listTags();
});
route("POST", "/api/tags/rename", ({ auth, body }) => {
  requireUser(auth);
  return requireDb().renameTag(auth.role, auth.actor, body);
});
route("POST", "/api/tags/delete", ({ auth, body }) => {
  requireUser(auth);
  return requireDb().deleteTag(auth.role, auth.actor, body);
});
route("GET", "/api/audit", ({ auth, url }) => {
  requireUser(auth);
  return requireDb().listAudit(Number(url.searchParams.get("limit") ?? 100));
});
route("POST", "/api/backups", ({ auth }) => {
  requireUser(auth);
  return requireDb().exportBackup(auth.actor);
});
route("GET", "/api/backups", ({ auth }) => {
  requireUser(auth);
  return requireDb().listBackups();
});
route("POST", "/api/backups/restore", ({ auth, body }) => {
  requireUser(auth);
  return requireDb().restoreBackup(auth.role, auth.actor, String(body.name ?? ""));
});
route("DELETE", "/api/backups/([A-Za-z0-9._-]+)", ({ auth, url }) => {
  requireUser(auth);
  requireDb().deleteBackup(auth.role, auth.actor, url.pathname.split("/")[3]);
  return { ok: true };
});
route("GET", "/agent/tasks", ({ auth, url }) => {
  requireAgent(auth);
  return requireDb().listTasks({
    project: url.searchParams.get("project") || null,
    status: url.searchParams.get("status") ?? undefined,
    q: url.searchParams.get("q") ?? undefined,
    limit: Number(url.searchParams.get("limit") ?? 50)
  });
});
route("GET", "/agent/tasks/([A-Za-z0-9_-]+)", ({ auth, url, req }) => {
  requireAgent(auth);
  const c = requireDb();
  const id = url.pathname.split("/")[3];
  const task = c.getTaskOrThrow(id);
  c.touchSession(task.id, agentSessionId(auth), directoryOf(req));
  return c.taskDetail(id);
});
route("POST", "/agent/tasks/([A-Za-z0-9_-]+)/progress", ({ auth, url, body, req }) => {
  requireAgent(auth);
  const c = requireDb();
  const id = url.pathname.split("/")[3];
  const task = c.getTaskOrThrow(id);
  c.touchSession(task.id, agentSessionId(auth), directoryOf(req));
  return c.reportProgress(auth.role, auth.actor, id, { ...body, session_id: agentSessionId(auth) });
});
route("POST", "/agent/requests/create", ({ auth, body }) => {
  requireAgent(auth);
  return requireDb().requestCreate(auth.role, auth.actor, body);
});
route("POST", "/agent/requests/update", ({ auth, body }) => {
  requireAgent(auth);
  return requireDb().requestUpdate(auth.role, auth.actor, body);
});
route("POST", "/agent/tasks/([A-Za-z0-9_-]+)/completion", ({ auth, url, body, req }) => {
  requireAgent(auth);
  const c = requireDb();
  const id = url.pathname.split("/")[3];
  const task = c.getTaskOrThrow(id);
  c.touchSession(task.id, agentSessionId(auth), directoryOf(req));
  return c.submitCompletion(auth.role, auth.actor, id, { ...body, session_id: agentSessionId(auth) });
});
var agentSessionId = (auth) => auth.actor.replace(/^session:/, "");
var directoryOf = (req) => {
  const value = req.headers["x-workboard-directory"];
  return typeof value === "string" && value.trim() ? value.trim() : null;
};
var server = http.createServer((req, res) => {
  handle(req, res).catch((error) => {
    if (res.headersSent) {
      res.end();
      return;
    }
    if (error instanceof HttpError) {
      json(res, error.status, { error: { code: error.code, message: error.message } });
      return;
    }
    console.error("[workboard] unhandled:", error);
    json(res, 500, { error: { code: "INTERNAL", message: "服务内部错误" } });
  });
});
var handle = async (req, res) => {
  const auth = authenticate(req);
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const method = (req.method ?? "GET").toUpperCase();
  if (url.pathname === "/health") {
    if (!auth) {
      json(res, 401, { error: { code: "UNAUTHORIZED", message: "missing token" } });
      return;
    }
    json(res, 200, {
      ok: true,
      db: dbReady ? "sqlite" : "unavailable",
      pluginChannel: "handshake-v1",
      startedAt
    });
    return;
  }
  if (!auth) {
    json(res, 401, { error: { code: "UNAUTHORIZED", message: "missing or invalid token" } });
    return;
  }
  if (url.pathname === SESSION_EVENTS_PATH && method === "POST") {
    requireUser(auth);
    const body = await readBody(req);
    const request = readSessionEventRequest(body);
    if (!request) {
      json(res, 400, { ok: false, error: "not a session event" });
      return;
    }
    const event = request.event;
    if (core && isGuestSessionEventType(event.type)) {
      const content = request.content ?? null;
      core.onSessionEvent({
        type: event.type,
        sessionId: event.session.id,
        directory: event.project?.directory ?? null,
        title: sessionTitleOf(event.type, content)
      });
    }
    json(res, 200, { ok: true });
    return;
  }
  if (url.pathname === "/schedule" && method === "POST") {
    requireUser(auth);
    const body = await readBody(req);
    const run = readServiceScheduleRequest(body);
    if (!run) {
      json(res, 400, { error: "not a scheduled run" });
      return;
    }
    if (run.id === "daily-backup" && core)
      core.exportBackup("schedule");
    json(res, 200, { ok: true });
    return;
  }
  for (const entry of routes) {
    if (entry.method !== method)
      continue;
    const match = url.pathname.match(entry.pattern);
    if (!match)
      continue;
    const body = method === "GET" || method === "DELETE" ? {} : parseJson(await readBody(req));
    const result = await entry.handler({ auth, url, body, req });
    json(res, 200, result ?? { ok: true });
    return;
  }
  json(res, 404, { error: { code: "NOT_FOUND", message: notFound("接口不存在").message } });
};
var sessionTitleOf = (type, content) => {
  if (!content || typeof content !== "object")
    return null;
  const c = content;
  if (c.sessionTitle && typeof c.sessionTitle === "string")
    return c.sessionTitle;
  return null;
};
var startedAt = nowIso();
var writeHandshake = () => {
  fs3.mkdirSync(handshakeDir, { recursive: true, mode: 448 });
  const payload = { v: 1, port, token: pluginToken, pid: process.pid, startedAt };
  const tmp = `${handshakeFile}.tmp`;
  fs3.writeFileSync(tmp, JSON.stringify(payload), { encoding: "utf8", mode: 384 });
  fs3.renameSync(tmp, handshakeFile);
};
var removeHandshake = () => {
  try {
    const current = JSON.parse(fs3.readFileSync(handshakeFile, "utf8"));
    if (current.pid !== process.pid || current.token !== pluginToken)
      return;
    fs3.unlinkSync(handshakeFile);
  } catch {}
};
server.listen(port, "127.0.0.1", () => {
  writeHandshake();
  console.error(`[workboard] service listening on 127.0.0.1:${port}, data=${dataDir}, db=${dbReady ? "sqlite" : "unavailable"}`);
});
var shuttingDown = false;
var shutdown = (signal) => {
  if (shuttingDown)
    return;
  shuttingDown = true;
  removeHandshake();
  console.error(`[workboard] ${signal}, shutting down`);
  server.close(() => {
    try {
      db?.close();
    } catch {}
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("exit", removeHandshake);
