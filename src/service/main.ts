/**
 * Agent WorkBoard Service 入口。
 *
 * 运行环境（由 OpenChamber 宿主注入）：
 * - OPENCHAMBER_SERVICE_PORT / OPENCHAMBER_SERVICE_TOKEN：宿主代理通道（Panel 使用）。
 * - OPENCHAMBER_SERVICE_DATA_DIR：扩展专属数据目录（SQLite + 备份）。
 * - OPENCHAMBER_HOST_CALLBACK_URL：宿主回调（emit 面板刷新事件）。
 *
 * 身份通道：
 * - Bearer <OPENCHAMBER_SERVICE_TOKEN> → role=user（宿主代理，Panel 的所有操作）。
 * - Bearer <pluginToken>（握手文件中的独立令牌）→ role=agent（OpenCode Plugin）。
 *   Plugin 与 Service 之间没有官方 SDK 通道，P0 采用本机握手文件
 *   ~/.openchamber-workboard/handshake.json（端口 + 独立令牌），见 README 的架构说明。
 */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServiceHost, readServiceScheduleRequest, SESSION_EVENTS_PATH, readSessionEventRequest, isGuestSessionEventType } from '@openchamber/sdk';
import { openDb, sqliteAvailable } from './db.ts';
import { Core, type Role } from './core.ts';
import { badRequest, forbidden, newId, notFound, nowIso, HttpError } from './util.ts';

const port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
const hostToken = process.env.OPENCHAMBER_SERVICE_TOKEN ?? '';
const dataDirEnv = process.env.OPENCHAMBER_SERVICE_DATA_DIR;
const dataDir = dataDirEnv && dataDirEnv.trim() ? dataDirEnv : path.join(process.cwd(), 'workboard-data');

if (!port || !hostToken) {
  console.error('OPENCHAMBER_SERVICE_PORT and OPENCHAMBER_SERVICE_TOKEN are required');
  process.exit(1);
}

const pluginToken = newId() + newId();
const handshakeDir = process.env.OPENCHAMBER_WORKBOARD_HANDSHAKE_DIR
  ? path.resolve(process.env.OPENCHAMBER_WORKBOARD_HANDSHAKE_DIR)
  : path.join(os.homedir(), '.openchamber-workboard');
const handshakeFile = path.join(handshakeDir, 'handshake.json');

const dbReady = sqliteAvailable();
const db = dbReady ? openDb(dataDir) : null;
const core = db ? new Core(db) : null;

const host = createServiceHost({ env: process.env });
if (core) {
  core.onChange = (notice) => {
    void host.emit('change', { ...notice, at: nowIso() }).catch(() => undefined);
  };
}

type Auth = { role: Role; actor: string };

const safeEqual = (left: string, right: string): boolean => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const authenticate = (req: http.IncomingMessage): Auth | null => {
  const header = req.headers.authorization ?? '';
  const userHeader = `Bearer ${hostToken}`;
  const agentHeader = `Bearer ${pluginToken}`;
  if (!safeEqual(header, userHeader) && !safeEqual(header, agentHeader)) return null;
  if (safeEqual(header, userHeader)) return { role: 'user', actor: 'user' };
  const sessionId = String(req.headers['x-workboard-session'] ?? '').trim();
  if (!sessionId) return null; // Agent 请求必须带可信运行上下文注入的 Session 身份
  return { role: 'agent', actor: `session:${sessionId}` };
};

const json = (res: http.ServerResponse, status: number, body: unknown): void => {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(text);
};

