/**
 * 铺地数据：给 Agent WorkBoard 灌入一组演示任务。
 *
 * 用法：
 *   node scripts/seed.mjs                     # 写入扩展当前数据目录
 *   node scripts/seed.mjs --data-dir <dir>    # 指定数据目录
 *   node scripts/seed.mjs --clean             # 只清理由本脚本写入的数据
 *
 * 约定：
 * - 只清理 id 以 SEED 开头或 created_by = 'seed:demo' 的记录，不动真实任务。
 * - 写入前用 VACUUM INTO 生成一份完整备份（包含 WAL 中的最新数据）。
 * - 可重复执行：先清掉旧铺地数据，再写入同一份新数据。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const now = Date.now();
const ago = (ms) => new Date(now - ms).toISOString();

// ---------- 参数 ----------
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const option = (name) => {
  const index = argv.indexOf(name);
  if (index === -1) return undefined;
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    console.error(`${name} 需要一个路径参数`);
    process.exit(1);
  }
  return value;
};
if (flag('--help') || flag('-h')) {
  console.log('用法：node scripts/seed.mjs [--data-dir <dir>] [--clean]');
  process.exit(0);
}

const defaultDataDir = path.join(os.homedir(), '.config', 'openchamber', 'guest-data', 'agent-workboard');
const dataDir = path.resolve(option('--data-dir') ?? process.env.OPENCHAMBER_SERVICE_DATA_DIR ?? defaultDataDir);
const dbPath = path.join(dataDir, 'workboard.sqlite');
const cleanOnly = flag('--clean');

if (!fs.existsSync(dbPath)) {
  console.error(`找不到数据库：${dbPath}`);
  console.error('请先打开一次 Agent WorkBoard 面板，或用 --data-dir 指定数据目录。');
  process.exit(1);
}

// ---------- 常量 ----------
const P_MAIN = 'D:/Project/agent-workboard';
const P_DOCS = 'D:/Project/workboard-docs';
const P_SAMPLES = 'D:/Project/openchamber-samples';

const SESSION_RECALL = 'ses_seed_demo_recall';
const SESSION_MARKDOWN = 'ses_seed_demo_markdown';
const SESSION_COPY = 'ses_seed_demo_copy';
const SESSION_DOCS = 'ses_seed_demo_docs';

const TASK_IDS = new Map();
const taskId = (ref) => TASK_IDS.get(ref);
const seedId = (prefix, ref) => `SEED${prefix}_${ref.toUpperCase()}`;

const tasks = [
  {
    ref: 't1', title: '看板支持按标签筛选', project: P_MAIN, priority: 'high', status: 'pending',
    description: '在搜索框旁增加标签筛选，支持多选并与项目、优先级筛选叠加；筛选状态写入面板状态，刷新后保持。\n\n验收：没有标签时不出现入口。',
    tags: ['看板', '筛选'], created: 4 * DAY, updated: 5 * HOUR,
  },
  {
    ref: 't2', title: '补充扩展示例：最小可运行模板', project: P_SAMPLES, priority: 'normal', status: 'pending',
    description: '提供一个只包含 panel + service 的最小扩展示例，README 覆盖构建、安装、调试三步。',
    tags: ['文档', '示例'], created: 2 * DAY, updated: 1 * DAY,
  },
  {
    ref: 't3', title: '整理 Agent 工具调用示例集', project: P_DOCS, priority: 'low', status: 'pending',
    description: '把 workboard_* 工具按申请、汇报、提交报告三类场景整理成示例，并标注权限边界。',
    tags: ['文档'], created: 2 * DAY + 3 * HOUR, updated: 22 * HOUR,
  },
  {
    ref: 't4', title: '修复回收站恢复后列计数不刷新', project: P_MAIN, priority: 'urgent', status: 'in_progress',
    description: '从回收站恢复任务后，看板列计数与总览统计要等整页刷新才正确。\n\n定位：restore 接口只推了变更通知，面板没有重新拉取 overview。',
    tags: ['缺陷', '服务'], progress: 65, version: 3, created: 1 * DAY, updated: 25 * 60 * 1000,
  },
  {
    ref: 't5', title: '完成报告卡片支持 Markdown 预览', project: P_SAMPLES, priority: 'high', status: 'in_progress',
    description: '待审核列的完成报告卡片目前按纯文本截断，改为渲染基础 Markdown，并保留 160 字截断。',
    tags: ['前端', '待审核'], progress: 40, version: 2, created: 20 * HOUR, updated: 2 * HOUR,
  },
  {
    ref: 't6', title: 'SQLite 备份在 Windows 网络盘上偶发失败', project: P_MAIN, priority: 'urgent', status: 'blocked',
    description: '备份写到映射网络盘时偶发 EBUSY。\n\n待办：临时文件 + 原子重命名两步提交，失败时退避重试 3 次。',
    tags: ['缺陷', '存储'], progress: 30, version: 2, created: 2 * DAY, updated: 6 * HOUR,
  },
  {
    ref: 't7', title: '任务详情支持复制任务编号', project: P_MAIN, priority: 'normal', status: 'pending_review',
    description: '详情标题旁增加复制按钮，点击写入剪贴板并弹出 toast；需要支持键盘操作。',
    tags: ['体验'], progress: 100, version: 3, created: 2 * DAY, updated: 3 * HOUR,
    createdBy: `agent:${SESSION_COPY}`,
  },
  {
    ref: 't8', title: '完善 README 快速开始章节', project: P_DOCS, priority: 'normal', status: 'pending_review',
    description: 'README 的快速开始只写了构建命令，补齐环境要求、安装扩展、打开面板和常见问题。',
    tags: ['文档'], progress: 100, version: 2, created: 3 * DAY, updated: 45 * 60 * 1000,
  },
  {
    ref: 't9', title: '统一工作台去掉顶部待审核胶囊', project: P_MAIN, priority: 'normal', status: 'completed',
    description: '顶栏不再重复展示待审核汇总，保留看板待审核列与列头计数。',
    tags: ['界面'], progress: 100, version: 2, created: 1 * DAY, updated: 1 * HOUR,
  },
  {
    ref: 't10', title: '面板适配 360px 窄屏', project: P_SAMPLES, priority: 'high', status: 'completed',
    description: '窄屏下筛选行与卡片改为纵向堆叠，去掉横向滚动，触控目标不小于 40px。',
    tags: ['响应式'], progress: 100, version: 3, created: 5 * DAY, updated: 1 * DAY,
  },
  {
    ref: 't11', title: '尝试引入独立前端框架', project: P_DOCS, priority: 'low', status: 'cancelled',
    description: '评估用 React 重写面板。结论：宿主 iframe 已提供 SDK 与样式，保持原生 DOM 更轻，暂不引入。',
    tags: ['评估'], progress: 20, version: 2, created: 6 * DAY, updated: 4 * DAY,
  },
  {
    ref: 't12', title: '临时测试：拖拽排序草稿', project: P_MAIN, priority: 'normal', status: 'pending',
    description: '验证拖拽卡片跨列排序的草稿，验证完成后已废弃。',
    tags: ['测试'], created: 3 * DAY, updated: 2 * DAY, deleted: 2 * DAY,
  },
];

const requests = [
  {
    ref: 'r1', kind: 'create', project: P_MAIN, priority: 'high',
    payload: {
      title: '看板列支持折叠/展开',
      description: '窄屏下五列等宽过挤，允许折叠单列，折叠状态记忆在面板状态里。',
      project: P_MAIN, priority: 'high', tags: ['看板', '体验'],
    },
    reason: '整理窄屏反馈时发现，申请纳入下个迭代。',
    requestedBy: `session:${SESSION_RECALL}`, created: 2 * HOUR,
  },
  {
    ref: 'r2', kind: 'create', project: P_DOCS, priority: 'normal',
    payload: {
      title: '补充插件权限矩阵文档',
      description: '对照 P0 验证报告整理 User / Agent 两个通道的权限矩阵，列出禁止操作与替代工具。',
      project: P_DOCS, priority: 'normal', tags: ['文档', '安全'],
    },
    reason: '权限边界散落在代码与测试里，需要一页文档统一口径。',
    requestedBy: `session:${SESSION_DOCS}`, created: 100 * 60 * 1000,
  },
  {
    ref: 'r3', kind: 'update', taskRef: 't6',
    changes: { priority: 'high', tags: ['缺陷', '存储', '网络盘'] },
    reason: '网络盘问题已定位为 SMB 缓存导致的 EBUSY，先降为高优先级完成重试逻辑，再评估底层替换。',
    requestedBy: `session:${SESSION_RECALL}`, created: 80 * 60 * 1000,
  },
];

const reports = [
  {
    ref: 'p1', taskRef: 't7', status: 'pending', statusBefore: 'in_progress', expectedVersion: 2,
    summary: '已在标题右侧加复制按钮，复制任务编号（WB-xxxx）并弹出 toast。键盘 Enter/Space 可达，Windows Edge 与 macOS Safari 验证通过。',
    submittedBy: `session:${SESSION_COPY}`, sessionId: SESSION_COPY, created: 3 * HOUR,
  },
  {
    ref: 'p2', taskRef: 't8', status: 'pending', statusBefore: 'in_progress', expectedVersion: 1,
    summary: '重写快速开始：环境要求、构建、安装、打开面板四步，补充三个常见问题；截图已换成最新看板。',
    submittedBy: `session:${SESSION_DOCS}`, sessionId: SESSION_DOCS, created: 45 * 60 * 1000,
  },
  {
    ref: 'p3', taskRef: 't9', status: 'approved', statusBefore: 'in_progress', expectedVersion: 1,
    summary: '已移除顶栏待审核胶囊及对应样式，看板待审核列计数保留；构建与冒烟测试全部通过。',
    submittedBy: `session:${SESSION_RECALL}`, sessionId: SESSION_RECALL,
    created: 2 * HOUR, decided: 1 * HOUR, note: '通过，样式与构建都确认过。',
  },
  {
    ref: 'p4', taskRef: 't10', status: 'approved', statusBefore: 'in_progress', expectedVersion: 2,
    summary: '窄屏下卡片与筛选行改为纵向堆叠，无横向滚动；360px 视口截图复核通过。',
    submittedBy: `session:${SESSION_MARKDOWN}`, sessionId: SESSION_MARKDOWN,
    created: 1 * DAY + 1 * HOUR, decided: 1 * DAY, note: '窄屏复核通过。',
  },
];

const sessions = [
  {
    ref: 's1', taskRef: 't4', sessionId: SESSION_RECALL, title: '回收站计数与看板筛选',
    state: 'active', linked: 1 * DAY, seen: 20 * 60 * 1000,
  },
  {
    ref: 's2', taskRef: 't5', sessionId: SESSION_MARKDOWN, title: '完成报告 Markdown 预览',
    state: 'active', linked: 20 * HOUR, seen: 90 * 60 * 1000,
  },
  {
    ref: 's3', taskRef: 't7', sessionId: SESSION_COPY, title: '详情复制任务编号',
    state: 'active', linked: 2 * DAY, seen: 3 * HOUR,
  },
  {
    ref: 's4', taskRef: 't8', sessionId: SESSION_DOCS, title: '文档快速开始重写',
    state: 'unlinked', linked: 3 * DAY, seen: 45 * 60 * 1000, unlinked: 20 * 60 * 1000,
  },
];

// ---------- 打开数据库 ----------
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA busy_timeout = 5000');
db.exec('PRAGMA foreign_keys = ON');

const run = (sql, ...params) => db.prepare(sql).run(...params);
const all = (sql, ...params) => db.prepare(sql).all(...params);
const get = (sql, ...params) => db.prepare(sql).get(...params);

const backupFile = path.join(os.tmpdir(), `workboard-seed-backup-${new Date(now).toISOString().replace(/[:.]/g, '-')}.sqlite`);
if (!cleanOnly) {
  if (fs.existsSync(backupFile)) fs.unlinkSync(backupFile);
  db.exec(`VACUUM INTO '${backupFile.replace(/'/g, "''")}'`);
  console.log(`已备份数据库：${backupFile}`);
}

// ---------- 清理旧铺地数据 ----------
const seedTaskFilter = "id LIKE 'SEEDTASK\\_%' ESCAPE '\\' OR created_by = 'seed:demo'";
const cleanup = () => {
  const ids = all(`SELECT id FROM tasks WHERE ${seedTaskFilter}`).map((row) => row.id);
  const byTask = ids.length > 0 ? ` OR task_id IN (${ids.map(() => '?').join(',')})` : '';
  run(`DELETE FROM task_sessions WHERE id LIKE 'SEED%'${byTask}`, ...ids);
  run(`DELETE FROM task_revisions WHERE id LIKE 'SEED%'${byTask}`, ...ids);
  run(`DELETE FROM completion_reports WHERE id LIKE 'SEED%'${byTask}`, ...ids);
  run(`DELETE FROM agent_change_requests WHERE id LIKE 'SEED%'${byTask}`, ...ids);
  if (ids.length > 0) {
    run(`DELETE FROM task_tag_links WHERE task_id IN (${ids.map(() => '?').join(',')})`, ...ids);
  }
  run(`DELETE FROM tasks WHERE ${seedTaskFilter}`);
  const seedTags = [...new Set(tasks.flatMap((task) => task.tags)
    .concat(requests.flatMap((request) => (request.kind === 'create' ? request.payload.tags : []))))];
  run(
    `DELETE FROM task_tags WHERE name IN (${seedTags.map(() => '?').join(',')})
       AND id NOT IN (SELECT tag_id FROM task_tag_links)`,
    ...seedTags,
  );
  return ids.length;
};

db.exec('BEGIN IMMEDIATE');
let removedCount = 0;
try {
  removedCount = cleanup();
  if (cleanOnly) {
    setTaskCounter();
    db.exec('COMMIT');
    db.close();
    console.log(`已清理铺地任务 ${removedCount} 个。`);
    process.exit(0);
  }
  seed();
  setTaskCounter();
  db.exec('COMMIT');
} catch (error) {
  db.exec('ROLLBACK');
  db.close();
  console.error('写入失败，已回滚：');
  console.error(error);
  process.exit(1);
}

console.log(`清理旧铺地任务 ${removedCount} 个，写入 ${tasks.length} 个任务、${requests.length} 条申请、${reports.length} 份报告。`);
console.log(`数据库：${dbPath}`);
console.log('打开或刷新 WorkBoard 面板即可查看。撤销：node scripts/seed.mjs --clean');
db.close();

// ---------- 写入 ----------
function seed() {
  let nextNumber = maxTaskNumber() + 1;

  for (const task of tasks) {
    const id = seedId('TASK', task.ref);
    TASK_IDS.set(task.ref, id);
    const key = `WB-${String(nextNumber).padStart(4, '0')}`;
    nextNumber += 1;
    const createdAt = ago(task.created);
    const updatedAt = ago(task.updated);
    run(
      `INSERT INTO tasks (id, task_key, title, description, original_title, original_description, project, priority, status, progress, version, created_by, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, key, task.title, task.description, task.title, task.description, task.project,
      task.priority, task.status, task.progress ?? 0, task.version ?? 1, task.createdBy ?? 'user',
      createdAt, updatedAt, task.deleted ? ago(task.deleted) : null,
    );
    setTags(id, task.tags);
    writeRevisions(task, id, createdAt, updatedAt);
  }

  for (const request of requests) {
    const id = seedId('REQ', request.ref);
    const task = request.taskRef ? tasks.find((row) => row.ref === request.taskRef) : null;
    const payload = request.kind === 'create'
      ? request.payload
      : {
          task_id: taskId(request.taskRef),
          task_key: taskKeyOf(request.taskRef),
          expected_version: task.version,
          changes: request.changes,
        };
    run(
      `INSERT INTO agent_change_requests (id, kind, task_id, payload, reason, status, requested_by, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
      id, request.kind, task ? taskId(task.ref) : null, JSON.stringify(payload),
      request.reason, request.requestedBy, ago(request.created),
    );
  }

  for (const report of reports) {
    const created = ago(report.created);
    run(
      `INSERT INTO completion_reports (id, task_id, session_id, summary, status, submitted_by, status_before, expected_version, created_at, decided_at, decided_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      seedId('RPT', report.ref), taskId(report.taskRef), report.sessionId ?? null, report.summary,
      report.status, report.submittedBy, report.statusBefore, report.expectedVersion,
      created, report.decided ? ago(report.decided) : null, report.note ?? null,
    );
  }

  for (const session of sessions) {
    run(
      `INSERT INTO task_sessions (id, task_id, session_id, session_title, directory, state, linked_at, last_seen_at, unlinked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      seedId('SES', session.ref), taskId(session.taskRef), session.sessionId, session.title,
      taskProject(session.taskRef), session.state, ago(session.linked), ago(session.seen),
      session.unlinked ? ago(session.unlinked) : null,
    );
  }

}

function setTags(id, names) {
  for (const name of names) {
    const existing = get('SELECT id FROM task_tags WHERE name = ?', name);
    const tagId = existing ? existing.id : seedId('TAG', name);
    if (!existing) run('INSERT INTO task_tags (id, name) VALUES (?, ?)', tagId, name);
    run('INSERT INTO task_tag_links (task_id, tag_id) VALUES (?, ?) ON CONFLICT DO NOTHING', id, tagId);
  }
}

function writeRevisions(task, id, createdAt, updatedAt) {
  const version = task.version ?? 1;
  for (let v = 1; v <= version; v += 1) {
    const reason = revisionReason(task.status, v, version);
    const at = v === 1 ? createdAt : v === version ? updatedAt : new Date(Date.parse(createdAt) + ((Date.parse(updatedAt) - Date.parse(createdAt)) * (v - 1)) / Math.max(1, version - 1)).toISOString();
    const snapshot = {
      title: task.title, description: task.description, project: task.project,
      priority: task.priority, status: task.status, progress: task.progress ?? 0, tags: task.tags,
    };
    run(
      `INSERT INTO task_revisions (id, task_id, version, snapshot, created_by, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      seedId('REV', `${task.ref}_V${v}`), id, v, JSON.stringify(snapshot), task.createdBy ?? 'user', reason, at,
    );
  }
}

function revisionReason(status, version, latest) {
  if (version === 1) return '创建任务';
  if (version === latest) {
    if (status === 'in_progress') return '进展汇报';
    if (status === 'blocked') return '标记受阻';
    if (status === 'pending_review') return '提交完成报告';
    if (status === 'completed') return '审核通过完成报告';
    if (status === 'cancelled') return '取消任务';
  }
  return '用户修改任务';
}

function maxTaskNumber() {
  const row = get("SELECT MAX(CAST(substr(task_key, 4) AS INTEGER)) AS n FROM tasks");
  return row?.n ?? 0;
}

function setTaskCounter() {
  run(
    "INSERT INTO meta (key, value) VALUES ('task_counter', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    String(maxTaskNumber()),
  );
}

function taskKeyOf(ref) {
  return get('SELECT task_key FROM tasks WHERE id = ?', taskId(ref))?.task_key ?? ref;
}

function taskProject(ref) {
  return tasks.find((row) => row.ref === ref)?.project ?? null;
}
