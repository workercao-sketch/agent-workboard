/**
 * Agent WorkBoard OpenCode 插件。
 *
 * - 由 OpenChamber 扩展（contributes.opencodePlugin）交付，OpenCode 通过 bare import() 加载。
 * - 不 import 任何包依赖；node 内置模块用动态 import()。
 * - Session 身份来自 OpenCode 运行时上下文（context.sessionID），模型无法伪造。
 * - 与 Service 的通信：本机握手文件 ~/.openchamber-workboard/handshake.json
 *   （端口 + 独立 Agent 令牌）。该通道为 P0 原型结论，见 README 的架构说明。
 */

type ToolResult = { content: string };
type JsonSchema = Record<string, unknown>;
type ToolContext = { sessionID: string; directory?: string; worktree?: string; agent?: string; messageID?: string };
type ToolDefinition = {
  name: string;
  description: string;
  options?: { codemode: boolean };
  input: JsonSchema;
  execute: (input: Record<string, unknown>, context: ToolContext) => Promise<ToolResult>;
};
type ToolList = { add: (tool: ToolDefinition) => void };
type PluginContext = { tool: { transform: (edit: (tools: ToolList) => void) => Promise<void> } };

type Handshake = { v: number; port: number; token: string; pid: number; startedAt: string };

const SERVICE_DOWN = (
  'WorkBoard 服务当前不可用。可能原因：\n' +
  '1) OpenChamber 扩展 Agent WorkBoard 尚未安装或未授权本地服务（设置 → 扩展）；\n' +
  '2) 服务进程暂时停止（打开 WorkBoard 面板即可自动拉起）。\n' +
  '请提示用户处理后重试。'
);

const readHandshake = async (): Promise<Handshake | null> => {
  const override = process.env.OPENCHAMBER_WORKBOARD_HANDSHAKE_DIR;
  const home = process.env.USERPROFILE ?? process.env.HOME ?? '';
  if (!override && !home) return null;
  const fs = await import('node:fs');
  const path = await import('node:path');
  const file = override
    ? path.join(override, 'handshake.json')
    : path.join(home, '.openchamber-workboard', 'handshake.json');
  try {
    const text = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(text) as Handshake;
    if (parsed && parsed.v === 1
      && Number.isInteger(parsed.port) && parsed.port > 0 && parsed.port < 65536
      && typeof parsed.token === 'string') return parsed;
    return null;
  } catch {
    return null;
  }
};

type CallOptions = { method: string; path: string; query?: Record<string, string | number | undefined>; body?: Record<string, unknown>; context: ToolContext };