const readBody = (req: http.IncomingMessage): Promise<string> => new Promise((resolve, reject) => {
  let size = 0;
  let tooLarge = false;
  const chunks: Buffer[] = [];
  req.on('data', (chunk: Buffer) => {
    if (tooLarge) return;
    size += chunk.length;
    if (size > 1_000_000) {
      tooLarge = true;
      reject(new HttpError(413, 'TOO_LARGE', '请求体过大'));
      req.resume();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});

const parseJson = (text: string): Record<string, unknown> => {
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw badRequest('请求体不是有效 JSON 对象');
  }
};

type Handler = (ctx: { auth: Auth; url: URL; body: Record<string, unknown>; req: http.IncomingMessage }) => unknown | Promise<unknown>;

const requireDb = (): Core => {
  if (!core) {
    throw new HttpError(503, 'DB_UNAVAILABLE', '当前运行时没有 node:sqlite，无法提供业务数据。请升级宿主（Node ≥ 22.13 / Electron 同级）。');
  }
  return core;
};

const requireUser = (auth: Auth): void => {
  if (auth.role !== 'user') throw forbidden('该操作仅限用户（Agent 通道无权执行）');
};

const requireAgent = (auth: Auth): void => {
  if (auth.role !== 'agent') throw forbidden('该接口仅限 Agent 通道调用');
};

// ---------- 路由表 ----------

const routes: { method: string; pattern: RegExp; role?: Role; handler: Handler }[] = [];

const route = (method: string, pattern: string, handler: Handler, options?: { role?: Role }): void => {
  routes.push({ method, pattern: new RegExp(`^${pattern}$`), handler, role: options?.role });
};

// —— 用户 API（Panel 经宿主代理访问） ——
route('GET', '/api/overview', ({ auth }) => { requireUser(auth); return requireDb().overview(); });
route('GET', '/api/tasks', ({ auth, url }) => {
  requireUser(auth);
  return requireDb().listTasks({
    project: url.searchParams.get('project') || null,
    status: url.searchParams.get('status') ?? undefined,
    q: url.searchParams.get('q') ?? undefined,
    tag: url.searchParams.get('tag') ?? undefined,
    includeDeleted: url.searchParams.get('trash') === '1',
    limit: Number(url.searchParams.get('limit') ?? 200),
    offset: Number(url.searchParams.get('offset') ?? 0),
  });
});
route('POST', '/api/tasks', ({ auth, body }) => { requireUser(auth); return requireDb().createTask(auth.role, auth.actor, body); });
route('GET', '/api/tasks/([A-Za-z0-9_-]+)', ({ auth, url }) => {
  requireUser(auth);
  return requireDb().taskDetail(url.pathname.split('/')[3]);
});
route('PATCH', '/api/tasks/([A-Za-z0-9_-]+)', ({ auth, url, body }) => {
  requireUser(auth);
  return requireDb().updateTask(auth.role, auth.actor, url.pathname.split('/')[3], body);
});
route('DELETE', '/api/tasks/([A-Za-z0-9_-]+)', ({ auth, url }) => {
  requireUser(auth);
  requireDb().deleteTask(auth.role, auth.actor, url.pathname.split('/')[3]);
  return { ok: true };
});
route('DELETE', '/api/tasks/([A-Za-z0-9_-]+)/purge', ({ auth, url }) => {
  requireUser(auth);
  requireDb().purgeTask(auth.role, auth.actor, url.pathname.split('/')[3]);
  return { ok: true };
});
route('POST', '/api/tasks/([A-Za-z0-9_-]+)/restore', ({ auth, url }) => {
  requireUser(auth);
  return requireDb().restoreTask(auth.role, auth.actor, url.pathname.split('/')[3]);
});
route('POST', '/api/tasks/([A-Za-z0-9_-]+)/progress', ({ auth, url, body }) => {
  requireUser(auth);
  return requireDb().reportProgress(auth.role, auth.actor, url.pathname.split('/')[3], body);
});
route('POST', '/api/tasks/([A-Za-z0-9_-]+)/completion', ({ auth, url, body }) => {
  requireUser(auth);
  return requireDb().submitCompletion(auth.role, auth.actor, url.pathname.split('/')[3], body);
});
route('POST', '/api/tasks/([A-Za-z0-9_-]+)/sessions', ({ auth, url, body }) => {
  requireUser(auth);
  requireDb().linkSession(
    auth.role, auth.actor, url.pathname.split('/')[3],
    String(body.sessionId ?? body.session_id ?? ''),
    typeof body.title === 'string' ? body.title : null,
    typeof body.directory === 'string' ? body.directory : null,
  );
  return { ok: true };
});
route('DELETE', '/api/tasks/([A-Za-z0-9_-]+)/sessions/([A-Za-z0-9_-]+)', ({ auth, url }) => {
  requireUser(auth);
  const parts = url.pathname.split('/');
  requireDb().unlinkSession(auth.role, auth.actor, parts[3], parts[5]);
  return { ok: true };
});
route('GET', '/api/reviews', ({ auth }) => {
  requireUser(auth);
  return { requests: requireDb().listRequests(), reports: requireDb().listReports() };
});
route('POST', '/api/requests/([A-Za-z0-9_-]+)/decision', ({ auth, url, body }) => {
  requireUser(auth);
  const decision = body.decision === 'approved' || body.decision === 'rejected' ? body.decision : null;
  if (!decision) throw badRequest('decision 必须是 approved 或 rejected');
  requireDb().decideRequest(auth.role, auth.actor, url.pathname.split('/')[3], decision, typeof body.note === 'string' ? body.note : undefined);
  return { ok: true };
});
route('POST', '/api/reports/([A-Za-z0-9_-]+)/decision', ({ auth, url, body }) => {
  requireUser(auth);
  const decision = body.decision === 'approved' || body.decision === 'rejected' ? body.decision : null;
  if (!decision) throw badRequest('decision 必须是 approved 或 rejected');
  requireDb().decideReport(auth.role, auth.actor, url.pathname.split('/')[3], decision, typeof body.note === 'string' ? body.note : undefined);
  return { ok: true };
});
route('GET', '/api/projects', ({ auth }) => {
  requireUser(auth);
  return requireDb().overview().projects;
});
route('GET', '/api/tags', ({ auth }) => {
  requireUser(auth);
  return requireDb().listTags();
});
route('POST', '/api/tags/rename', ({ auth, body }) => {
  requireUser(auth);
  return requireDb().renameTag(auth.role, auth.actor, body);
});
route('POST', '/api/tags/delete', ({ auth, body }) => {
  requireUser(auth);
  return requireDb().deleteTag(auth.role, auth.actor, body);
});
route('GET', '/api/audit', ({ auth, url }) => {
  requireUser(auth);
  return requireDb().listAudit(Number(url.searchParams.get('limit') ?? 100));
});
route('POST', '/api/backups', ({ auth }) => {
  requireUser(auth);
  return requireDb().exportBackup(auth.actor);
});
route('GET', '/api/backups', ({ auth }) => {
  requireUser(auth);
  return requireDb().listBackups();
});
route('POST', '/api/backups/restore', ({ auth, body }) => {
  requireUser(auth);
  return requireDb().restoreBackup(auth.role, auth.actor, String(body.name ?? ''));
});
route('DELETE', '/api/backups/([A-Za-z0-9._-]+)', ({ auth, url }) => {
  requireUser(auth);
  requireDb().deleteBackup(auth.role, auth.actor, url.pathname.split('/')[3]);
  return { ok: true };
});

// —— Agent API（OpenCode Plugin 使用握手令牌） ——
route('GET', '/agent/tasks', ({ auth, url }) => {
  requireAgent(auth);
  return requireDb().listTasks({
    project: url.searchParams.get('project') || null,
    status: url.searchParams.get('status') ?? undefined,
    q: url.searchParams.get('q') ?? undefined,
    limit: Number(url.searchParams.get('limit') ?? 50),
  });
});
route('GET', '/agent/tasks/([A-Za-z0-9_-]+)', ({ auth, url, req }) => {
  requireAgent(auth);
  const c = requireDb();
  const id = url.pathname.split('/')[3];
  const task = c.getTaskOrThrow(id);
  c.touchSession(task.id, agentSessionId(auth), directoryOf(req));
  return c.taskDetail(id);
});
route('POST', '/agent/tasks/([A-Za-z0-9_-]+)/progress', ({ auth, url, body, req }) => {
  requireAgent(auth);
  const c = requireDb();
  const id = url.pathname.split('/')[3];
  const task = c.getTaskOrThrow(id);
  c.touchSession(task.id, agentSessionId(auth), directoryOf(req));
  return c.reportProgress(auth.role, auth.actor, id, { ...body, session_id: agentSessionId(auth) });
});
route('POST', '/agent/requests/create', ({ auth, body }) => {
  requireAgent(auth);
  return requireDb().requestCreate(auth.role, auth.actor, body);
});
route('POST', '/agent/requests/update', ({ auth, body }) => {
  requireAgent(auth);
  return requireDb().requestUpdate(auth.role, auth.actor, body);
});
route('POST', '/agent/tasks/([A-Za-z0-9_-]+)/completion', ({ auth, url, body, req }) => {
  requireAgent(auth);
  const c = requireDb();
  const id = url.pathname.split('/')[3];
  const task = c.getTaskOrThrow(id);
  c.touchSession(task.id, agentSessionId(auth), directoryOf(req));
  return c.submitCompletion(auth.role, auth.actor, id, { ...body, session_id: agentSessionId(auth) });
});

const agentSessionId = (auth: Auth): string => auth.actor.replace(/^session:/, '');
const directoryOf = (req: http.IncomingMessage): string | null => {
  const value = req.headers['x-workboard-directory'];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
};

// ---------- 处理请求 ----------

const server = http.createServer((req, res) => {
  handle(req, res).catch((error: unknown) => {
    if (res.headersSent) { res.end(); return; }
    if (error instanceof HttpError) { json(res, error.status, { error: { code: error.code, message: error.message } }); return; }
    console.error('[workboard] unhandled:', error);
    json(res, 500, { error: { code: 'INTERNAL', message: '服务内部错误' } });
  });
});

const handle = async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
  const auth = authenticate(req);
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const method = (req.method ?? 'GET').toUpperCase();

  // 健康检查：宿主轮询。按契约同样要求 Bearer。
  if (url.pathname === '/health') {
    if (!auth) { json(res, 401, { error: { code: 'UNAUTHORIZED', message: 'missing token' } }); return; }
    json(res, 200, {
      ok: true,
      db: dbReady ? 'sqlite' : 'unavailable',
      pluginChannel: 'handshake-v1',
      startedAt: startedAt,
    });
    return;
  }

  if (!auth) { json(res, 401, { error: { code: 'UNAUTHORIZED', message: 'missing or invalid token' } }); return; }

  // 宿主推送的 Session 生命周期事件（更新会话标题与活跃时间）。
  if (url.pathname === SESSION_EVENTS_PATH && method === 'POST') {
    requireUser(auth);
    const body = await readBody(req);
    const request = readSessionEventRequest(body);
    if (!request) { json(res, 400, { ok: false, error: 'not a session event' }); return; }
    const event = request.event;
    if (core && isGuestSessionEventType(event.type)) {
      const content = request.content ?? null;
      core.onSessionEvent({
        type: event.type,
        sessionId: event.session.id,
        directory: event.project?.directory ?? null,
        title: sessionTitleOf(event.type, content),
      });
    }
    json(res, 200, { ok: true });
    return;
  }

  // 宿主定时任务：每日备份。
  if (url.pathname === '/schedule' && method === 'POST') {
    requireUser(auth);
    const body = await readBody(req);
    const run = readServiceScheduleRequest(body);
    if (!run) { json(res, 400, { error: 'not a scheduled run' }); return; }
    if (run.id === 'daily-backup' && core) core.exportBackup('schedule');
    json(res, 200, { ok: true });
    return;
  }

  for (const entry of routes) {
    if (entry.method !== method) continue;
    const match = url.pathname.match(entry.pattern);
    if (!match) continue;
    const body = method === 'GET' || method === 'DELETE' ? {} : parseJson(await readBody(req));
    const result = await entry.handler({ auth, url, body, req });
    json(res, 200, result ?? { ok: true });
    return;
  }

  json(res, 404, { error: { code: 'NOT_FOUND', message: notFound('接口不存在').message } });
};

const sessionTitleOf = (type: string, content: unknown): string | null => {
  if (!content || typeof content !== 'object') return null;
  const c = content as Record<string, unknown>;
  if (c.sessionTitle && typeof c.sessionTitle === 'string') return c.sessionTitle;
  return null;
};

// ---------- 启动 ----------

const startedAt = nowIso();

const writeHandshake = (): void => {
  fs.mkdirSync(handshakeDir, { recursive: true, mode: 0o700 });
  const payload = { v: 1, port, token: pluginToken, pid: process.pid, startedAt };
  const tmp = `${handshakeFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, handshakeFile);
};

const removeHandshake = (): void => {
  try {
    const current = JSON.parse(fs.readFileSync(handshakeFile, 'utf8')) as { pid?: number; token?: string };
    // 只删除自己写的握手，避免多实例退出时删掉另一个实例的文件。
    if (current.pid !== process.pid || current.token !== pluginToken) return;
    fs.unlinkSync(handshakeFile);
  } catch { /* 忽略 */ }
};

server.listen(port, '127.0.0.1', () => {
  writeHandshake();
  console.error(`[workboard] service listening on 127.0.0.1:${port}, data=${dataDir}, db=${dbReady ? 'sqlite' : 'unavailable'}`);
});

let shuttingDown = false;
const shutdown = (signal: string): void => {
  if (shuttingDown) return;
  shuttingDown = true;
  removeHandshake();
  console.error(`[workboard] ${signal}, shutting down`);
  server.close(() => {
    try { db?.close(); } catch { /* 忽略 */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('exit', removeHandshake);
