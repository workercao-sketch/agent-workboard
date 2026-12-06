/**
 * Agent WorkBoard Service 冒烟测试。
 * 以独立进程启动 service/main.js（伪造宿主环境变量），对 HTTP API 做端到端断言。
 * 覆盖：身份双通道、权限矩阵、乐观锁、申请审批、完成报告、回收站、
 *       备份恢复、Session 事件适配、WAL 多进程、审计。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const PORT = 48301;
const TOKEN = 'smoke-host-token-xyz';
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workboard-smoke-'));
const HANDSHAKE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workboard-smoke-handshake-'));
process.env.OPENCHAMBER_WORKBOARD_HANDSHAKE_DIR = HANDSHAKE_DIR;
const BASE = `http://127.0.0.1:${PORT}`;
const HANDSHAKE_FILE = path.join(HANDSHAKE_DIR, 'handshake.json');

let passed = 0;
let failed = false;
const test = async (name, fn) => {
  if (failed) return;
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL  ${name}`);
    console.error(error);
    process.exitCode = 1;
    throw error;
  }
};

const call = async (method, callPath, { token, agent, directory, body, query } = {}) => {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (agent) headers['x-workboard-session'] = agent;
  if (directory) headers['x-workboard-directory'] = directory;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const qs = query ? `?${new URLSearchParams(query).toString()}` : '';
  const response = await fetch(`${BASE}${callPath}${qs}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: response.status, body: parsed };
};

// ---------- 启动服务 ----------
console.log(`data dir: ${DATA_DIR}`);
const child = spawn(process.execPath, ['package/service/main.js'], {
  env: {
    ...process.env,
    OPENCHAMBER_SERVICE_PORT: String(PORT),
    OPENCHAMBER_SERVICE_TOKEN: TOKEN,
    OPENCHAMBER_SERVICE_DATA_DIR: DATA_DIR,
    OPENCHAMBER_WORKBOARD_HANDSHAKE_DIR: HANDSHAKE_DIR,
  },
  stdio: ['ignore', 'inherit', 'inherit'],
});

try {
  let healthy = false;
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await call('GET', '/health', { token: TOKEN });
      if (res.status === 200 && res.body.ok) { healthy = true; break; }
    } catch { /* 尚未监听 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.ok(healthy, '服务在 10s 内通过 /health 就绪');

  // ---------- P0：身份与握手 ----------
  const handshake = JSON.parse(fs.readFileSync(HANDSHAKE_FILE, 'utf8'));
  await test('握手文件包含端口与独立 Agent 令牌', () => {
    assert.equal(handshake.v, 1);
    assert.equal(handshake.port, PORT);
    assert.ok(typeof handshake.token === 'string' && handshake.token.length > 20);
    assert.notEqual(handshake.token, TOKEN);
  });
  const AGENT = handshake.token;

  await test('/health 无令牌 → 401', async () => {
    const res = await call('GET', '/health');
    assert.equal(res.status, 401);
  });
  await test('Agent 请求缺少 Session 身份 → 401', async () => {
    const res = await call('GET', '/agent/tasks', { token: AGENT });
    assert.equal(res.status, 401);
  });
  await test('Agent 令牌不能访问用户通道', async () => {
    const res = await call('GET', '/api/overview', { token: AGENT, agent: 'ses_A' });
    assert.equal(res.status, 403);
  });
  await test('用户令牌不能调用 Agent 路由 → 403', async () => {
    const res = await call('GET', '/agent/tasks', { token: TOKEN });
    assert.equal(res.status, 403);
  });

  // ---------- 用户任务 CRUD ----------
  let task1;
  await test('用户创建任务 → WB-0001 / pending / v1', async () => {
    const res = await call('POST', '/api/tasks', {
      token: TOKEN,
      body: {
        title: '实现登录页', description: '支持账号密码登录', project: 'D:/Project/demo', priority: 'high', tags: ['前端', 'auth'],
        requirement_url: 'REQ-2026-001', requirement_doc_url: 'https://example.com/docs/login', blocker: '等待后端接口联调',
      },
    });
    assert.equal(res.status, 200);
    task1 = res.body;
    assert.equal(task1.task_key, 'WB-0001');
    assert.equal(task1.status, 'pending');
    assert.equal(task1.version, 1);
    assert.equal(task1.original_title, '实现登录页');
    assert.equal(task1.priority, 'high');
    assert.equal(task1.requirement_url, 'REQ-2026-001');
    assert.equal(task1.requirement_doc_url, 'https://example.com/docs/login');
    assert.equal(task1.blocker, '等待后端接口联调');
  });
  await test('空标题 → 400', async () => {
    const res = await call('POST', '/api/tasks', { token: TOKEN, body: { title: '   ' } });
    assert.equal(res.status, 400);
  });
  await test('乐观锁：正确 expected_version → v2；过期版本 → 409', async () => {
    const okRes = await call('PATCH', `/api/tasks/${task1.id}`, {
      token: TOKEN,
      body: { expected_version: 1, title: '实现登录页（修订）', tags: ['前端'] },
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.version, 2);
    assert.equal(okRes.body.title, '实现登录页（修订）');
    const stale = await call('PATCH', `/api/tasks/${task1.id}`, {
      token: TOKEN, body: { expected_version: 1, title: '旧版本写入' },
    });
    assert.equal(stale.status, 409);
  });
  await test('PATCH 直接置 completed → 400', async () => {
    const res = await call('PATCH', `/api/tasks/${task1.id}`, {
      token: TOKEN, body: { expected_version: 2, status: 'completed' },
    });
    assert.equal(res.status, 400);
  });

  // ---------- 权限矩阵：Agent 禁止直改 ----------
  await test('Agent 直接创建任务 → 403', async () => {
    const res = await call('POST', '/api/tasks', { token: AGENT, agent: 'ses_A', body: { title: 'x' } });
    assert.equal(res.status, 403);
  });
  await test('Agent 直接修改任务 → 403', async () => {
    const res = await call('PATCH', `/api/tasks/${task1.id}`, { token: AGENT, agent: 'ses_A', body: { expected_version: 2, title: 'x' } });
    assert.equal(res.status, 403);
  });
  await test('Agent 删除任务 → 403', async () => {
    const res = await call('DELETE', `/api/tasks/${task1.id}`, { token: AGENT, agent: 'ses_A' });
    assert.equal(res.status, 403);
  });
  await test('Agent 审批申请 → 403', async () => {
    const res = await call('POST', '/api/requests/whatever/decision', { token: AGENT, agent: 'ses_A', body: { decision: 'approved' } });
    assert.equal(res.status, 403);
  });

  // ---------- Agent 允许的操作 ----------
  await test('Agent 查询任务列表', async () => {
    const res = await call('GET', '/agent/tasks', { token: AGENT, agent: 'ses_A', directory: 'D:/Project/demo' });
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].task_key, 'WB-0001');
  });
  await test('Agent 读取任务时自动关联会话', async () => {
    const detail = await call('GET', `/agent/tasks/${task1.task_key}`, {
      token: AGENT, agent: 'ses_A', directory: 'D:/Project/demo',
    });
    assert.equal(detail.status, 200);
    const sessions = detail.body.sessions;
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].session_id, 'ses_A');
    assert.equal(sessions[0].directory, 'D:/Project/demo');
  });
  await test('Agent 汇报进度：pending → in_progress，progress=40', async () => {
    const res = await call('POST', `/agent/tasks/${task1.id}/progress`, {
      token: AGENT, agent: 'ses_A', body: { progress: 40 },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'in_progress');
    assert.equal(res.body.progress, 40);
    assert.equal(res.body.version, 3);
  });

  // ---------- 申请创建 ----------
  await test('Agent 申请创建任务 → 用户批准后成为正式任务', async () => {
    const req = await call('POST', '/agent/requests/create', {
      token: AGENT, agent: 'ses_A',
      body: {
        title: '补充暗黑模式', description: '登录页适配深色主题', project: 'D:/Project/demo', tags: ['样式'], reason: '用户提到夜间使用',
        requirement_url: 'REQ-2026-002', requirement_doc_url: 'https://example.com/docs/dark', blocker: '等待设计稿',
      },
    });
    assert.equal(req.status, 200);
    const requestId = req.body.id;
    let reviews = await call('GET', '/api/reviews', { token: TOKEN });
    assert.equal(reviews.body.requests.filter((r) => r.status === 'pending').length, 1);

    const decided = await call('POST', `/api/requests/${requestId}/decision`, { token: TOKEN, body: { decision: 'approved' } });
    assert.equal(decided.status, 200);
    const list = await call('GET', '/api/tasks', { token: TOKEN, query: { status: 'pending' } });
    const created = list.body.find((t) => t.title === '补充暗黑模式');
    assert.ok(created, '申请批准后生成正式任务');
    assert.equal(created.task_key, 'WB-0002');
    assert.equal(created.created_by, 'agent:ses_A');
    assert.equal(created.version, 1);
    assert.equal(created.requirement_url, 'REQ-2026-002');
    assert.equal(created.requirement_doc_url, 'https://example.com/docs/dark');
    assert.equal(created.blocker, '等待设计稿');

    // 再拒绝一个申请
    const req2 = await call('POST', '/agent/requests/create', { token: AGENT, agent: 'ses_B', body: { title: '无效需求' } });
    const rej = await call('POST', `/api/requests/${req2.body.id}/decision`, { token: TOKEN, body: { decision: 'rejected', note: '不需要' } });
    assert.equal(rej.status, 200);
    reviews = await call('GET', '/api/reviews', { token: TOKEN });
    assert.equal(reviews.body.requests.filter((r) => r.status === 'pending').length, 0);
  });

  // ---------- 申请修改 + 版本一致性 ----------
  await test('Agent 申请修改：批准后字段生效并产生新版本', async () => {
    const before = await call('GET', `/api/tasks/${task1.id}`, { token: TOKEN });
    const req = await call('POST', '/agent/requests/update', {
      token: AGENT, agent: 'ses_A',
      body: {
        task_id: task1.task_key, expected_version: before.body.task.version,
        changes: { priority: 'urgent', tags: ['前端', 'P0'], requirement_url: 'REQ-2026-010', blocker: '等待接口' },
        reason: '用户要求提前',
      },
    });
    assert.equal(req.status, 200);
    const approve = await call('POST', `/api/requests/${req.body.id}/decision`, { token: TOKEN, body: { decision: 'approved' } });
    assert.equal(approve.status, 200);
    const after = await call('GET', `/api/tasks/${task1.id}`, { token: TOKEN });
    assert.equal(after.body.task.priority, 'urgent');
    assert.equal(after.body.task.version, before.body.task.version + 1);
    assert.equal(after.body.task.requirement_url, 'REQ-2026-010');
    assert.equal(after.body.task.blocker, '等待接口');
    assert.deepEqual(after.body.tags.sort(), ['P0', '前端']);
  });
  await test('申请修改 completed 状态 → 400', async () => {
    const req = await call('POST', '/agent/requests/update', {
      token: AGENT, agent: 'ses_A',
      body: { task_id: task1.task_key, expected_version: 4, changes: { status: 'completed' } },
    });
    assert.equal(req.status, 400);
  });
  await test('申请修改基于过期版本 → 批准时 409', async () => {
    const req = await call('POST', '/agent/requests/update', {
      token: AGENT, agent: 'ses_A',
      body: { task_id: task1.task_key, expected_version: 1, changes: { description: 'x' } },
    });
    assert.equal(req.status, 200);
    const approve = await call('POST', `/api/requests/${req.body.id}/decision`, { token: TOKEN, body: { decision: 'approved' } });
    assert.equal(approve.status, 409);
  });
  await test('批准修改申请不能把标题改为空', async () => {
    const before = await call('GET', `/api/tasks/${task1.id}`, { token: TOKEN });
    const req = await call('POST', '/agent/requests/update', {
      token: AGENT, agent: 'ses_A',
      body: { task_id: task1.task_key, expected_version: before.body.task.version, changes: { title: '   ' } },
    });
    assert.equal(req.status, 200);
    const approve = await call('POST', `/api/requests/${req.body.id}/decision`, { token: TOKEN, body: { decision: 'approved' } });
    assert.equal(approve.status, 400);
    const reject = await call('POST', `/api/requests/${req.body.id}/decision`, { token: TOKEN, body: { decision: 'rejected' } });
    assert.equal(reject.status, 200);
  });

  // ---------- 标签库 ----------
  await test('标签库：返回标签与引用数，任务列表带标签', async () => {
    const res = await call('GET', '/api/tags', { token: TOKEN });
    assert.equal(res.status, 200);
    const names = res.body.map((tag) => tag.name);
    assert.ok(names.includes('前端'));
    assert.ok(names.includes('P0'));
    assert.ok(res.body.find((tag) => tag.name === '前端').n >= 1);
    const list = await call('GET', '/api/tasks', { token: TOKEN, query: { q: '实现登录页' } });
    assert.ok(Array.isArray(list.body[0]?.tags));
    assert.ok(list.body[0].tags.includes('前端'));
  });
  await test('标签重命名：全局生效，重名自动合并', async () => {
    const res = await call('POST', '/api/tags/rename', { token: TOKEN, body: { from: 'P0', to: '前端' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.merged, true);
    const detail = await call('GET', `/api/tasks/${task1.id}`, { token: TOKEN });
    assert.deepEqual(detail.body.tags, ['前端']);
    const tags = await call('GET', '/api/tags', { token: TOKEN });
    assert.ok(!tags.body.some((tag) => tag.name === 'P0'));
  });
  await test('标签重命名：Agent → 403，空名称 → 400', async () => {
    const agentRes = await call('POST', '/api/tags/rename', { token: AGENT, agent: 'ses_A', body: { from: '前端', to: 'UI' } });
    assert.equal(agentRes.status, 403);
    const emptyRes = await call('POST', '/api/tags/rename', { token: TOKEN, body: { from: '前端', to: '  ' } });
    assert.equal(emptyRes.status, 400);
  });
  await test('标签删除：全局移除，Agent → 403', async () => {
    const del = await call('POST', '/api/tags/delete', { token: TOKEN, body: { name: '前端' } });
    assert.equal(del.status, 200);
    assert.ok(del.body.removed >= 1);
    const tags = await call('GET', '/api/tags', { token: TOKEN });
    assert.ok(!tags.body.some((tag) => tag.name === '前端'));
    const detail = await call('GET', `/api/tasks/${task1.id}`, { token: TOKEN });
    assert.deepEqual(detail.body.tags, []);
    const agentDel = await call('POST', '/api/tags/delete', { token: AGENT, agent: 'ses_A', body: { name: '文档' } });
    assert.equal(agentDel.status, 403);
  });

  // ---------- 完成报告流 ----------
  await test('Agent 提交完成报告 → pending_review；用户批准 → completed/100%', async () => {
    const before = await call('GET', `/api/tasks/${task1.id}`, { token: TOKEN });
    const submit = await call('POST', `/agent/tasks/${task1.task_key}/completion`, {
      token: AGENT, agent: 'ses_A',
      body: { summary: '登录页已完成：表单校验、错误提示、会话保持。遗留：记住密码。', expected_version: before.body.task.version },
    });
    assert.equal(submit.status, 200);
    assert.equal(submit.body.task.status, 'pending_review');

    const blockedProgress = await call('POST', `/agent/tasks/${task1.task_key}/progress`, {
      token: AGENT, agent: 'ses_A', body: { progress: 80 },
    });
    assert.equal(blockedProgress.status, 400);
    const blockedEdit = await call('PATCH', `/api/tasks/${task1.id}`, {
      token: TOKEN, body: { expected_version: submit.body.task.version, title: '改标题' },
    });
    assert.equal(blockedEdit.status, 400);

    const dup = await call('POST', `/agent/tasks/${task1.task_key}/completion`, {
      token: AGENT, agent: 'ses_A', body: { summary: '再来一次', expected_version: submit.body.task.version },
    });
    assert.equal(dup.status, 400);

    let reviews = await call('GET', '/api/reviews', { token: TOKEN });
    const report = reviews.body.reports.find((r) => r.status === 'pending' && r.task_key === task1.task_key);
    assert.ok(report);
    const approve = await call('POST', `/api/reports/${report.id}/decision`, { token: TOKEN, body: { decision: 'approved' } });
    assert.equal(approve.status, 200);
    const after = await call('GET', `/api/tasks/${task1.id}`, { token: TOKEN });
    assert.equal(after.body.task.status, 'completed');
    assert.equal(after.body.task.progress, 100);
    reviews = await call('GET', '/api/reviews', { token: TOKEN });
    assert.equal(reviews.body.reports.filter((r) => r.status === 'pending').length, 0);
  });
  await test('已完成任务不能被 Agent 重新打开', async () => {
    const before = await call('GET', `/api/tasks/${task1.id}`, { token: TOKEN });
    assert.equal(before.body.task.status, 'completed');
    const res = await call('POST', `/agent/tasks/${task1.task_key}/progress`, {
      token: AGENT, agent: 'ses_A', body: { progress: 10, status: 'in_progress' },
    });
    assert.equal(res.status, 400);
    const after = await call('GET', `/api/tasks/${task1.id}`, { token: TOKEN });
    assert.equal(after.body.task.status, 'completed');
    assert.equal(after.body.task.version, before.body.task.version);
  });

  // ---------- 驳回报告：回到原状态 ----------
  await test('完成报告被驳回 → 任务回到提交前状态', async () => {
    const created = (await call('GET', '/api/tasks', { token: TOKEN, query: { status: 'pending' } })).body.find((t) => t.task_key === 'WB-0002');
    // 先让它进入 in_progress
    await call('POST', `/agent/tasks/${created.id}/progress`, { token: AGENT, agent: 'ses_B', body: { progress: 10 } });
    const before = await call('GET', `/api/tasks/${created.id}`, { token: TOKEN });
    assert.equal(before.body.task.status, 'in_progress');
    await call('POST', `/agent/tasks/${created.id}/completion`, {
      token: AGENT, agent: 'ses_B', body: { summary: '暗黑模式完成', expected_version: before.body.task.version },
    });
    const reviews = await call('GET', '/api/reviews', { token: TOKEN });
    const report = reviews.body.reports.find((r) => r.status === 'pending' && r.task_key === 'WB-0002');
    const reject = await call('POST', `/api/reports/${report.id}/decision`, { token: TOKEN, body: { decision: 'rejected', note: '对比度不达标' } });
    assert.equal(reject.status, 200);
    const after = await call('GET', `/api/tasks/${created.id}`, { token: TOKEN });
    assert.equal(after.body.task.status, 'in_progress');
  });

  // ---------- 用户提交完成报告 ----------
  await test('用户可提交完成报告：Agent 令牌 403 → 用户提交 → pending_review → 批准 → completed', async () => {
    const createdRes = await call('POST', '/api/tasks', {
      token: TOKEN, body: { title: '用户收尾的任务', project: 'D:/Project/demo' },
    });
    assert.equal(createdRes.status, 200);
    const task = createdRes.body;

    const viaAgent = await call('POST', `/api/tasks/${task.id}/completion`, {
      token: AGENT, agent: 'ses_A',
      body: { summary: 'Agent 不应能走用户通道', expected_version: task.version },
    });
    assert.equal(viaAgent.status, 403);

    const submit = await call('POST', `/api/tasks/${task.id}/completion`, {
      token: TOKEN,
      body: { summary: '用户自己在本地完成，记录归档。', expected_version: task.version },
    });
    assert.equal(submit.status, 200);
    assert.equal(submit.body.task.status, 'pending_review');

    const reviews = await call('GET', '/api/reviews', { token: TOKEN });
    const report = reviews.body.reports.find((r) => r.status === 'pending' && r.task_key === task.task_key);
    assert.ok(report);
    assert.equal(report.submitted_by, 'user');

    const approve = await call('POST', `/api/reports/${report.id}/decision`, { token: TOKEN, body: { decision: 'approved' } });
    assert.equal(approve.status, 200);
    const after = await call('GET', `/api/tasks/${task.id}`, { token: TOKEN });
    assert.equal(after.body.task.status, 'completed');
    assert.equal(after.body.task.progress, 100);
  });

  // ---------- Session 事件适配 ----------
  await test('turn-finished 事件 → 更新会话标题与活跃时间', async () => {
    const payload = {
      v: 1,
      requestId: 'req-evt-1',
      event: {
        id: 'evt_1', type: 'turn-finished', at: Date.now(),
        session: { id: 'ses_A', parentId: null },
        project: { directory: 'D:/Project/demo' },
        linked: [],
      },
      content: { type: 'turn-finished', sessionTitle: '实现登录页的会话', reply: '登录接口已联调完成', replyTruncated: false },
    };
    const res = await call('POST', '/session-events', { token: TOKEN, body: payload });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });
    const detail = await call('GET', `/api/tasks/${task1.id}`, { token: TOKEN });
    const session = detail.body.sessions.find((s) => s.session_id === 'ses_A');
    assert.equal(session.session_title, '实现登录页的会话');
  });
  await test('permission-asked 事件 → 事件接收成功', async () => {
    const payload = {
      v: 1,
      requestId: 'req-evt-2',
      event: {
        id: 'evt_2', type: 'permission-asked', at: Date.now(),
        session: { id: 'ses_A', parentId: null },
        project: { directory: 'D:/Project/demo' },
        linked: [],
        permission: { requestId: 'req_1' },
      },
      content: { type: 'permission-asked', permission: { requestId: 'req_1', action: 'bash(npm install)' } },
    };
    const res = await call('POST', '/session-events', { token: TOKEN, body: payload });
    assert.equal(res.status, 200);
  });
  await test('非法 session-events 负载 → 400', async () => {
    const res = await call('POST', '/session-events', { token: TOKEN, body: { hello: 1 } });
    assert.equal(res.status, 400);
  });

  // ---------- 手动关联 / 解除 ----------
  await test('用户手动关联与解除会话（状态保留）', async () => {
    const created = (await call('GET', '/api/tasks', { token: TOKEN, query: { status: 'in_progress' } })).body.find((t) => t.task_key === 'WB-0002');
    await call('POST', `/api/tasks/${created.id}/sessions`, { token: TOKEN, body: { sessionId: 'ses_MANUAL', title: '手工关联' } });
    let detail = await call('GET', `/api/tasks/${created.id}`, { token: TOKEN });
    assert.equal(detail.body.sessions.filter((s) => s.session_id === 'ses_MANUAL' && s.state === 'active').length, 1);
    await call('DELETE', `/api/tasks/${created.id}/sessions/ses_MANUAL`, { token: TOKEN });
    detail = await call('GET', `/api/tasks/${created.id}`, { token: TOKEN });
    const row = detail.body.sessions.find((s) => s.session_id === 'ses_MANUAL');
    assert.equal(row.state, 'unlinked');
    assert.ok(row.unlinked_at);
  });

  // ---------- 回收站 ----------
  await test('删除 → 回收站 → 恢复；彻底删除', async () => {
    const created = (await call('GET', '/api/tasks', { token: TOKEN, query: { status: 'in_progress' } })).body.find((t) => t.task_key === 'WB-0002');
    await call('DELETE', `/api/tasks/${created.id}`, { token: TOKEN });
    let list = await call('GET', '/api/tasks', { token: TOKEN, query: { trash: '1' } });
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].task_key, 'WB-0002');
    let normal = await call('GET', '/api/tasks', { token: TOKEN });
    assert.equal(normal.body.filter((t) => t.task_key === 'WB-0002').length, 0);
    await call('POST', `/api/tasks/${created.id}/restore`, { token: TOKEN });
    normal = await call('GET', '/api/tasks', { token: TOKEN });
    assert.equal(normal.body.filter((t) => t.task_key === 'WB-0002').length, 1);
    await call('DELETE', `/api/tasks/${created.id}`, { token: TOKEN });
    await call('DELETE', `/api/tasks/${created.id}/purge`, { token: TOKEN });
    list = await call('GET', '/api/tasks', { token: TOKEN, query: { trash: '1' } });
    assert.equal(list.body.length, 0);
  });

  // ---------- 审计 ----------
  await test('审计事件覆盖关键操作', async () => {
    const audit = await call('GET', '/api/audit', { token: TOKEN, query: { limit: 300 } });
    const actions = new Set(audit.body.map((a) => a.action));
    for (const expected of ['task.create', 'task.update', 'request.create', 'request.approved', 'completion.submit', 'completion.approved', 'completion.rejected', 'task.delete', 'task.restore', 'task.purge', 'session.link']) {
      assert.ok(actions.has(expected), `audit 缺少 ${expected}`);
    }
    const agentActions = audit.body.filter((a) => a.role === 'agent');
    assert.ok(agentActions.length > 0, 'Agent 操作有审计');
    const badLimit = await call('GET', '/api/audit', { token: TOKEN, query: { limit: 'abc' } });
    assert.equal(badLimit.status, 200);
    assert.ok(Array.isArray(badLimit.body));
    const negativeLimit = await call('GET', '/api/audit', { token: TOKEN, query: { limit: -1 } });
    assert.equal(negativeLimit.status, 200);
    assert.ok(negativeLimit.body.length <= 500);
  });

  // ---------- 备份与恢复 ----------
  let backupName;
  await test('导出备份', async () => {
    const res = await call('POST', '/api/backups', { token: TOKEN });
    assert.equal(res.status, 200);
    backupName = res.body.name;
    const file = path.join(DATA_DIR, 'backups', backupName);
    assert.ok(fs.existsSync(file));
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(parsed.format, 'agent-workboard-backup');
    assert.ok(parsed.data.tasks.length >= 1);
  });
  await test('恢复备份：数据回滚', async () => {
    const before = await call('GET', '/api/tasks', { token: TOKEN });
    const countBefore = before.body.length;
    await call('POST', '/api/tasks', { token: TOKEN, body: { title: '临时任务' } });
    const mid = await call('GET', '/api/tasks', { token: TOKEN });
    assert.equal(mid.body.length, countBefore + 1);
    const res = await call('POST', '/api/backups/restore', { token: TOKEN, body: { name: backupName } });
    assert.equal(res.status, 200);
    const after = await call('GET', '/api/tasks', { token: TOKEN });
    assert.equal(after.body.length, countBefore);
  });
  await test('恢复备份保留当前 schema_version', () => {
    const probe = spawnSync(process.execPath, ['-e', `
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(${JSON.stringify(path.join(DATA_DIR, 'workboard.sqlite'))});
      db.exec('PRAGMA busy_timeout = 5000;');
      const row = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get();
      const legacy = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'work_logs'").get();
      console.log(JSON.stringify({ version: Number(row?.value), legacy: Boolean(legacy) }));
      db.close();
    `], { encoding: 'utf8' });
    assert.equal(probe.status, 0, probe.stderr);
    const parsed = JSON.parse(probe.stdout.trim());
    assert.equal(parsed.version, 5);
    assert.equal(parsed.legacy, false);
  });
  await test('每日定时备份（POST /schedule）', async () => {
    const res = await call('POST', '/schedule', {
      token: TOKEN,
      body: { v: 1, requestId: 'sch-1', id: 'daily-backup', at: Date.now() },
    });
    assert.equal(res.status, 200);
    const list = await call('GET', '/api/backups', { token: TOKEN });
    assert.ok(list.body.length >= 2);
  });
  await test('Agent 不能恢复备份 → 403', async () => {
    const res = await call('POST', '/api/backups/restore', { token: AGENT, agent: 'ses_A', body: { name: backupName } });
    assert.equal(res.status, 403);
  });

  // ---------- WAL 与多进程 ----------
  await test('WAL 模式生效（存在 -wal 文件）', () => {
    assert.ok(fs.existsSync(path.join(DATA_DIR, 'workboard.sqlite-wal')), 'workboard.sqlite-wal 存在');
  });
  await test('第二个进程并发读写无锁死（busy_timeout）', () => {
    const probe = spawnSync(process.execPath, ['-e', `
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(${JSON.stringify(path.join(DATA_DIR, 'workboard.sqlite'))});
      db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
      const row = db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE deleted_at IS NULL").get();
      db.exec('BEGIN IMMEDIATE');
      db.prepare("INSERT INTO audit_events (id, at, actor, role, action, entity, entity_id, detail) VALUES ('probe', datetime('now'), 'probe', 'system', 'probe.write', NULL, NULL, NULL)").run();
      db.exec('COMMIT');
      console.log(JSON.stringify({ n: row.n }));
      db.close();
    `], { encoding: 'utf8' });
    assert.equal(probe.status, 0, probe.stderr);
    const parsed = JSON.parse(probe.stdout.trim());
    assert.ok(parsed.n >= 1, `第二进程读到任务数据（n=${parsed.n}）`);
  });
  await test('恢复备份后服务继续可用', async () => {
    const res = await call('POST', '/api/tasks', { token: TOKEN, body: { title: '恢复后的任务' } });
    assert.equal(res.status, 200);
    assert.ok(res.body.task_key.startsWith('WB-'));
  });

  // ---------- 分页 ----------
  await test('任务列表 offset 分页且不重叠', async () => {
    for (const title of ['分页测试 A', '分页测试 B', '分页测试 C']) {
      const created = await call('POST', '/api/tasks', { token: TOKEN, body: { title } });
      assert.equal(created.status, 200);
    }
    const p1 = await call('GET', '/api/tasks', { token: TOKEN, query: { limit: 2, offset: 0 } });
    const p2 = await call('GET', '/api/tasks', { token: TOKEN, query: { limit: 2, offset: 2 } });
    assert.equal(p1.body.length, 2);
    assert.equal(p2.body.length, 2);
    assert.equal(p1.body.filter((a) => p2.body.some((b) => b.id === a.id)).length, 0, '两页不重叠');
    const again = await call('GET', '/api/tasks', { token: TOKEN, query: { limit: 2, offset: 0 } });
    assert.deepEqual(again.body.map((t) => t.id), p1.body.map((t) => t.id), '相同查询顺序稳定');
    const beyond = await call('GET', '/api/tasks', { token: TOKEN, query: { limit: 2, offset: 1000 } });
    assert.equal(beyond.body.length, 0);
    const pending = await call('GET', '/api/tasks', { token: TOKEN, query: { status: 'pending', limit: 1, offset: 0 } });
    assert.equal(pending.body.length, 1);
    assert.equal(pending.body[0].status, 'pending');
  });

  // ---------- 总览 ----------
  await test('总览统计一致', async () => {
    const overview = await call('GET', '/api/overview', { token: TOKEN });
    assert.equal(overview.status, 200);
    assert.ok(overview.body.counts.completed >= 1);
    assert.ok(Array.isArray(overview.body.projects));
  });

  console.log(`\n全部断言通过（${passed} 组）`);
} catch (error) {
  console.error('\n冒烟测试失败');
} finally {
  child.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 3000);
    child.on('exit', () => { clearTimeout(timer); resolve(); });
  });
  // 清理临时数据目录与测试握手目录（不碰真实扩展的握手文件）
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch { /* Windows 句柄延迟，忽略 */ }
  try { fs.rmSync(HANDSHAKE_DIR, { recursive: true, force: true }); } catch { /* 忽略 */ }
  console.log('service stopped');
}
