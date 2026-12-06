/**
 * WorkBoard 面板预览服务器（假宿主）。
 * 加载真实的 package/panel/index.html + main.js，用 iframe 宿主协议注入仿真数据，
 * 用于在浏览器里逐页检查排版（不依赖 OpenChamber 宿主）。
 *
 * 用法：node scripts/preview-server.mjs [port]
 * 打开 http://127.0.0.1:<port>/harness.html          （浅色）
 *      http://127.0.0.1:<port>/harness.html?theme=dark （深色）
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[2] ?? 48555);
const PANEL_DIR = path.resolve(here, '..', 'package', 'panel');
const CHANNEL = 'openchamber.sdk';
const V = 1;

// ---------- 主题令牌（模拟 OpenChamber 的 ready 推送） ----------
const LIGHT = {
  background: '#f7f8fa', elevated: '#ffffff', foreground: '#1f2733', muted: '#6b7484',
  subtle: '#eef0f4', border: '#e2e6ee', hover: '#eef1f6', selection: '#dce8f8', focus: '#3b6fd4',
  primary: '#3b82f6', mutedSurface: '#f2f4f7', elevatedForeground: '#1f2733', active: '#e8ecf3',
  selectionForeground: '#1f2733', primaryForeground: '#ffffff', primaryText: '#2f6fe0',
  successText: '#1f7a45', warningText: '#a16207', errorText: '#c03434', infoText: '#3672d9',
  success: '#22a06b', warning: '#e6a23c', error: '#d04545', info: '#3672d9',
  font: 'system-ui, -apple-system, "Segoe UI", sans-serif', mono: 'ui-monospace, "Cascadia Mono", monospace',
  radius: '10px', fontSize: '14px',
};
const DARK = {
  background: '#14181f', elevated: '#1d232d', foreground: '#e7ecf3', muted: '#8b95a5',
  subtle: '#1a1f27', border: '#2c3440', hover: '#232b36', selection: '#26425f', focus: '#5c8dd6',
  primary: '#4a83e6', mutedSurface: '#1a2028', elevatedForeground: '#e7ecf3', active: '#263041',
  selectionForeground: '#e7ecf3', primaryForeground: '#0c1220', primaryText: '#7aa8f0',
  successText: '#4cc38a', warningText: '#d9a441', errorText: '#e5726f', infoText: '#6f9fdd',
  success: '#2f9e63', warning: '#b8860b', error: '#d04545', info: '#3672d9',
  font: 'system-ui, -apple-system, "Segoe UI", sans-serif', mono: 'ui-monospace, "Cascadia Mono", monospace',
  radius: '10px', fontSize: '14px',
};

// ---------- 仿真数据 ----------
const now = Date.now();
const iso = (minutesAgo) => new Date(now - minutesAgo * 60000).toISOString();

// ---------- 宿主项目与会话（面板通过 workspace 订阅获取） ----------
const HOST_PROJECTS = [
  { id: 'p-demo', name: 'demo', directory: 'D:/Project/demo' },
  { id: 'p-wb', name: 'agent-workboard', directory: 'D:/Project/agent-workboard' },
];

const hostSession = (over) => ({
  id: 'ses_preview', title: '未命名会话', projectId: 'p-demo', directory: 'D:/Project/demo',
  parentId: null, createdAt: now - 3600000, updatedAt: now - 60000, archivedAt: null,
  worktree: null, activity: 'idle', outcome: null, items: [], ...over,
});

const HOST_SESSIONS = {
  'p-demo': [
    hostSession({ id: 'ses_link_001', title: '实现登录页的会话', activity: 'running', updatedAt: now - 3 * 60000 }),
    hostSession({ id: 'ses_demo_002', title: '看板拖拽优化', updatedAt: now - 120 * 60000 }),
    hostSession({ id: 'ses_demo_003', title: '', archivedAt: now - 3 * 86400000, updatedAt: now - 4 * 86400000 }),
    hostSession({
      id: 'ses_demo_004', title: '暗黑模式适配', updatedAt: now - 30 * 60000,
      worktree: { directory: 'D:/Project/demo-wt', name: 'demo-wt', branch: 'feat/dark', status: 'ready' },
    }),
    hostSession({ id: 'ses_demo_005', title: '登录页表单校验、错误提示与会话保持的完整改造（超长标题）', updatedAt: now - 300 * 60000 }),
  ],
  'p-wb': [
    hostSession({
      id: 'ses_wb_001', title: 'SQLite 锁排查', activity: 'waiting-question',
      projectId: 'p-wb', directory: 'D:/Project/agent-workboard', updatedAt: now - 8 * 60000,
    }),
    hostSession({
      id: 'ses_wb_002', title: 'WorkBoard 面板重构', projectId: 'p-wb',
      directory: 'D:/Project/agent-workboard', updatedAt: now - 1440 * 60000,
    }),
  ],
};

const sessionRow = (taskKey, over) => ({
  id: `s-${taskKey}-${over.session_id}`, task_id: `id_${taskKey}`, session_title: null,
  directory: null, state: 'active', linked_at: iso(200), last_seen_at: iso(3), unlinked_at: null, ...over,
});

const TASK_SESSIONS = {
  'WB-0001': [
    sessionRow('WB-0001', { session_id: 'ses_link_001', session_title: '实现登录页的会话', directory: 'D:/Project/demo', last_seen_at: iso(3) }),
    sessionRow('WB-0001', { session_id: 'ses_MANUAL_9f2k', state: 'unlinked', linked_at: iso(500), last_seen_at: null, unlinked_at: iso(120) }),
  ],
  'WB-0003': [
    sessionRow('WB-0003', { session_id: 'ses_wb_001', session_title: 'SQLite 锁排查', directory: 'D:/Project/agent-workboard', last_seen_at: iso(8) }),
  ],
};

const task = (over) => ({
  id: `id_${over.task_key}`, original_title: over.title, original_description: over.description,
  priority: 'normal', created_by: 'user', deleted_at: null,
  created_at: iso(600), updated_at: iso(over.updatedMin ?? 30),
  ...over,
});

const completedHistory = Array.from({ length: 120 }, (_, i) => task({
  task_key: `WB-${String(1001 + i)}`,
  title: `历史完成任务 ${i + 1}`,
  description: '',
  project: 'D:/Project/demo',
  status: 'completed',
  progress: 100,
  version: 1,
  updatedMin: 400 + i,
}));

const tasks = [
  task({ task_key: 'WB-0001', title: '实现登录页（修订）：支持账号密码与扫码双通道', description: '表单校验、错误提示、会话保持；扫码登录走企业微信。', project: 'D:/Project/demo', status: 'in_progress', progress: 65, version: 4, updatedMin: 12, todo: '补充扫码登录的异常提示\n与产品确认二维码过期后的跳转' }),
  task({ task_key: 'WB-0002', title: '补充暗黑模式', description: '登录页适配深色主题，保持对比度 4.5:1。', project: 'D:/Project/demo', status: 'pending', progress: 0, version: 1, updatedMin: 90 }),
  task({ task_key: 'WB-0003', title: '修复 Windows 多进程 SQLite 锁等待超时', description: 'busy_timeout 5s 下偶发 SQLITE_BUSY，需要实测复现并调整重试策略，可能还要把写事务改短。', project: 'D:/Project/agent-workboard', status: 'blocked', progress: 30, version: 7, priority: 'urgent', updatedMin: 5 }),
  task({ task_key: 'WB-0004', title: '部署文档评审', description: '', project: 'D:/Project/docs', status: 'pending_review', progress: 100, version: 3, updatedMin: 25 }),
  task({ task_key: 'WB-0005', title: '季度数据归档脚本', description: '旧任务数据归档到冷表。', project: 'D:/Project/demo', status: 'completed', progress: 100, version: 9, updatedMin: 300 }),
  task({ task_key: 'WB-0006', title: '通知渠道调研', description: '评估邮件/短信/IM 三个渠道的成本。', project: null, status: 'cancelled', progress: 0, version: 2, updatedMin: 720 }),
  task({ task_key: 'WB-0007', title: '看板拖拽体验优化', description: '拖动反馈、目标列高亮、移动端长按替代。', project: 'D:/Project/agent-workboard', status: 'pending', progress: 0, version: 1, updatedMin: 8 }),
  task({ task_key: 'WB-0009', title: '跨项目会话验证', description: '任务项目未在 OpenChamber 打开时的提示与禁用态。', project: 'D:/Project/unopened', status: 'pending', progress: 0, version: 1, updatedMin: 60 }),
  task({ task_key: 'WB-0008', title: '回收站样式微调', description: '', project: 'D:/Project/docs', status: 'cancelled', progress: 10, version: 2, updatedMin: 1500, deleted_at: iso(400) }),
  ...completedHistory,
];

const pageTasks = (query) => {
  let rows = query && query.trash === '1'
    ? tasks.filter((row) => row.deleted_at)
    : tasks.filter((row) => !row.deleted_at);
  if (query && query.status && query.status !== 'all') rows = rows.filter((row) => row.status === query.status);
  const offset = Number(query && query.offset) || 0;
  const limit = Number(query && query.limit) || 200;
  return rows.slice(offset, offset + limit);
};

const detail = (key) => {
  const t = tasks.find((row) => row.task_key === key);
  return {
    task: t, tags: ['前端', 'P0'],
    sessions: TASK_SESSIONS[key] ?? [],
    revisions: [
      { id: 'r3', version: 4, created_by: 'agent:ses_…', reason: '批准 Agent 修改申请', created_at: iso(30) },
      { id: 'r2', version: 3, created_by: 'user', reason: '用户修改任务', created_at: iso(120) },
      { id: 'r1', version: 1, created_by: 'user', reason: '创建任务', created_at: iso(600) },
    ],
    reports: [
      { id: 'rp1', task_id: t.id, summary: '部署文档已完成，含回滚方案。', status: 'pending', submitted_by: 'session:ses_…', status_before: 'in_progress', expected_version: 2, created_at: iso(25), decided_at: null, decided_note: null, task_key: t.task_key, task_title: t.title },
    ],
    pending_requests: [],
  };
};

const reviews = {
  requests: [
    { id: 'cr1', kind: 'create', task_id: null, payload: JSON.stringify({ title: '新增回滚演练脚本', description: '文档配套演练脚本，覆盖单机与集群两种部署。', project: 'D:/Project/docs', priority: 'high', tags: ['运维'] }), reason: '用户提到上线前要演练一次', status: 'pending', requested_by: 'session:ses_dba4…', created_at: iso(15), task_key: null, task_title: null },
    { id: 'cr2', kind: 'update', task_id: 'id_WB-0002', payload: JSON.stringify({ task_id: 'id_WB-0002', task_key: 'WB-0002', expected_version: 1, changes: { priority: 'urgent', status: 'in_progress' } }), reason: '用户在会话中要求加急', status: 'pending', requested_by: 'session:ses_bba1…', created_at: iso(40), task_key: 'WB-0002', task_title: '补充暗黑模式' },
    { id: 'cr0', kind: 'create', task_id: null, payload: JSON.stringify({ title: '无效需求示例' }), reason: null, status: 'rejected', requested_by: 'session:ses_…', created_at: iso(300), decided_at: iso(280), decided_note: '不需要', task_key: null, task_title: null },
  ],
  reports: [
    { id: 'rp1', task_id: 'id_WB-0004', summary: '部署文档评审完成：两处命令笔误已修正，回滚方案补齐了数据库步骤。', status: 'pending', submitted_by: 'session:ses_ccc2…', status_before: 'in_progress', expected_version: 2, created_at: iso(25), decided_at: null, decided_note: null, task_key: 'WB-0004', task_title: '部署文档评审' },
    { id: 'rp0', task_id: 'id_WB-0005', summary: '归档脚本完成。', status: 'approved', submitted_by: 'session:ses_aaa9…', status_before: 'in_progress', expected_version: 8, created_at: iso(400), decided_at: iso(390), decided_note: null, task_key: 'WB-0005', task_title: '季度数据归档脚本' },
  ],
};

const counts = {};
for (const row of tasks) if (!row.deleted_at) counts[row.status] = (counts[row.status] ?? 0) + 1;
const trashedCount = tasks.filter((row) => row.deleted_at).length;

const overview = {
  counts,
  pendingRequests: 2, pendingReports: 1, trashed: trashedCount,
  projects: [{ project: 'D:/Project/demo', n: 3 }, { project: 'D:/Project/agent-workboard', n: 2 }, { project: 'D:/Project/docs', n: 2 }],
  activeSessions: [
    { task_key: 'WB-0001', task_title: '实现登录页（修订）', session_id: 'ses_dba4085bbffevXwYHZ3Q1yIZ7z', session_title: '实现登录页的会话', directory: 'D:/Project/demo', last_seen_at: iso(3) },
    { task_key: 'WB-0003', task_title: '修复 Windows 多进程…', session_id: 'ses_ccc2091123', session_title: 'SQLite 锁排查', directory: 'D:/Project/agent-workboard', last_seen_at: iso(8) },
  ],
};

const backups = [
  { name: 'workboard-backup-2026-12-05T02-59-59-122Z.json', size: 84210, mtime: iso(500) },
  { name: 'workboard-backup-2026-12-04T02-59-58-990Z.json', size: 79201, mtime: iso(1940) },
];

// ---------- 假宿主路由 ----------
const fixture = (method, callPath, query) => {
  if (callPath === '/health') return { db: 'sqlite', pluginChannel: 'handshake-v1', startedAt: iso(600) };
  if (callPath === '/api/overview') return overview;
  if (callPath === '/api/tasks') {
    return pageTasks(query);
  }
  const detailMatch = callPath.match(/^\/api\/tasks\/(.+)$/);
  if (detailMatch) return detail(detailMatch[1].startsWith('id_') ? detailMatch[1].slice(3) : detailMatch[1]);
  if (callPath === '/api/reviews') return reviews;
  if (callPath === '/api/backups') return backups;
  if (callPath === '/api/tags') return [];
  return { ok: true };
};

// ---------- harness 页面 ----------
const harnessHtml = (dark) => `<!doctype html>
<html><head><meta charset="utf-8"><title>WorkBoard 预览架</title>
<style>html,body{margin:0;height:100%;background:#e8ebf0}#frame{width:100%;height:100%;border:none}</style>
</head><body>
<iframe id="frame" src="/index.html"></iframe>
<script>
const FIX = ${JSON.stringify({
  health: fixture('GET', '/health'),
  overview,
  tasks: tasks.filter((t) => !t.deleted_at),
  trash: tasks.filter((t) => t.deleted_at),
  reviews, backups,
  detailBase: Object.fromEntries(tasks.filter((t) => !t.deleted_at).map((t) => {
    const { sessions, ...rest } = detail(t.task_key);
    return [t.id, rest];
  })),
  taskSessions: Object.fromEntries(tasks.filter((t) => !t.deleted_at).map((t) => [t.id, detail(t.task_key).sessions])),
  hostProjects: HOST_PROJECTS,
  hostSessions: HOST_SESSIONS,
})};
const detailFor = (id) => {
  const base = FIX.detailBase[id] ?? FIX.detailBase['id_' + id];
  if (!base) return { ok: true };
  const taskSessions = FIX.taskSessions[id] ?? FIX.taskSessions['id_' + id] ?? [];
  return { ...base, sessions: taskSessions };
};
const taskPage = (q) => {
  let rows = q && q.trash === '1' ? FIX.trash : FIX.tasks;
  if (q && q.status && q.status !== 'all') rows = rows.filter((row) => row.status === q.status);
  const offset = Number(q && q.offset) || 0;
  const limit = Number(q && q.limit) || 200;
  return rows.slice(offset, offset + limit);
};
const FIXTURE = (method, p, q, rawBody) => {
  if (p === '/health') return FIX.health;
  if (p === '/api/overview') return FIX.overview;
  if (p === '/api/tasks') return taskPage(q);
  if (p === '/api/reviews') return FIX.reviews;
  if (p === '/api/backups') return FIX.backups;
  if (p === '/api/tags') return [];
  const sessionsMatch = p.match(/^\\/api\\/tasks\\/([^/]+)\\/sessions(?:\\/([^/]+))?$/);
  if (sessionsMatch) {
    const taskId = sessionsMatch[1];
    const targetSession = sessionsMatch[2] ? decodeURIComponent(sessionsMatch[2]) : null;
    if (method === 'POST' && !targetSession) {
      const data = rawBody ? JSON.parse(rawBody) : {};
      const sessionId = data.sessionId ?? data.session_id ?? '';
      const row = {
        id: 's-' + taskId + '-' + sessionId, task_id: taskId, session_id: sessionId,
        session_title: data.title ?? null, directory: data.directory ?? null,
        state: 'active', linked_at: new Date().toISOString(), last_seen_at: null, unlinked_at: null,
      };
      FIX.taskSessions[taskId] = [row, ...(FIX.taskSessions[taskId] ?? []).filter((r) => r.session_id !== sessionId)];
      return { ok: true };
    }
    if (method === 'DELETE' && targetSession) {
      FIX.taskSessions[taskId] = (FIX.taskSessions[taskId] ?? []).map((r) => (
        r.session_id === targetSession ? { ...r, state: 'unlinked', unlinked_at: new Date().toISOString() } : r
      ));
      return { ok: true };
    }
  }
  const m = p.match(/^\\/api\\/tasks\\/(.+)$/);
  if (m) return detailFor(m[1]);
  return { ok: true };
};
const snapshotFor = (query) => {
  if (query.kind === 'projects') return { kind: 'projects', state: 'ready', projects: FIX.hostProjects };
  const projectId = query.projectId;
  const project = FIX.hostProjects.find((p) => p.id === projectId);
  return {
    kind: 'sessions', projectId, state: 'ready',
    coverage: [{ directory: project ? project.directory : '', state: 'ready' }],
    sessions: FIX.hostSessions[projectId] ?? [],
  };
};
const CHANNEL = ${JSON.stringify(CHANNEL)};
const frame = document.getElementById('frame');
const reply = (id, payload) => frame.contentWindow.postMessage({ channel: CHANNEL, v: ${V}, type: 'result', id, ok: true, ...(payload ? { payload } : {}) }, '*');
const replyError = (id, code, error) => frame.contentWindow.postMessage({ channel: CHANNEL, v: ${V}, type: 'result', id, ok: false, code, error }, '*');
const push = (message) => frame.contentWindow.postMessage({ channel: CHANNEL, v: ${V}, ...message }, '*');
const subs = new Map();
let createdSessions = 0;
const tokens = ${JSON.stringify(dark ? DARK : LIGHT)};
frame.addEventListener('load', () => {
  const ready = {
    theme: { mode: ${dark ? "'dark'" : "'light'"}, tokens },
    locale: 'zh-CN', directory: 'D:/Project/agent-workboard', session: null,
    surface: 'page', connection: { connected: false, account: '' }, settings: {}, item: null,
  };
  push({ type: 'ready', payload: ready });
});
window.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || msg.channel !== CHANNEL || event.source !== frame.contentWindow) return;
  if (msg.type === 'hello') { reply(msg.id); return; }
  if (msg.type === 'workspace-subscribe') {
    const subscription = msg.payload;
    subs.set(subscription.subscriptionId, subscription.query);
    reply(msg.id);
    push({ type: 'workspace', payload: { subscriptionId: subscription.subscriptionId, snapshot: snapshotFor(subscription.query) } });
    return;
  }
  if (msg.type === 'workspace-unsubscribe') {
    subs.delete(msg.payload.subscriptionId);
    reply(msg.id);
    return;
  }
  if (msg.type === 'start-session') {
    // 宿主只接受 http(s) 的 attach url；空串或伪协议会被拒绝/丢弃。
    const url = typeof msg.payload.url === 'string' ? msg.payload.url.trim() : '';
    if (!/^https?:\\/\\//i.test(url)) {
      replyError(msg.id, 'HOST_REJECTED', 'URL must be http or https.');
      return;
    }
    const projectId = msg.payload.projectId;
    const project = FIX.hostProjects.find((p) => p.id === projectId);
    const directory = project ? project.directory : '';
    const id = 'ses_preview_' + (++createdSessions);
    FIX.hostSessions[projectId] = [...(FIX.hostSessions[projectId] ?? []), {
      id, title: '', projectId, directory, parentId: null,
      createdAt: Date.now(), updatedAt: Date.now(), archivedAt: null,
      worktree: null, activity: 'idle', outcome: null, items: [],
    }];
    const sent = typeof msg.payload.text === 'string' && msg.payload.text.trim() ? 'sent' : 'skipped';
    reply(msg.id, { sessionId: id, sent, directory });
    for (const [subscriptionId, query] of subs) {
      if (query.kind === 'sessions' && query.projectId === projectId) {
        push({ type: 'workspace', payload: { subscriptionId, snapshot: snapshotFor(query) } });
      }
    }
    return;
  }
  if (msg.type === 'open-session') {
    document.title = 'opened ' + msg.payload.sessionId;
    reply(msg.id);
    return;
  }
  if (msg.id && msg.type) {
    if (msg.type === 'service-request') {
      const data = FIXTURE(msg.payload.method, msg.payload.path, msg.payload.query, msg.payload.body);
      reply(msg.id, { status: 200, body: JSON.stringify(data) });
      return;
    }
    reply(msg.id);
  }
});
</script>
</body></html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  if (url.pathname === '/' || url.pathname === '/harness.html' || url.pathname === '/harness') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(harnessHtml(url.searchParams.get('theme') === 'dark'));
    return;
  }
  const file = path.join(PANEL_DIR, path.normalize(url.pathname).replace(/^([/\\\\])+/, ''));
  const relative = path.relative(PANEL_DIR, file);
  if (relative && !relative.startsWith('..') && !path.isAbsolute(relative) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    const ext = path.extname(file);
    const type = ext === '.js' ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8';
    res.writeHead(200, { 'Content-Type': type });
    res.end(fs.readFileSync(file));
    return;
  }
  res.writeHead(404).end('not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.error(`preview harness: http://127.0.0.1:${PORT}/harness.html`);
});
