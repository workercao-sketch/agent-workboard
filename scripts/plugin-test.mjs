/**
 * Agent WorkBoard OpenCode 插件端到端测试。
 * 以 OpenCode 相同的方式加载 plugin/index.js（bare import），捕获注册的工具，
 * 在真实 Service 上走握手通道调用全部 7 个工具，并验证 Session 身份强制。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const PORT = 48302;
const TOKEN = 'plugin-test-host-token';
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workboard-plugin-'));
const HANDSHAKE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'workboard-plugin-handshake-'));
process.env.OPENCHAMBER_WORKBOARD_HANDSHAKE_DIR = HANDSHAKE_DIR;
const HANDSHAKE_FILE = path.join(HANDSHAKE_DIR, 'handshake.json');
const BASE = `http://127.0.0.1:${PORT}`;

const call = async (method, callPath, { body, query } = {}) => {
  const qs = query ? `?${new URLSearchParams(query)}` : '';
  const response = await fetch(`${BASE}${callPath}${qs}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
};

console.log(`data dir: ${DATA_DIR}`);

// ---------- 启动服务 ----------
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

// ---------- 以 OpenCode 的方式加载插件 ----------
const plugin = await import('../package/plugin/index.js');
assert.equal(plugin.default.id, 'agent-workboard', '插件 id');

const registered = new Map();
const fakeTools = {
  add: (tool) => { registered.set(tool.name, tool); },
};
await plugin.default.setup({ tool: { transform: async (edit) => { edit(fakeTools); } } });

const EXPECTED_TOOLS = [
  'workboard_list_tasks', 'workboard_get_task',
  'workboard_report_progress', 'workboard_request_create',
  'workboard_request_update', 'workboard_submit_completion',
];
let failed = false;
const test = (name, fn) => {
  if (failed) return;
  try {
    fn();
    console.log(`  ok  ${name}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL  ${name}`);
    console.error(error);
    process.exitCode = 1;
    throw error;
  }
};

try {
  // 等服务就绪
  let healthy = false;
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await call('GET', '/health');
      if (res.status === 200 && res.body.ok) { healthy = true; break; }
    } catch { /* 未监听 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.ok(healthy, '服务就绪');
  assert.ok(fs.existsSync(HANDSHAKE_FILE), '握手文件已生成');

  test('插件注册了 6 个工具，且全部 codemode:false', () => {
    assert.deepEqual([...registered.keys()].sort(), [...EXPECTED_TOOLS].sort());
    for (const tool of registered.values()) {
      assert.equal(tool.options.codemode, false, `${tool.name} 应直接暴露给模型`);
      assert.equal(typeof tool.input.type, 'string', `${tool.name} 有 JSON Schema`);
    }
  });

  // 准备一个任务
  const created = await call('POST', '/api/tasks', {
    body: { title: '编写部署文档', description: '补齐部署步骤与回滚方案', project: 'D:/Project/docs', tags: ['文档'] },
  });
  assert.equal(created.status, 200);

  const ctx = { sessionID: 'ses_PLUGIN_TEST', directory: 'D:/Project/docs', agent: 'build', messageID: 'msg_1' };
  const runTool = (toolName, input) => registered.get(toolName).execute(input, ctx);
  const assertOk = (result, needle, toolName) => {
    assert.ok(result && typeof result.content === 'string', `${toolName} 返回 content 字符串`);
    if (needle) assert.ok(result.content.includes(needle), `${toolName} 内容包含「${needle}」，实际：${result.content.slice(0, 200)}`);
    assert.ok(!result.content.startsWith('失败：'), `${toolName} 不应失败：${result.content.slice(0, 200)}`);
    return result.content;
  };

  {
    const content = await runTool('workboard_list_tasks', { project: 'D:/Project/docs' });
    test('workboard_list_tasks 返回任务行', () => assertOk(content, 'WB-0001', 'workboard_list_tasks'));
  }
  {
    const result = await runTool('workboard_get_task', { task_id: 'WB-0001' });
    test('workboard_get_task 返回详情（含原始要求）', () => {
      const text = assertOk(result, '部署步骤与回滚方案', 'workboard_get_task');
      assert.ok(text.includes('原始要求'));
    });
  }
  {
    const content = await runTool('workboard_report_progress', { task_id: 'WB-0001', progress: 60 });
    test('workboard_report_progress 成功', () => assertOk(content, '进行中', 'workboard_report_progress'));
  }
  {
    const content = await runTool('workboard_request_create', { title: '新增回滚演练', project: 'D:/Project/docs', reason: '文档需要配套演练脚本' });
    test('workboard_request_create 成功', () => assertOk(content, '申请编号', 'workboard_request_create'));
  }
  {
    const detail = await call('GET', '/api/tasks/WB-0001');
    const version = detail.body.task.version;
    const content = await runTool('workboard_request_update', {
      task_id: 'WB-0001', expected_version: version, changes: { priority: 'high' }, reason: '用户要求加急',
    });
    test('workboard_request_update 成功', () => assertOk(content, '申请编号', 'workboard_request_update'));
  }
  {
    const detail = await call('GET', '/api/tasks/WB-0001');
    const content = await runTool('workboard_submit_completion', {
      task_id: 'WB-0001', summary: '部署文档已完成，含回滚方案。', expected_version: detail.body.task.version,
    });
    test('workboard_submit_completion 成功', () => assertOk(content, '待审核', 'workboard_submit_completion'));
  }
  {
    // 身份强制：没有 sessionID 的上下文
    const content = await registered.get('workboard_get_task').execute({ task_id: 'WB-0001' }, {});
    test('缺少 Session 身份 → 工具返回失败说明', () => {
      assert.ok(content.content.startsWith('失败：缺少会话身份'), `实际：${content.content}`);
    });
  }
  {
    // 服务端校验：工具调用的会话已自动关联
    const detail = await call('GET', '/api/tasks/WB-0001');
    test('工具调用自动关联了会话', () => {
      const session = detail.body.sessions.find((s) => s.session_id === 'ses_PLUGIN_TEST');
      assert.ok(session, 'task_sessions 有 ses_PLUGIN_TEST');
      assert.equal(session.directory, 'D:/Project/docs');
      assert.equal(session.state, 'active');
    });
    test('完成报告进入待审核', () => {
      const report = detail.body.reports.find((r) => r.status === 'pending');
      assert.ok(report);
      assert.equal(detail.body.task.status, 'pending_review');
    });
  }

  console.log('\n插件端到端测试全部通过');
} catch (error) {
  console.error('\n插件测试失败');
} finally {
  child.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 3000);
    child.on('exit', () => { clearTimeout(timer); resolve(); });
  });
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch { /* 忽略 */ }
  try { fs.rmSync(HANDSHAKE_DIR, { recursive: true, force: true }); } catch { /* 忽略 */ }
  console.log('service stopped');
}