const callService = async (options: CallOptions): Promise<{ status: number; body: Record<string, unknown> }> => {
  const handshake = await readHandshake();
  if (!handshake) return { status: 503, body: { error: { message: SERVICE_DOWN } } };
  const url = new URL(`http://127.0.0.1:${handshake.port}${options.path}`);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${handshake.token}`,
    'x-workboard-session': options.context.sessionID,
  };
  if (options.context.directory) headers['x-workboard-directory'] = options.context.directory;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { status: 503, body: { error: { message: SERVICE_DOWN } } };
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, body };
};

const STATUS_LABELS: Record<string, string> = {
  pending: '待处理', in_progress: '进行中', pending_review: '待审核',
  completed: '已完成', cancelled: '已取消', blocked: '受阻',
};
const ok = (text: string): ToolResult => ({ content: text });
const fail = (text: string): ToolResult => ({ content: `失败：${text}` });

const errorMessage = (body: Record<string, unknown>): string => {
  const error = body.error as { message?: string; code?: string } | undefined;
  return error?.message ?? `服务返回错误（HTTP 状态异常）`;
};

const requireSession = (context: ToolContext): string | null => {
  // Session 身份必须来自可信运行上下文，不允许模型伪造。
  return typeof context?.sessionID === 'string' && context.sessionID ? context.sessionID : null;
};

// ---------- 输出格式化 ----------

type TaskRow = {
  id: string; task_key: string; title: string; description: string;
  original_title: string; original_description: string;
  project: string | null; priority: string; status: string;
  progress: number; version: number; created_by: string;
  requirement_url?: string | null; requirement_doc_url?: string | null; blocker?: string | null; todo?: string | null;
  tags?: string[];
  created_at: string; updated_at: string;
};

const formatTaskLine = (task: TaskRow): string =>
  `${task.task_key} ${task.title}｜${STATUS_LABELS[task.status] ?? task.status}｜进度 ${task.progress}%｜版本 v${task.version}${task.project ? `｜项目 ${task.project}` : ''}${task.tags?.length ? `｜标签 ${task.tags.join('、')}` : ''}`;

const formatTaskDetail = (detail: Record<string, unknown>): string => {
  const task = detail.task as TaskRow;
  const tags = (detail.tags as string[] | undefined) ?? [];
  const sessions = (detail.sessions as { session_id: string; state: string; session_title: string | null }[] | undefined) ?? [];
  const lines: string[] = [];
  lines.push(`任务 ${task.task_key}（id: ${task.id}）`);
  lines.push(`标题：${task.title}`);
  if (task.description) lines.push(`描述：${task.description}`);
  lines.push(`原始要求：${task.original_title}${task.original_description ? ` —— ${task.original_description}` : ''}`);
  lines.push(`状态：${STATUS_LABELS[task.status] ?? task.status}｜进度 ${task.progress}%｜优先级 ${task.priority}｜版本 v${task.version}`);
  if (task.project) lines.push(`项目：${task.project}`);
  if (task.requirement_url) lines.push(`需求地址：${task.requirement_url}`);
  if (task.requirement_doc_url) lines.push(`需求文档地址：${task.requirement_doc_url}`);
  if (task.blocker) lines.push(`阻塞点：${task.blocker}`);
  if (task.todo) lines.push(`待办：${task.todo}`);
  if (tags.length) lines.push(`标签：${tags.join('、')}`);
  if (sessions.length) {
    lines.push(`关联会话（${sessions.length}）：`);
    for (const s of sessions.slice(0, 5)) {
      lines.push(`  - ${s.session_id}${s.state !== 'active' ? `（${s.state === 'unlinked' ? '已解除' : '已失效'}）` : ''}${s.session_title ? ` ${s.session_title}` : ''}`);
    }
  }
  lines.push('提示：修改任务须走 workboard_request_update 申请；完成须提交 workboard_submit_completion 报告，由用户审核。');
  return lines.join('\n');
};

// ---------- 工具定义 ----------

const taskIdProperty = { type: 'string', description: '任务编号（如 WB-0001）或任务 id。必须明确指定，不要猜测。' } as const;
const expectedVersionProperty = { type: 'integer', description: '任务当前版本号（读取任务详情获得）。用于乐观锁校验。' } as const;
const statusEnum = ['pending', 'in_progress', 'pending_review', 'completed', 'cancelled', 'blocked'];

export default {
  id: 'agent-workboard',
  setup: async (ctx: PluginContext) => {
    await ctx.tool.transform((tools) => {
      tools.add({
        name: 'workboard_list_tasks',
        description: '查询 WorkBoard 任务列表。可用项目、状态、关键词过滤。',
        options: { codemode: false },
        input: {
          type: 'object',
          properties: {
            project: { type: 'string', description: '按项目目录过滤，可选' },
            status: { type: 'string', enum: statusEnum, description: '按状态过滤，可选' },
            q: { type: 'string', description: '标题/描述关键词，可选' },
            limit: { type: 'number', description: '最多返回条数（1-500，默认 50）' },
          },
          additionalProperties: false,
        },
        async execute(input, context) {
          if (!requireSession(context)) return fail('缺少会话身份，无法调用 WorkBoard。');
          const result = await callService({
            method: 'GET', path: '/agent/tasks', context,
            query: { project: input.project as string | undefined, status: input.status as string | undefined, q: input.q as string | undefined, limit: input.limit as number | undefined },
          });
          if (result.status !== 200) return fail(errorMessage(result.body));
          const tasks = (result.body as unknown as TaskRow[]);
          if (!Array.isArray(tasks) || tasks.length === 0) return ok('没有匹配的任务。如需新建任务，请使用 workboard_request_create 提交申请。');
          return ok(`共 ${tasks.length} 个任务：\n${tasks.map(formatTaskLine).join('\n')}`);
        },
      });

      tools.add({
        name: 'workboard_get_task',
        description: '读取任务详情：当前字段、原始要求与关联会话。',
        options: { codemode: false },
        input: {
          type: 'object',
          properties: { task_id: taskIdProperty },
          required: ['task_id'],
          additionalProperties: false,
        },
        async execute(input, context) {
          if (!requireSession(context)) return fail('缺少会话身份，无法调用 WorkBoard。');
          const id = String(input.task_id ?? '');
          const result = await callService({ method: 'GET', path: `/agent/tasks/${encodeURIComponent(id)}`, context });
          if (result.status !== 200) return fail(errorMessage(result.body));
          return ok(formatTaskDetail(result.body));
        },
      });

      tools.add({
        name: 'workboard_report_progress',
        description: '汇报任务进度百分比。待处理任务会自动转为进行中；也可标记 blocked。',
        options: { codemode: false },
        input: {
          type: 'object',
          properties: {
            task_id: taskIdProperty,
            progress: { type: 'number', description: '进度百分比 0-100' },
            status: { type: 'string', enum: ['in_progress', 'blocked'], description: '可切换到进行中/受阻，可选' },
          },
          required: ['task_id', 'progress'],
          additionalProperties: false,
        },
        async execute(input, context) {
          if (!requireSession(context)) return fail('缺少会话身份，无法调用 WorkBoard。');
          const id = String(input.task_id ?? '');
          const result = await callService({
            method: 'POST', path: `/agent/tasks/${encodeURIComponent(id)}/progress`, context,
            body: { progress: input.progress, status: input.status },
          });
          if (result.status !== 200) return fail(errorMessage(result.body));
          const task = result.body as unknown as TaskRow;
          return ok(`进度已更新：${task.task_key} 现为 ${STATUS_LABELS[task.status] ?? task.status}，进度 ${task.progress}%（v${task.version}）。`);
        },
      });

      tools.add({
        name: 'workboard_request_create',
        description: '申请创建一个新任务（需要用户在“待审核”中批准后才会成为正式任务）。',
        options: { codemode: false },
        input: {
          type: 'object',
          properties: {
            title: { type: 'string', description: '任务标题' },
            description: { type: 'string', description: '任务描述/验收标准' },
            project: { type: 'string', description: '所属项目目录，可选' },
            requirement_url: { type: 'string', description: '需求地址（链接、工单号等），可选' },
            requirement_doc_url: { type: 'string', description: '需求文档地址（链接或本地路径），可选' },
            blocker: { type: 'string', description: '阻塞点，可选' },
            todo: { type: 'string', description: '待办事项，可选' },
            tags: { type: 'array', items: { type: 'string' }, description: '标签，可选' },
            reason: { type: 'string', description: '申请理由，展示给用户' },
          },
          required: ['title'],
          additionalProperties: false,
        },
        async execute(input, context) {
          if (!requireSession(context)) return fail('缺少会话身份，无法调用 WorkBoard。');
          const result = await callService({
            method: 'POST', path: '/agent/requests/create', context,
            body: {
              title: input.title, description: input.description, project: input.project,
              requirement_url: input.requirement_url, requirement_doc_url: input.requirement_doc_url,
              blocker: input.blocker, todo: input.todo, tags: input.tags, reason: input.reason,
            },
          });
          if (result.status !== 200) return fail(errorMessage(result.body));
          return ok(`已提交创建申请（申请编号 ${String(result.body.id)}）。提醒用户在 WorkBoard 面板“待审核”中处理。`);
        },
      });

      tools.add({
        name: 'workboard_request_update',
        description: '申请修改任务字段（标题/描述/项目/优先级/状态/标签/需求地址/需求文档地址/阻塞点/待办）。不能申请 completed，完成须提交完成报告。',
        options: { codemode: false },
        input: {
          type: 'object',
          properties: {
            task_id: taskIdProperty,
            expected_version: expectedVersionProperty,
            changes: {
              type: 'object',
              properties: {
                title: { type: 'string' }, description: { type: 'string' }, project: { type: 'string' },
                priority: { type: 'string', enum: ['low', 'normal', 'high', 'urgent'] },
                status: { type: 'string', enum: ['pending', 'in_progress', 'blocked', 'cancelled'] },
                requirement_url: { type: 'string' },
                requirement_doc_url: { type: 'string' },
                blocker: { type: 'string' },
                todo: { type: 'string' },
                tags: { type: 'array', items: { type: 'string' } },
              },
              additionalProperties: false,
              description: '要修改的字段',
            },
            reason: { type: 'string', description: '修改理由，展示给用户' },
          },
          required: ['task_id', 'expected_version', 'changes'],
          additionalProperties: false,
        },
        async execute(input, context) {
          if (!requireSession(context)) return fail('缺少会话身份，无法调用 WorkBoard。');
          const result = await callService({
            method: 'POST', path: '/agent/requests/update', context,
            body: {
              task_id: input.task_id, expected_version: input.expected_version,
              changes: input.changes, reason: input.reason,
            },
          });
          if (result.status !== 200) return fail(errorMessage(result.body));
          return ok(`已提交修改申请（申请编号 ${String(result.body.id)}）。提醒用户在 WorkBoard 面板“待审核”中处理。`);
        },
      });

      tools.add({
        name: 'workboard_submit_completion',
        description: '提交任务完成报告（任务转为待审核，由用户批准后才标记为已完成）。',
        options: { codemode: false },
        input: {
          type: 'object',
          properties: {
            task_id: taskIdProperty,
            summary: { type: 'string', description: '完成报告摘要：做了什么、结果、遗留问题' },
            expected_version: expectedVersionProperty,
          },
          required: ['task_id', 'summary', 'expected_version'],
          additionalProperties: false,
        },
        async execute(input, context) {
          if (!requireSession(context)) return fail('缺少会话身份，无法调用 WorkBoard。');
          const id = String(input.task_id ?? '');
          const result = await callService({
            method: 'POST', path: `/agent/tasks/${encodeURIComponent(id)}/completion`, context,
            body: { summary: input.summary, expected_version: input.expected_version },
          });
          if (result.status !== 200) return fail(errorMessage(result.body));
          return ok('完成报告已提交，任务进入“待审核”。提醒用户在 WorkBoard 面板中审核。');
        },
      });
    });
  },
} as { id: string; setup: (ctx: PluginContext) => Promise<void> };
