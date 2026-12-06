/**
 * Agent WorkBoard Panel（OpenChamber 侧边栏界面）。
 * 所有业务数据通过宿主代理（serviceRequest）访问 Service，不直接接触 SQLite。
 */
import { connectHost, HostRequestError, type GuestProject, type GuestSessionRecord, type HostClient } from '@openchamber/sdk';
import {
  applyHostReady, mountBadge, mountBanner, mountButton, mountCheckbox, mountSearchField, mountSelect, mountSpinner, mountTextField,
  type ButtonSize, type ButtonVariant,
} from '@openchamber/sdk/ui';
import {
  ACTIVITY_LABELS, attachUrlFor, pickableSessions, resolveProjectTarget, sessionTitle,
} from './session-picker';
import {
  COMPLETED_PREVIEW, COMPLETED_PAGE_SIZE, DOCK_PAGE_SIZE, TASK_PAGE_SIZE,
  hasMoreTasks, mergeTaskRows, rebuildTaskRows, statusHeadCount,
} from './task-paging';

// ---------- 基础 DOM 辅助 ----------

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  return node;
};

const text = (parent: Element, value: string, cls = ''): HTMLElementTagNameMap['span'] => {
  const node = h('span', cls);
  node.textContent = value;
  parent.append(node);
  return node;
};

const clearNode = (node: Element): void => { while (node.firstChild) node.removeChild(node.firstChild); };

// 任务描述与完成报告是纯文本，但常包含轻量 Markdown。只解析粗体、行内代码、
// 列表和代码块，全部通过 DOM 节点构建，不执行 HTML，避免注入风险。
const INLINE_RE = /(\*\*[^*\n]+?\*\*|`[^`\n]+`)/g;

const appendInline = (parent: Element, value: string): void => {
  let last = 0;
  for (const match of value.matchAll(INLINE_RE)) {
    const index = match.index ?? 0;
    if (index > last) parent.append(document.createTextNode(value.slice(last, index)));
    const token = match[0];
    if (token.startsWith('**')) {
      const strong = h('strong');
      strong.textContent = token.slice(2, -2);
      parent.append(strong);
    } else {
      const code = h('code');
      code.textContent = token.slice(1, -1);
      parent.append(code);
    }
    last = index + token.length;
  }
  if (last < value.length) parent.append(document.createTextNode(value.slice(last)));
};

const renderMarkdown = (container: HTMLElement, source: string): void => {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let list: HTMLUListElement | null = null;
  let inCode = false;
  let codeLines: string[] = [];
  const closeList = (): void => { list = null; };
  const flushCode = (): void => {
    if (codeLines.length === 0) return;
    const pre = h('pre');
    const code = h('code');
    code.textContent = codeLines.join('\n');
    pre.append(code);
    container.append(pre);
    codeLines = [];
  };
  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (line.trim().startsWith('```')) {
      closeList();
      if (inCode) { flushCode(); inCode = false; }
      else { inCode = true; codeLines = []; }
      continue;
    }
    if (inCode) { codeLines.push(rawLine); continue; }
    if (!line.trim()) { closeList(); continue; }
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    if (heading) {
      closeList();
      const node = h('div', 'wb-md-heading');
      appendInline(node, heading[1]);
      container.append(node);
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    if (bullet) {
      if (!list) {
        list = h('ul');
        container.append(list);
      }
      const item = h('li');
      appendInline(item, bullet[1]);
      list.append(item);
      continue;
    }
    closeList();
    const paragraph = h('p');
    appendInline(paragraph, line);
    container.append(paragraph);
  }
  closeList();
  if (inCode) flushCode();
};

const projectLabel = (value: string): string => {
  const trimmed = value.replace(/[\\/]+$/, '');
  return trimmed.split(/[\\/]/).pop() || value;
};

/** 与 service 保持一致：同一目录的不同写法归并成一个项目。 */
const projectKey = (value: string): string => value.trim().replace(/\\/g, '/').replace(/\/+$/, '');

const bindClickable = (node: HTMLElement, label: string, action: () => void): void => {
  node.setAttribute('role', 'button');
  node.tabIndex = 0;
  node.setAttribute('aria-label', label);
  node.addEventListener('click', action);
  node.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      action();
    }
  });
};


const fmtTime = (iso: string | null | undefined): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
};

// 看板卡片空间有限：当天只显示时分，跨天显示月/日。
const fmtCardTime = (iso: string | null | undefined): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const now = new Date();
  const sameDay = date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
  return date.toLocaleString(undefined, sameDay
    ? { hour: '2-digit', minute: '2-digit' }
    : { month: '2-digit', day: '2-digit' });
};

// ---------- 常量 ----------

const STATUS_LABELS: Record<string, string> = {
  pending: '待处理', in_progress: '进行中', pending_review: '待审核',
  completed: '已完成', cancelled: '已取消', blocked: '受阻',
};
const STATUS_TONES: Record<string, 'neutral' | 'info' | 'success' | 'warning' | 'error'> = {
  pending: 'neutral', in_progress: 'info', pending_review: 'warning',
  completed: 'success', cancelled: 'neutral', blocked: 'error',
};
// 待审核不占看板列：审核项只出现在顶栏「待审核」抽屉里。
const STATUS_ORDER = ['pending', 'in_progress', 'blocked', 'completed'];
const PRIORITY_LABELS: Record<string, string> = { low: '低', normal: '普通', high: '高', urgent: '紧急' };

const iconSvg = (inner: string): string => (
  `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`
);
const STATUS_ICONS: Record<string, string> = {
  pending: iconSvg('<circle cx="12" cy="12" r="9" stroke-dasharray="3.5 3.5"/>'),
  in_progress: iconSvg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>'),
  blocked: iconSvg('<circle cx="12" cy="12" r="9"/><path d="M12 8v4.5"/><path d="M12 16h.01"/>'),
  pending_review: iconSvg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>'),
  completed: iconSvg('<circle cx="12" cy="12" r="9"/><path d="m8.3 12.4 2.6 2.6 4.8-5.4"/>'),
};
// ---------- 类型 ----------

type TaskRow = {
  id: string; task_key: string; title: string; description: string;
  original_title: string; original_description: string;
  project: string | null; priority: string; status: string;
  progress: number; version: number; created_by: string;
  requirement_url: string | null; requirement_doc_url: string | null; blocker: string | null; todo: string | null;
  created_at: string; updated_at: string; deleted_at: string | null;
  tags?: string[];
  session_count?: number;
};
type TagOption = { name: string; n: number };
type SessionRow = {
  id: string; task_id: string; session_id: string; session_title: string | null;
  directory: string | null; state: string; linked_at: string; last_seen_at: string | null; unlinked_at: string | null;
};
type RequestRow = {
  id: string; kind: string; task_id: string | null; payload: string; reason: string | null;
  status: string; requested_by: string; created_at: string;
  task_key?: string | null; task_title?: string | null;
  decided_at: string | null; decided_note: string | null;
};
type ReportRow = {
  id: string; task_id: string; summary: string; status: string; submitted_by: string;
  status_before: string; created_at: string; decided_at: string | null; decided_note: string | null;
  task_key?: string; task_title?: string;
};
type BackupRow = { name: string; size: number; mtime: string };
type Overview = {
  counts: Record<string, number>; pendingRequests: number; pendingReports: number;
  projects: { project: string; n: number }[];
  trashed: number;
};
type TaskDetail = {
  task: TaskRow; tags: string[]; sessions: SessionRow[];
  revisions: { id: string; version: number; created_by: string; reason: string | null; created_at: string }[];
  reports: ReportRow[]; pending_requests: RequestRow[];
};

// ---------- 状态 ----------

const state = {
  health: null as { db: string } | null,
  serviceError: null as string | null,
  overview: null as Overview | null,
  tasks: [] as TaskRow[],
  detail: null as TaskDetail | null,
  editingDetail: false,
  completingDetail: false,
  focusDetail: false,
  requestPreview: null as RequestRow | null,
  focusRequest: false,
  trash: [] as TaskRow[],
  reviews: { requests: [] as RequestRow[], reports: [] as ReportRow[] },
  backups: [] as BackupRow[],
  tagLibrary: [] as TagOption[],
  projectFilter: '', priorityFilter: 'all', tagFilter: '', query: '',
  dock: 'trash' as 'trash' | 'cancelled' | 'completed' | 'backups',
  directory: null as string | null,
  projects: [] as GuestProject[],
  projectsLoaded: false,
  projectsFailed: false,
  projectsSignature: '',
  sessionPickerOpen: false,
  newProjectPreset: '' as string,
  showNewTask: false,
  focusNewTask: false,
  showReviews: false,
};

// ---------- 宿主连接 ----------

const host: HostClient = connectHost();

const svc = async <T>(
  method: string,
  path: string,
  options?: { query?: Record<string, string | undefined>; body?: unknown },
): Promise<T> => {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(options?.query ?? {})) {
    if (value !== undefined && value !== '') query[key] = value;
  }
  const result = await host.serviceRequest({
    method, path,
    query: Object.keys(query).length ? query : undefined,
    body: options?.body === undefined ? undefined : JSON.stringify(options.body),
  } as Parameters<HostClient['serviceRequest']>[0]);
  let parsed: unknown = null;
  try { parsed = JSON.parse(result.body); } catch { parsed = null; }
  const body = parsed as { error?: { message?: string } } | null;
  if (result.status >= 400) {
    throw new Error(body?.error?.message ?? `服务返回 HTTP ${result.status}`);
  }
  return (parsed ?? {}) as T;
};

const toast = (kind: 'info' | 'success' | 'error', message: string): void => {
  void host.toast({ kind, message }).catch(() => undefined);
};

// ---------- 刷新 ----------

let refreshTimer: ReturnType<typeof setTimeout> | null = null;

const scheduleRefresh = (): void => {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => { void refresh({ silent: true }); }, 250);
};

const fetchTaskPage = async (status: string, offset: number, limit: number): Promise<TaskRow[]> =>
  svc<TaskRow[]>('GET', '/api/tasks', {
    query: { status, limit: String(limit), offset: String(offset) },
  });

const statusLoaded = (status: string): number =>
  state.tasks.filter((task) => task.status === status).length;

const statusTotal = (status: string): number => {
  const total = state.overview?.counts?.[status];
  return typeof total === 'number' ? total : statusLoaded(status);
};

const loadMoreStatus = (status: string): void => {
  void run(async () => {
    const loaded = statusLoaded(status);
    if (!hasMoreTasks(loaded, statusTotal(status))) return;
    const page = await fetchTaskPage(status, loaded, TASK_PAGE_SIZE);
    state.tasks = mergeTaskRows(state.tasks, page);
    renderBody();
  });
};

const loadMoreTrash = (): void => {
  void run(async () => {
    const total = state.overview?.trashed ?? state.trash.length;
    if (!hasMoreTasks(state.trash.length, total)) return;
    const page = await svc<TaskRow[]>('GET', '/api/tasks', {
      query: { trash: '1', limit: String(DOCK_PAGE_SIZE), offset: String(state.trash.length) },
    });
    state.trash = mergeTaskRows(state.trash, page);
    renderBody();
  });
};

const refresh = async (options?: { silent?: boolean }): Promise<void> => {
  state.serviceError = null;
  try {
    const health = await svc<{ db: string }>('GET', '/health');
    state.health = health;
    if (health.db !== 'sqlite') {
      state.serviceError = '当前宿主运行时缺少 node:sqlite，业务数据不可用。请升级 OpenChamber 后重试。';
    }
  } catch (error) {
    state.serviceError = describeServiceError(error);
    if (!options?.silent) toast('error', state.serviceError);
    render();
    return;
  }
  const jobs: Promise<void>[] = [];
  jobs.push(svc<Overview>('GET', '/api/overview').then((data) => { state.overview = data; }).catch(() => undefined));
  jobs.push((async () => {
    const previousLoaded = new Map<string, number>();
    for (const task of state.tasks) {
      previousLoaded.set(task.status, (previousLoaded.get(task.status) ?? 0) + 1);
    }
    const statuses = ['pending', 'in_progress', 'blocked', 'pending_review', 'completed', 'cancelled'];
    const firstLimit = (status: string): number => {
      const base = status === 'completed'
        ? COMPLETED_PREVIEW
        : status === 'cancelled'
          ? DOCK_PAGE_SIZE
          : TASK_PAGE_SIZE;
      return Math.min(500, Math.max(base, previousLoaded.get(status) ?? 0));
    };
    const results = await Promise.allSettled(
      statuses.map((status) => fetchTaskPage(status, 0, firstLimit(status))),
    );
    const pages = results.map((result, index) => ({
      status: statuses[index],
      rows: result.status === 'fulfilled' ? result.value : null,
    }));
    state.tasks = rebuildTaskRows(state.tasks, pages);
  })().catch(() => undefined));
  jobs.push(svc<{ requests: RequestRow[]; reports: ReportRow[] }>('GET', '/api/reviews')
    .then((data) => { state.reviews = data; }).catch(() => undefined));
  const trashLimit = Math.min(500, Math.max(DOCK_PAGE_SIZE, state.trash.length));
  jobs.push(svc<TaskRow[]>('GET', '/api/tasks', { query: { trash: '1', limit: String(trashLimit), offset: '0' } })
    .then((data) => { state.trash = data; }).catch(() => undefined));
  jobs.push(svc<BackupRow[]>('GET', '/api/backups').then((data) => { state.backups = data; }).catch(() => undefined));
  jobs.push(svc<TagOption[]>('GET', '/api/tags').then((data) => { state.tagLibrary = data; }).catch(() => undefined));
  if (state.detail) {
    const id = state.detail.task.id;
    jobs.push(svc<TaskDetail>('GET', `/api/tasks/${id}`).then((data) => { state.detail = data; }).catch(() => undefined));
  }
  await Promise.all(jobs);
  const pending = (state.overview?.pendingRequests ?? 0) + (state.overview?.pendingReports ?? 0);
  void host.setBadge(pending > 0 ? pending : null).catch(() => undefined);
  render();
};

const describeServiceError = (error: unknown): string => {
  if (error instanceof HostRequestError) {
    if (error.code === 'NO_SERVICE') return '本地服务未启动或未授权。请在 设置 → 扩展 中允许 Agent WorkBoard 的本地服务后重试。';
    if (error.code === 'SERVICE_FAILED') return '本地服务进程启动失败。请检查扩展日志或重新安装。';
    if (error.code === 'REQUEST_FAILED') return '本地服务没有响应，请稍后重试。';
    const detail = error.message && error.message !== error.code ? `：${error.message}` : '';
    return `宿主拒绝请求：${error.code}${detail}`;
  }
  return error instanceof Error ? error.message : String(error);
};

// ---------- 布局骨架 ----------

const rootEl = document.getElementById('root')!;

const shell = h('div', 'wb-shell');
const topbar = h('div', 'wb-topbar');
const topbarStart = h('div', 'wb-topbar-start');
const topbarEnd = h('div', 'wb-topbar-end');
const contentEl = h('div', 'wb-content');
shell.append(topbar, contentEl);
const modalRoot = h('div', 'wb-modal-root');
const newTaskRoot = h('div', 'wb-modal-root');
const requestRoot = h('div', 'wb-modal-root');
const reviewRoot = h('div', 'wb-review-root');
const sessionPickerRoot = h('div', 'wb-modal-root');
rootEl.append(shell, modalRoot, newTaskRoot, requestRoot, reviewRoot, sessionPickerRoot);

const WARN_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';
const REFRESH_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
const CLOSE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12"/><path d="M18 6 6 18"/></svg>';
const CHAT_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.8-.8L3 21l1.9-4.2A8.4 8.4 0 1 1 21 11.5Z"/></svg>';
const OPEN_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>';
const CHECK_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8.3 12.4 2.6 2.6 4.8-5.4"/></svg>';

const pendingReviews = (): { requests: RequestRow[]; reports: ReportRow[] } => ({
  requests: state.reviews.requests.filter((request) => request.status === 'pending'),
  reports: state.reviews.reports.filter((report) => report.status === 'pending'),
});

const paintTopbar = (): void => {
  clearNode(topbar);
  clearNode(topbarStart);
  clearNode(topbarEnd);
  topbar.append(topbarStart, topbarEnd);

  const searchRoot = h('div', 'wb-topbar-search');
  topbarStart.append(searchRoot);
  mountSearchField(searchRoot, {
    value: state.query,
    placeholder: '搜索任务…',
    onChange: (value) => { state.query = value; renderBody(); },
  });

  const projectGroups = new Map<string, { project: string; n: number }>();
  for (const p of state.overview?.projects ?? []) {
    const key = projectKey(p.project);
    const existing = projectGroups.get(key);
    if (existing) existing.n += p.n;
    else projectGroups.set(key, { project: p.project, n: p.n });
  }
  const projectList = [...projectGroups.values()];
  const labelCount = new Map<string, number>();
  for (const p of projectList) {
    const label = projectLabel(p.project);
    labelCount.set(label, (labelCount.get(label) ?? 0) + 1);
  }
  const projectOptions = projectList.map((p) => {
    const label = projectLabel(p.project);
    // 同名目录只在真冲突时才显示完整路径，平时保持短名。
    const shown = (labelCount.get(label) ?? 0) > 1 ? p.project : label;
    return { id: p.project, label: shown, hint: `${p.n} 个任务` };
  });
  const selectedProject = state.projectFilter
    ? projectGroups.get(projectKey(state.projectFilter))?.project ?? ''
    : '';
  const projectSelect = mountSelect(topbarStart, {
    value: selectedProject,
    options: [
      { id: '', label: '全部项目' },
      ...projectOptions,
    ],
    onChange: (id) => {
      state.projectFilter = id;
      projectSelect.update({ value: id });
      renderBody();
    },
  });
  const prioritySelect = mountSelect(topbarStart, {
    value: state.priorityFilter,
    options: [
      { id: 'all', label: '全部优先级' },
      ...Object.entries(PRIORITY_LABELS).map(([id, label]) => ({ id, label })),
    ],
    onChange: (id) => {
      state.priorityFilter = id || 'all';
      prioritySelect.update({ value: state.priorityFilter });
      renderBody();
    },
  });
  const tagSelect = mountSelect(topbarStart, {
    value: state.tagFilter,
    options: [
      { id: '', label: '全部标签' },
      ...state.tagLibrary.map((tag) => ({ id: tag.name, label: tag.name, hint: `${tag.n} 个任务` })),
    ],
    searchable: true,
    searchPlaceholder: '搜索标签…',
    onChange: (id) => {
      state.tagFilter = id;
      tagSelect.update({ value: id });
      renderBody();
    },
  });

  const { requests, reports } = pendingReviews();
  const reviewCount = requests.length + reports.length;
  const reviewBtn = h('button', `wb-review-btn${state.showReviews ? ' is-open' : ''}${reviewCount === 0 ? ' is-empty' : ''}`);
  reviewBtn.type = 'button';
  reviewBtn.setAttribute('aria-expanded', String(state.showReviews));
  reviewBtn.setAttribute('aria-controls', 'wb-review-drawer');
  reviewBtn.title = reviewCount > 0 ? `待审核 ${reviewCount} 项` : '没有待审核的事项';
  reviewBtn.innerHTML = '<span class="wb-review-dot" aria-hidden="true"></span>';
  text(reviewBtn, '待审核', 'wb-review-label');
  if (reviewCount > 0) text(reviewBtn, reviewCount > 9 ? '9+' : String(reviewCount), 'wb-review-count');
  reviewBtn.addEventListener('click', () => {
    if (state.showReviews) closeReviews();
    else openReviews();
  });
  topbarEnd.append(reviewBtn);

  const bad = state.serviceError !== null || (state.health !== null && state.health.db !== 'sqlite');
  if (bad) {
    const health = h('span', 'wb-health warn');
    health.title = state.serviceError ?? '存储不可用（无 node:sqlite）';
    health.setAttribute('aria-label', '本地服务异常');
    health.innerHTML = WARN_SVG;
    text(health, '服务异常', 'wb-health-text');
    topbarEnd.append(health);
  }
  const refreshBtn = h('button', 'wb-icon-btn');
  refreshBtn.type = 'button';
  refreshBtn.title = '刷新';
  refreshBtn.setAttribute('aria-label', '刷新');
  refreshBtn.innerHTML = REFRESH_SVG;
  refreshBtn.addEventListener('click', () => {
    if (refreshBtn.disabled) return;
    refreshBtn.disabled = true;
    refreshBtn.classList.add('is-loading');
    void refresh();
  });
  topbarEnd.append(refreshBtn);
  mountButton(topbarEnd, {
    label: '新建任务',
    onClick: openNewTask,
  });
};

const openReviews = (): void => {
  state.showReviews = true;
  render();
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>('.wb-review-close')?.focus();
  });
};

const closeReviews = (): void => {
  if (!state.showReviews) return;
  state.showReviews = false;
  reviewScrollTop = 0;
  render();
  requestAnimationFrame(() => {
    document.querySelector<HTMLButtonElement>('.wb-review-btn')?.focus();
  });
};

const renderBody = (): void => {
  clearNode(contentEl);
  if (state.serviceError) {
    mountBanner(contentEl, { tone: 'error', title: '无法访问 WorkBoard 服务', body: state.serviceError });
    return;
  }
  renderBoard();
};

/** 顶栏是 sticky 的；抽屉从顶栏下方开始，用变量同步它的高度。 */
const syncBarHeight = (): void => {
  document.documentElement.style.setProperty('--wb-bar-h', `${Math.round(topbar.getBoundingClientRect().height)}px`);
};

const render = (): void => {
  const modalOpen = Boolean(state.detail || state.showNewTask || state.requestPreview);
  document.body.classList.toggle('wb-modal-open', modalOpen);
  shell.toggleAttribute('inert', modalOpen);
  paintTopbar();
  syncBarHeight();
  renderBody();
  renderDetailModal();
  renderNewTaskModal();
  renderRequestPreviewModal();
  renderSessionPicker();
  renderReviewDrawer();
};

// ---------- 卡片辅助 ----------

const card = (parent: Element, title?: string, cls = ''): HTMLDivElement => {
  const node = h('div', `wb-card ${cls}`.trim());
  if (title) {
    const head = h('div', 'wb-card-title');
    text(head, title);
    node.append(head);
  }
  parent.append(node);
  return node;
};

const row = (parent: Element, cls = ''): HTMLDivElement => {
  const node = h('div', `wb-row ${cls}`.trim());
  parent.append(node);
  return node;
};

const statusBadge = (parent: Element, status: string): void => {
  mountBadge(parent, { label: STATUS_LABELS[status] ?? status, tone: STATUS_TONES[status] ?? 'neutral' });
};

/** 单行内联进度：细条 + 百分比同线居中，避免两行堆叠导致基线错位。 */
const progressInline = (parent: Element, value: number, status?: string): HTMLDivElement => {
  const wrap = h('div', 'wb-progress-inline');
  if (status) wrap.dataset.status = status;
  const track = h('div', 'wb-progress-track');
  const fill = h('div', 'wb-progress-fill');
  fill.style.width = `${Math.min(100, Math.max(0, value))}%`;
  track.append(fill);
  wrap.append(track);
  text(wrap, `${Math.min(100, Math.max(0, Math.round(value)))}%`, 'wb-progress-num');
  parent.append(wrap);
  return wrap;
};

/** 优先级竖条 + 文字，卡片和详情共用。 */
const priorityChip = (priority: string): HTMLSpanElement => {
  const chip = h('span', `wb-card-prio wb-card-prio-${priority}`);
  chip.title = `优先级：${PRIORITY_LABELS[priority] ?? priority}`;
  const glyph = h('span', `wb-prio wb-prio-${priority}`);
  glyph.setAttribute('role', 'img');
  glyph.setAttribute('aria-label', chip.title);
  glyph.append(h('i'), h('i'), h('i'));
  chip.append(glyph);
  text(chip, PRIORITY_LABELS[priority] ?? priority, 'wb-card-prio-label');
  return chip;
};

const busy = (message: string): HTMLElement => {
  const wrap = h('div', 'wb-busy');
  mountSpinner(wrap, { label: message });
  return wrap;
};

// 不可逆操作先点一次进入确认态，第二次才执行。
const confirmButton = (
  parent: Element,
  options: {
    label: string; confirmLabel: string;
    variant?: ButtonVariant; size?: ButtonSize;
    onConfirm: () => Promise<void>;
  },
): void => {
  let armed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const handle = mountButton(parent, {
    label: options.label,
    variant: options.variant,
    size: options.size,
    onClick: () => {
      if (!armed) {
        armed = true;
        handle.update({ label: options.confirmLabel });
        timer = setTimeout(() => {
          armed = false;
          handle.update({ label: options.label });
        }, 4000);
        return;
      }
      if (timer) clearTimeout(timer);
      armed = false;
      handle.update({ label: options.label, loading: true });
      void options.onConfirm().catch((error: unknown) => {
        handle.update({ label: options.label, loading: false });
        toast('error', describeServiceError(error));
      });
    },
  });
};

const section = (parent: Element, title: string): HTMLDivElement => {
  const node = h('div', 'wb-section');
  const head = h('div', 'wb-section-head');
  text(head, title);
  node.append(head);
  parent.append(node);
  return node;
};

// ---------- 标签编辑器 ----------

type TagEditorHandle = {
  getTags: () => string[];
  /** 保存任务前调用：把表单里改过名的标签同步到所有任务。 */
  applyGlobalRenames: () => Promise<void>;
};

const cleanTagName = (value: string): string => value.replace(/\s+/g, ' ').trim().slice(0, 40);
const tagCountOf = (name: string): number => state.tagLibrary.find((tag) => tag.name === name)?.n ?? 0;

const mountTagEditor = (
  parent: Element,
  options: { value: string[]; onChange: (tags: string[]) => void },
): TagEditorHandle => {
  let selected = options.value.filter(Boolean);
  let pendingRenames: { from: string; to: string }[] = [];
  let menuOpen = false;
  let query = '';
  let editingIndex: number | null = null;
  let editingValue = '';
  let confirmDelete = false;
  let deleting = false;

  const wrap = h('div', 'wb-tag-field');
  const label = h('div', 'wb-tag-label');
  label.textContent = '标签';
  const combo = h('div', 'wb-tag-combo');
  const box = h('div', 'wb-tag-box');
  const input = h('input', 'wb-tag-input');
  input.type = 'text';
  input.placeholder = '添加标签…';
  input.setAttribute('aria-label', '添加标签');
  input.setAttribute('aria-expanded', 'false');
  const menu = h('div', 'wb-tag-menu wb-hidden');
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', '标签列表');
  const hint = h('div', 'wb-tag-hint wb-hidden');
  box.append(input);
  combo.append(box, menu);
  wrap.append(label, combo, hint);
  parent.append(wrap);

  const change = (): void => { options.onChange([...selected]); };
  const exists = (name: string): boolean => state.tagLibrary.some((tag) => tag.name === name);

  const cancelPending = (name: string): void => {
    pendingRenames = pendingRenames.filter((rename) => rename.to !== name);
  };

  const renderHint = (): void => {
    clearNode(hint);
    if (editingIndex === null) {
      hint.classList.add('wb-hidden');
      confirmDelete = false;
      return;
    }
    const name = selected[editingIndex];
    const source = pendingRenames.find((rename) => rename.to === name)?.from ?? name;
    const count = tagCountOf(source);
    hint.classList.remove('wb-hidden');
    const message = count === 0
      ? '新标签，保存任务时创建。'
      : count > 1 ? `保存后会同步到 ${count} 个任务。` : '仅当前任务使用。';
    text(hint, message, 'wb-tag-hint-text');
    if (count > 0) {
      const remove = h('button', 'wb-tag-delete');
      remove.type = 'button';
      remove.textContent = confirmDelete ? `确认删除（影响 ${count} 个任务）` : '删除此标签';
      remove.disabled = deleting;
      remove.addEventListener('click', () => {
        if (!confirmDelete) {
          confirmDelete = true;
          renderHint();
          return;
        }
        void performDelete(source);
      });
      hint.append(remove);
    }
  };

  const performDelete = async (source: string): Promise<void> => {
    if (deleting) return;
    const currentName = editingIndex === null ? '' : selected[editingIndex];
    deleting = true;
    try {
      const result = await svc<{ removed: number }>('POST', '/api/tags/delete', { body: { name: source } });
      state.tagLibrary = state.tagLibrary.filter((tag) => tag.name !== source);
      selected = selected.filter((tag) => tag !== source && tag !== currentName);
      pendingRenames = pendingRenames.filter((rename) => rename.from !== source
        && rename.to !== source && rename.to !== currentName);
      editingIndex = null;
      confirmDelete = false;
      toast('success', `已删除标签「${source}」（${result.removed} 个任务）`);
      change();
      renderChips();
      if (menuOpen) renderMenu();
    } catch (error) {
      toast('error', describeServiceError(error));
    } finally {
      deleting = false;
    }
  };

  const removeTag = (index: number): void => {
    if (index < 0 || index >= selected.length) return;
    const [name] = selected.splice(index, 1);
    cancelPending(name);
    if (editingIndex === index) editingIndex = null;
    else if (editingIndex !== null && editingIndex > index) editingIndex -= 1;
    change();
    renderChips();
    if (menuOpen) renderMenu();
  };

  const commitEdit = (index: number, raw: string): void => {
    const oldName = selected[index];
    const name = cleanTagName(raw);
    editingIndex = null;
    if (!name || name === oldName) { renderChips(); return; }
    if (/[,，]/.test(name)) {
      toast('error', '标签名不能包含逗号');
      renderChips();
      return;
    }
    const pending = pendingRenames.find((rename) => rename.to === oldName);
    if (pending) {
      if (pending.from === name) pendingRenames = pendingRenames.filter((rename) => rename !== pending);
      else pending.to = name;
    } else if (exists(oldName)) {
      pendingRenames.push({ from: oldName, to: name });
    }
    const next = [...selected];
    next[index] = name;
    selected = next.filter((tag, tagIndex) => next.indexOf(tag) === tagIndex);
    change();
    renderChips();
    if (menuOpen) renderMenu();
  };

  const renderChips = (): void => {
    for (const child of Array.from(box.children)) {
      if (child !== input) child.remove();
    }
    selected.forEach((name, index) => {
      if (editingIndex === index) {
        const chip = h('span', 'wb-tag-chip wb-tag-chip-edit');
        const editor = h('input', 'wb-tag-chip-input');
        editor.type = 'text';
        editor.value = editingValue;
        editor.setAttribute('aria-label', '编辑标签');
        let finished = false;
        const finish = (commit: boolean): void => {
          if (finished) return;
          finished = true;
          if (commit) commitEdit(index, editor.value);
          else { editingIndex = null; renderChips(); }
        };
        editor.addEventListener('input', () => { editingValue = editor.value; });
        editor.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') { event.preventDefault(); finish(true); }
          else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); }
        });
        editor.addEventListener('blur', () => finish(true));
        chip.append(editor);
        box.insertBefore(chip, input);
        requestAnimationFrame(() => { editor.focus(); editor.select(); });
        return;
      }
      const chip = h('span', 'wb-tag-chip');
      const nameButton = h('button', 'wb-tag-chip-name');
      nameButton.type = 'button';
      nameButton.textContent = name;
      nameButton.title = tagCountOf(name) > 0 ? `已被 ${tagCountOf(name)} 个任务使用，点击改名` : '点击改名';
      nameButton.addEventListener('click', (event) => {
        event.stopPropagation();
        closeMenu();
        query = '';
        input.value = '';
        editingIndex = index;
        editingValue = name;
        confirmDelete = false;
        renderChips();
      });
      const remove = h('button', 'wb-tag-chip-x');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `移除标签 ${name}`);
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        removeTag(index);
      });
      chip.append(nameButton, remove);
      box.insertBefore(chip, input);
    });
    renderHint();
  };

  const addTag = (raw: string): void => {
    const name = cleanTagName(raw);
    if (!name) return;
    if (/[,，]/.test(name)) { toast('error', '标签名不能包含逗号'); return; }
    if (!selected.includes(name)) {
      selected = [...selected, name];
      change();
      renderChips();
    }
    query = '';
    input.value = '';
    if (menuOpen) renderMenu();
    input.focus();
  };

  const toggleTag = (name: string): void => {
    const index = selected.indexOf(name);
    if (index >= 0) removeTag(index);
    else addTag(name);
  };

  const renderMenu = (): void => {
    clearNode(menu);
    const keyword = query.trim();
    const normalized = keyword.toLowerCase();
    const options = state.tagLibrary
      .filter((tag) => tag.n > 0 && tag.name.toLowerCase().includes(normalized))
      .slice(0, 8);
    const help = h('div', 'wb-tag-menu-hint');
    help.textContent = '选择已有标签，或输入新名称后按 Enter 创建';
    menu.append(help);
    if (options.length === 0 && !keyword) {
      text(menu, '还没有标签，输入名称即可创建。', 'wb-tag-empty');
    }
    for (const option of options) {
      const on = selected.includes(option.name);
      const item = h('button', `wb-tag-option${on ? ' is-selected' : ''}`);
      item.type = 'button';
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(on));
      const mark = h('span', 'wb-tag-mark');
      mark.textContent = on ? '✓' : '';
      item.append(mark);
      text(item, option.name, 'wb-tag-name');
      text(item, `${option.n} 个任务`, 'wb-tag-count');
      item.addEventListener('click', (event) => { event.preventDefault(); toggleTag(option.name); });
      menu.append(item);
    }
    if (keyword && !state.tagLibrary.some((tag) => tag.name.toLowerCase() === normalized)) {
      const create = h('button', 'wb-tag-create');
      create.type = 'button';
      text(create, '＋');
      text(create, `创建「${keyword}」`, 'wb-tag-create-label');
      text(create, '回车添加', 'wb-tag-count');
      create.addEventListener('click', (event) => { event.preventDefault(); addTag(keyword); });
      menu.append(create);
    }
  };

  const onOutside = (event: MouseEvent): void => {
    if (!wrap.contains(event.target as Node)) closeMenu();
  };

  const openMenu = (): void => {
    if (menuOpen) return;
    menuOpen = true;
    menu.classList.remove('wb-hidden');
    box.classList.add('is-open');
    input.setAttribute('aria-expanded', 'true');
    const rect = box.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    menu.classList.toggle('wb-tag-menu-up', spaceBelow < 260 && rect.top > 260);
    document.addEventListener('mousedown', onOutside, true);
    renderMenu();
  };

  const closeMenu = (): void => {
    if (!menuOpen) return;
    menuOpen = false;
    menu.classList.add('wb-hidden');
    box.classList.remove('is-open');
    input.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', onOutside, true);
  };

  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      input.focus();
    }
  });
  box.addEventListener('click', (event) => {
    if (event.target === box) input.focus();
  });
  input.addEventListener('focus', openMenu);
  input.addEventListener('input', () => {
    query = input.value;
    openMenu();
    renderMenu();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (query.trim()) addTag(query);
      else closeMenu();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      input.blur();
    } else if (event.key === 'Backspace' && !input.value && selected.length > 0) {
      event.preventDefault();
      removeTag(selected.length - 1);
    }
  });

  renderChips();

  return {
    getTags: () => [...selected],
    applyGlobalRenames: async (): Promise<void> => {
      for (const rename of [...pendingRenames]) {
        try {
          await svc('POST', '/api/tags/rename', { body: { from: rename.from, to: rename.to } });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (/标签不存在/.test(message)) continue;
          throw error;
        }
      }
      pendingRenames = [];
    },
  };
};

// ---------- 备份 ----------

const loadBackups = async (): Promise<void> => {
  state.backups = await svc<BackupRow[]>('GET', '/api/backups');
  render();
};

const paintBackupList = (list: HTMLElement): void => {
  clearNode(list);
  if (state.backups.length === 0) {
    text(list, '暂无备份。', 'wb-muted');
    return;
  }
  for (const backup of state.backups.slice(0, 14)) {
    const item = h('div', 'wb-backup-item');
    text(item, `${backup.name}（${Math.max(1, Math.round(backup.size / 1024))} KB）`, 'wb-backup-name');
    const ops = row(item, 'wb-backup-ops');
    mountButton(ops, {
      label: '恢复', variant: 'outline', size: 'sm',
      onClick: () => { void run(async () => {
        await svc('POST', '/api/backups/restore', { body: { name: backup.name } });
        toast('success', '备份已恢复，数据已回滚到该时间点');
        await refresh();
      }); },
    });
    confirmButton(ops, {
      label: '删除', confirmLabel: '再次点击确认', size: 'sm',
      onConfirm: async () => {
        await svc('DELETE', `/api/backups/${encodeURIComponent(backup.name)}`);
        toast('info', '备份已删除');
        await loadBackups();
      },
    });
    list.append(item);
  }
};

const openTask = async (id: string): Promise<void> => {
  try {
    state.showNewTask = false;
    state.requestPreview = null;
    state.detail = await svc<TaskDetail>('GET', `/api/tasks/${encodeURIComponent(id)}`);
    state.editingDetail = false;
    state.completingDetail = false;
    state.focusDetail = true;
    render();
  } catch (error) {
    toast('error', describeServiceError(error));
  }
};

/** 在任务所属项目建一个空白会话，并把任务作为附件 chip 挂上，然后关联到任务。 */
const createSessionForTask = async (
  task: TaskRow,
  target: { projectId: string; directory: string },
): Promise<string> => {
  const result = await host.startSession({
    providerId: 'agent-workboard',
    id: task.task_key,
    title: task.title,
    url: attachUrlFor(task.requirement_url, task.requirement_doc_url, task.task_key),
    projectId: target.projectId,
    navigation: 'preserve',
  });
  if (!result.sessionId) {
    throw new Error(result.failure === 'bootstrap-failed'
      ? '创建会话失败：工作区初始化失败'
      : '创建会话失败：OpenChamber 未能建立会话');
  }
  const sessionId = result.sessionId;
  try {
    await svc('POST', `/api/tasks/${encodeURIComponent(task.id)}/sessions`, {
      body: { sessionId, title: null, directory: result.directory ?? target.directory },
    });
  } catch (error) {
    throw new Error(`会话 ${sessionId} 已创建，但关联失败：${describeServiceError(error)}`);
  }
  return sessionId;
};

const renderNewTaskForm = (parent: Element): void => {
  const form = h('div', 'wb-new-task-form');
  parent.append(form);
  let title = '';
  let description = '';
  let project = state.newProjectPreset || state.directory || '';
  let tags: string[] = [];
  let priority = 'normal';
  let requirementUrl = '';
  let requirementDocUrl = '';
  let blocker = '';
  let todo = '';
  const fields = row(form, 'wb-form-grid wb-new-task-grid');
  const titleRoot = h('div', 'wb-grow');
  fields.append(titleRoot);
  mountTextField(titleRoot, {
    label: '标题', value: '', placeholder: '要做什么？',
    onChange: (value) => { title = value; },
  });
  const priorityRoot = h('div');
  fields.append(priorityRoot);
  const prioritySelect = mountSelect(priorityRoot, {
    label: '优先级', value: 'normal',
    options: Object.entries(PRIORITY_LABELS).map(([id, label]) => ({ id, label })),
    onChange: (id) => { priority = id; prioritySelect.update({ value: id }); },
  });
  const descRoot = h('div', 'wb-form-wide');
  fields.append(descRoot);
  mountTextField(descRoot, {
    label: '描述 / 验收标准', value: '', multiline: true, rows: 3,
    placeholder: '背景、要求、完成标准…',
    onChange: (value) => { description = value; },
  });
  const projectRoot = h('div');
  fields.append(projectRoot);
  mountTextField(projectRoot, {
    label: '项目（目录）', value: project, placeholder: 'D:/Project/…',
    onChange: (value) => { project = value; },
  });
  const tagsRoot = h('div');
  fields.append(tagsRoot);
  const tagEditor = mountTagEditor(tagsRoot, { value: [], onChange: (value) => { tags = value; } });
  const refPair = h('div', 'wb-ref-pair');
  fields.append(refPair);
  const requirementRoot = h('div');
  refPair.append(requirementRoot);
  mountTextField(requirementRoot, {
    label: '需求地址', value: '', placeholder: 'https://… 或 REQ-123',
    onChange: (value) => { requirementUrl = value; },
  });
  const requirementDocRoot = h('div');
  refPair.append(requirementDocRoot);
  mountTextField(requirementDocRoot, {
    label: '需求文档地址', value: '', placeholder: 'https://… 或 D:/docs/…',
    onChange: (value) => { requirementDocUrl = value; },
  });
  const blockerRoot = h('div', 'wb-form-wide');
  fields.append(blockerRoot);
  mountTextField(blockerRoot, {
    label: '阻塞点', value: '', multiline: true, rows: 2,
    placeholder: '当前卡在哪里？需要谁提供什么？',
    onChange: (value) => { blocker = value; },
  });
  const todoRoot = h('div', 'wb-form-wide');
  fields.append(todoRoot);
  mountTextField(todoRoot, {
    label: '待办', value: '', multiline: true, rows: 2,
    placeholder: '接下来要做什么？可一行一条。',
    onChange: (value) => { todo = value; },
  });
  const actions = h('div', 'wb-form-actions');
  fields.append(actions);
  mountButton(actions, {
    label: '创建任务',
    onClick: () => { void run(async () => {
      if (!title.trim()) throw new Error('请填写任务标题');
      await tagEditor.applyGlobalRenames();
      await svc('POST', '/api/tasks', {
        body: {
          title, description, project: project || null, priority, tags,
          requirement_url: requirementUrl || undefined,
          requirement_doc_url: requirementDocUrl || undefined,
          blocker: blocker || undefined,
          todo: todo || undefined,
        },
      });
      title = ''; description = ''; tags = []; requirementUrl = ''; requirementDocUrl = ''; blocker = ''; todo = '';
      state.showNewTask = false;
      toast('success', '任务已创建');
      await refresh();
    }); },
  });
  mountButton(actions, {
    label: '取消', variant: 'outline',
    onClick: closeNewTask,
  });
};

const openNewTask = (): void => {
  state.showNewTask = true;
  state.focusNewTask = true;
  render();
};

const closeNewTask = (): void => {
  if (!state.showNewTask) return;
  state.showNewTask = false;
  render();
  requestAnimationFrame(() => {
    document.querySelector<HTMLButtonElement>('.wb-topbar-end .oc-sdk-btn')?.focus();
  });
};

// 新建任务与任务详情使用同一套弹窗骨架，避免两套交互。
const renderNewTaskModal = (): void => {
  if (!state.showNewTask) {
    clearNode(newTaskRoot);
    return;
  }
  // 打开期间不重建：后台刷新不能清掉已输入的标题/描述。
  if (newTaskRoot.childElementCount > 0) return;
  const backdrop = h('div', 'wb-modal-backdrop');
  const modal = h('div', 'wb-modal');
  modal.tabIndex = -1;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', '新建任务');
  const head = h('div', 'wb-modal-head');
  text(head, '新建任务', 'wb-modal-title');
  const close = h('button', 'wb-icon-btn wb-modal-close');
  close.type = 'button';
  close.title = '关闭';
  close.setAttribute('aria-label', '关闭新建任务');
  close.innerHTML = CLOSE_SVG;
  close.addEventListener('click', closeNewTask);
  head.append(close);
  const body = h('div', 'wb-modal-body');
  modal.append(head, body);
  backdrop.append(modal);
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) closeNewTask();
  });
  newTaskRoot.append(backdrop);
  renderNewTaskForm(body);
  if (state.focusNewTask) {
    state.focusNewTask = false;
    requestAnimationFrame(() => {
      modal.querySelector<HTMLInputElement>('input')?.focus();
    });
  }
};

// ---------- 任务详情 ----------

const renderTaskDetail = (container: HTMLElement): void => {
  const detail = state.detail;
  if (!detail) { renderBoard(); return; }
  const task = detail.task;
  const layout = h('div', `wb-detail-layout${state.editingDetail ? ' is-editing' : ''}`);
  container.append(layout);

  if (state.editingDetail) {
    renderTaskEdit(layout, detail);
    return;
  }

  const main = h('div', 'wb-detail-main');
  const aside = h('aside', 'wb-detail-aside');
  layout.append(main, aside);

  text(main, task.title, 'wb-detail-title');
  if (task.description) {
    const desc = h('div', 'wb-detail-desc wb-md');
    renderMarkdown(desc, task.description);
    main.append(desc);
  } else {
    text(main, '暂无描述', 'wb-muted wb-detail-empty');
  }

  if (state.completingDetail) {
    const completeCard = card(main, '提交完成报告', 'wb-complete-card');
    text(completeCard, '提交后任务进入「待审核」，在顶栏「待审核」中批准后才会标记为已完成。', 'wb-muted wb-complete-hint');
    let summary = '';
    const summaryRoot = h('div', 'wb-complete-form');
    completeCard.append(summaryRoot);
    mountTextField(summaryRoot, {
      label: '完成摘要', value: '', multiline: true, rows: 3,
      placeholder: '做了什么、结果如何、有什么遗留…',
      onChange: (value) => { summary = value; },
    });
    const ops = row(completeCard, 'wb-form-actions');
    mountButton(ops, {
      label: '提交',
      onClick: () => { void run(async () => {
        if (!summary.trim()) throw new Error('请填写完成摘要');
        await svc('POST', `/api/tasks/${encodeURIComponent(task.id)}/completion`, {
          body: { summary, expected_version: task.version },
        });
        state.completingDetail = false;
        toast('success', '已提交，等待你在「待审核」中批准');
        await refresh({ silent: true });
      }); },
    });
    mountButton(ops, {
      label: '取消', variant: 'outline',
      onClick: () => { state.completingDetail = false; render(); },
    });
  }

  const linkRow = h('div', 'wb-detail-links');
  const addLink = (label: string, raw: string | null): void => {
    const value = (raw ?? '').trim();
    if (!value) return;
    const item = h('span', 'wb-detail-link-item');
    text(item, label, 'wb-detail-link-label');
    if (/^https?:\/\//i.test(value)) {
      const anchor = h('a', 'wb-detail-link');
      anchor.textContent = value.length > 64 ? `${value.slice(0, 64)}…` : value;
      anchor.href = value;
      anchor.title = value;
      anchor.target = '_blank';
      anchor.rel = 'noreferrer';
      anchor.addEventListener('click', (event) => {
        event.preventDefault();
        void host.openUrl(value).catch((error: unknown) => toast('error', describeServiceError(error)));
      });
      item.append(anchor);
    } else {
      const span = text(item, value, 'wb-detail-link-path');
      span.title = value;
    }
    linkRow.append(item);
  };
  addLink('需求', task.requirement_url);
  addLink('文档', task.requirement_doc_url);
  if (linkRow.childElementCount > 0) main.append(linkRow);

  if (task.blocker) {
    const callout = h('div', 'wb-detail-blocker');
    const labelEl = h('b');
    labelEl.textContent = '阻塞点';
    callout.append(labelEl, document.createTextNode(task.blocker));
    main.append(callout);
  }

  if (task.todo) {
    const callout = h('div', 'wb-detail-todo');
    const labelEl = h('b');
    labelEl.textContent = '待办';
    callout.append(labelEl, document.createTextNode(task.todo));
    main.append(callout);
  }

  // 关联会话（左栏）
  const sessionCount = detail.sessions.length;
  const sessionsCard = section(main, `关联会话（${sessionCount}）`);
  const sessionHead = sessionsCard.querySelector<HTMLElement>('.wb-section-head');
  const sessionAction = h('div', 'wb-section-action');

  const createTarget = state.projectsLoaded
    ? resolveProjectTarget(task.project, state.directory, state.projects)
    : null;
  const createWrap = h('div');
  createWrap.title = createTarget?.kind === 'ok'
    ? '在任务所属项目新建空白会话'
    : createTarget?.kind === 'project-not-open'
      ? `任务所属项目未在 OpenChamber 中打开：${createTarget.project}`
      : '需要先在 OpenChamber 打开项目，才能新建会话';
  sessionAction.append(createWrap);
  let creatingSession = false;
  const createButton = mountButton(createWrap, {
    label: '新建会话', variant: 'outline', size: 'xs',
    disabled: state.projectsLoaded && createTarget?.kind !== 'ok',
    onClick: () => {
      if (creatingSession) return;
      if (!state.projectsLoaded || createTarget?.kind !== 'ok') {
        toast('error', createWrap.title || '无法新建会话');
        return;
      }
      const target = createTarget;
      creatingSession = true;
      createButton.update({ loading: true, disabled: true });
      void (async () => {
        try {
          const sessionId = await createSessionForTask(task, target);
          toast('success', '会话已创建并关联');
          await openTask(task.id);
          try {
            await host.openSession(sessionId);
          } catch (error) {
            toast('error', `会话已关联，但打开失败：${describeServiceError(error)}`);
          }
        } catch (error) {
          toast('error', describeServiceError(error));
        } finally {
          creatingSession = false;
          createButton.update({ loading: false, disabled: createTarget?.kind !== 'ok' });
        }
      })();
    },
  });

  mountButton(sessionAction, {
    label: '关联会话', variant: 'outline', size: 'xs',
    onClick: openSessionPicker,
  });
  sessionHead?.append(sessionAction);
  if (sessionCount === 0) {
    text(sessionsCard, '暂无关联会话。Agent 处理任务时自动关联，也可手动添加。', 'wb-muted');
  } else {
    const list = h('div', 'wb-session-list');
    for (const s of detail.sessions) {
      const item = h('div', 'wb-session-item');
      const line = h('div', 'wb-session-line');
      const titleEl = text(line, s.session_title ?? '未命名会话', 'wb-session-title');
      titleEl.title = s.session_id;
      const state = h('span', `wb-session-state wb-session-state-${s.state}`);
      state.append(h('i', 'wb-session-dot'));
      state.append(document.createTextNode(
        s.state === 'active' ? '活跃' : s.state === 'unlinked' ? '已解除' : '已失效',
      ));
      line.append(state);
      if (s.last_seen_at) {
        const timeEl = text(line, `· ${fmtTime(s.last_seen_at)}`, 'wb-time');
        timeEl.title = `最近活跃 ${fmtTime(s.last_seen_at)}`;
      }
      const ops = h('div', 'wb-session-ops');
      if (s.session_id.startsWith('ses_')) {
        mountButton(ops, { label: '打开会话', variant: 'outline', size: 'xs', onClick: () => {
          void host.openSession(s.session_id).catch((error: unknown) => toast('error', describeServiceError(error)));
        } });
      }
      mountButton(ops, {
        label: '解除关联', variant: 'outline', size: 'xs',
        onClick: () => { void run(async () => {
          await svc('DELETE', `/api/tasks/${encodeURIComponent(task.id)}/sessions/${encodeURIComponent(s.session_id)}`);
          toast('info', '已解除关联（记录保留）');
          await openTask(task.id);
        }); },
      });
      line.append(ops);
      item.append(line);
      list.append(item);
    }
    sessionsCard.append(list);
  }

  if (detail.reports.length > 0) {
    const reportsCard = section(main, '完成报告');
    for (const report of detail.reports.slice(0, 5)) {
      const item = h('div', 'wb-report-item');
      const line = h('div', 'wb-session-line');
      text(line, report.status === 'pending' ? '待审核' : report.status === 'approved' ? '已批准' : '已拒绝', `wb-chip wb-chip-${report.status === 'pending' ? 'pending_review' : report.status === 'approved' ? 'completed' : 'cancelled'}`);
      text(line, `提交于 ${fmtTime(report.created_at)}（当时状态：${STATUS_LABELS[report.status_before] ?? report.status_before}）`, 'wb-time');
      const bodyEl = h('div', 'wb-report-body wb-md');
      renderMarkdown(bodyEl, report.summary);
      item.append(line, bodyEl);
      if (report.decided_note) text(item, `审核备注：${report.decided_note}`, 'wb-muted');
      reportsCard.append(item);
    }
  }

  const creator = task.created_by === 'user'
    ? '用户'
    : task.created_by.startsWith('agent:') || task.created_by.startsWith('session:') ? 'Agent' : task.created_by;

  const props = h('div', 'wb-detail-props');
  const addProp = (label: string, build: (value: HTMLElement) => void): void => {
    const rowEl = h('div', 'wb-detail-prop');
    text(rowEl, label, 'wb-detail-prop-label');
    const value = h('div', 'wb-detail-prop-value');
    build(value);
    rowEl.append(value);
    props.append(rowEl);
  };
  addProp('状态', (value) => statusBadge(value, task.status));
  const projectPath = task.project;
  if (projectPath) {
    addProp('项目', (value) => {
      const el = text(value, projectLabel(projectPath));
      el.title = projectPath;
    });
  }
  addProp('优先级', (value) => { value.append(priorityChip(task.priority)); });
  addProp('进度', (value) => { progressInline(value, task.progress, task.status); });
  addProp('标签', (value) => {
    if (detail.tags.length === 0) text(value, '—', 'wb-muted');
    else {
      for (const name of detail.tags) {
        const tagEl = text(value, name, 'wb-board-tag');
        tagEl.title = name;
      }
    }
  });
  addProp('更新', (value) => { text(value, fmtTime(task.updated_at)); });
  addProp('创建', (value) => { text(value, `${fmtTime(task.created_at)} · ${creator}`); });
  addProp('版本', (value) => { text(value, `v${task.version}`); });
  aside.append(props);

  const revBlock = h('div', 'wb-detail-rail-section');
  const revHead = h('div', 'wb-detail-rail-head');
  text(revHead, '版本历史', 'wb-detail-rail-title');
  text(revHead, String(detail.revisions.length), 'wb-detail-rail-count');
  revBlock.append(revHead);
  const revList = h('div', 'wb-rev-list');
  const revisions = detail.revisions.slice(0, 20);
  for (const [index, rev] of revisions.entries()) {
    const item = h('div', `wb-rev-item${index >= 5 ? ' wb-hidden' : ''}`);
    const actor = rev.created_by === 'user'
      ? ''
      : rev.created_by.startsWith('agent:') || rev.created_by.startsWith('session:') ? 'Agent' : rev.created_by;
    const reason = rev.reason === '用户修改任务' ? '编辑任务' : (rev.reason ?? '');
    text(item, `v${rev.version}`, 'wb-rev-version');
    text(item, reason, 'wb-rev-reason');
    const timeEl = text(item, `${actor ? `${actor} · ` : ''}${fmtTime(rev.created_at)}`, 'wb-time');
    timeEl.title = rev.created_by;
    revList.append(item);
  }
  revBlock.append(revList);
  if (revisions.length > 5) {
    const more = h('button', 'wb-rev-more');
    more.type = 'button';
    more.textContent = `查看全部 ${revisions.length} 条`;
    more.addEventListener('click', () => {
      for (const item of Array.from(revList.children)) item.classList.remove('wb-hidden');
      more.remove();
    });
    revBlock.append(more);
  }
  aside.append(revBlock);
};

const renderTaskEdit = (parent: HTMLElement, detail: TaskDetail): void => {
  const task = detail.task;
  const edit = card(parent, '编辑（保存需基于当前版本，并发冲突会提示）');
  let title = task.title; let description = task.description;
  let project = task.project ?? ''; let tags: string[] = [...detail.tags];
  let priority = task.priority; let status = task.status; let progress = String(task.progress);
  let requirementUrl = task.requirement_url ?? '';
  let requirementDocUrl = task.requirement_doc_url ?? '';
  let blocker = task.blocker ?? '';
  let todo = task.todo ?? '';
  const fields = row(edit, 'wb-form-grid wb-edit-grid');
  const titleRoot = h('div', 'wb-grow'); fields.append(titleRoot);
  mountTextField(titleRoot, { label: '标题', value: title, onChange: (value) => { title = value; } });
  const projectRoot = h('div'); fields.append(projectRoot);
  mountTextField(projectRoot, { label: '项目', value: project, onChange: (value) => { project = value; } });
  const priorityRoot = h('div'); fields.append(priorityRoot);
  const prioritySelect = mountSelect(priorityRoot, {
    label: '优先级', value: priority,
    options: Object.entries(PRIORITY_LABELS).map(([id, label]) => ({ id, label })),
    onChange: (id) => { priority = id; prioritySelect.update({ value: id }); },
  });
  const descRoot = h('div', 'wb-form-wide'); fields.append(descRoot);
  mountTextField(descRoot, { label: '描述', value: description, multiline: true, rows: 3, onChange: (value) => { description = value; } });
  const statusRoot = h('div'); fields.append(statusRoot);
  const statusSelect = mountSelect(statusRoot, {
    label: '状态', value: status,
    options: Object.entries(STATUS_LABELS).map(([id, label]) => ({
      id, label,
      hint: id === 'completed' ? '只能通过完成报告审核进入' : id === 'pending_review' ? '由完成报告自动进入' : undefined,
    })),
    onChange: (id) => { status = id; statusSelect.update({ value: id }); },
  });
  const progressRoot = h('div'); fields.append(progressRoot);
  mountTextField(progressRoot, { label: '进度 %', value: progress, mono: true, onChange: (value) => { progress = value; } });
  const tagsRoot = h('div', 'wb-form-span2'); fields.append(tagsRoot);
  const tagEditor = mountTagEditor(tagsRoot, { value: tags, onChange: (value) => { tags = value; } });
  const refPair = h('div', 'wb-ref-pair'); fields.append(refPair);
  const requirementRoot = h('div'); refPair.append(requirementRoot);
  mountTextField(requirementRoot, {
    label: '需求地址', value: requirementUrl, placeholder: 'https://… 或 REQ-123',
    onChange: (value) => { requirementUrl = value; },
  });
  const requirementDocRoot = h('div'); refPair.append(requirementDocRoot);
  mountTextField(requirementDocRoot, {
    label: '需求文档地址', value: requirementDocUrl, placeholder: 'https://… 或 D:/docs/…',
    onChange: (value) => { requirementDocUrl = value; },
  });
  const blockerRoot = h('div', 'wb-form-wide'); fields.append(blockerRoot);
  mountTextField(blockerRoot, {
    label: '阻塞点', value: blocker, multiline: true, rows: 2,
    placeholder: '当前卡在哪里？需要谁提供什么？',
    onChange: (value) => { blocker = value; },
  });
  const todoRoot = h('div', 'wb-form-wide'); fields.append(todoRoot);
  mountTextField(todoRoot, {
    label: '待办', value: todo, multiline: true, rows: 2,
    placeholder: '接下来要做什么？可一行一条。',
    onChange: (value) => { todo = value; },
  });
  const actions = row(edit, 'wb-form-actions');
  mountButton(actions, {
    label: '取消', variant: 'outline',
    onClick: () => { state.editingDetail = false; render(); },
  });
  mountButton(actions, {
    label: '保存',
    onClick: () => { void run(async () => {
      const statusChanged = status !== task.status;
      if (statusChanged && (status === 'completed' || status === 'pending_review')) {
        throw new Error(status === 'completed' ? '已完成状态只能通过批准完成报告设置' : '待审核状态由完成报告自动进入');
      }
      await svc('PATCH', `/api/tasks/${encodeURIComponent(task.id)}`, {
        body: {
          expected_version: task.version,
          title, description, project: project || null, priority,
          status: statusChanged ? status : undefined,
          progress: Number(progress) || 0,
          tags,
          requirement_url: requirementUrl.trim() || null,
          requirement_doc_url: requirementDocUrl.trim() || null,
          blocker: blocker.trim() || null,
          todo: todo.trim() || null,
        },
      });
      await tagEditor.applyGlobalRenames();
      toast('success', '已保存（新版本已记录）');
      await openTask(task.id);
      await svc<TagOption[]>('GET', '/api/tags').then((data) => { state.tagLibrary = data; }).catch(() => undefined);
      await svc<Overview>('GET', '/api/overview').then((data) => { state.overview = data; }).catch(() => undefined);
    }); },
  });
  const danger = h('span', 'wb-form-danger');
  actions.append(danger);
  mountButton(danger, {
    label: '删除', variant: 'outline',
    onClick: () => { void run(async () => {
      await svc('DELETE', `/api/tasks/${encodeURIComponent(task.id)}`);
      toast('info', '任务已移入回收站');
      state.detail = null;
      await refresh();
    }); },
  });
};

// ---------- 关联会话选择器 ----------

let pickerView = { query: '', showArchived: false };
let sessionSub: (() => void) | null = null;
// 每次打开/关闭/重建都递增：晚到的 onSessions 结果只认自己这一代订阅。
let pickerGen = 0;
// 新建/关联请求进行中时锁住列表，避免误点与并发关联。
let pickerBusy = false;

const resetSessionPickerSub = (): void => {
  if (!sessionSub) return;
  sessionSub();
  sessionSub = null;
};

const closeSessionPicker = (): void => {
  if (!state.sessionPickerOpen) return;
  state.sessionPickerOpen = false;
  pickerGen += 1;
  pickerBusy = false;
  resetSessionPickerSub();
  clearNode(sessionPickerRoot);
  modalRoot.removeAttribute('inert');
  render();
  // 把焦点还给详情里的入口，避免落到 body。
  modalRoot.querySelector<HTMLElement>('.wb-section-action button')?.focus();
};

const openSessionPicker = (): void => {
  if (!state.detail) return;
  pickerView = { query: '', showArchived: false };
  state.sessionPickerOpen = true;
  pickerGen += 1;
  pickerBusy = false;
  render();
};

const fmtSessionUpdated = (ms: number): string => {
  if (!Number.isFinite(ms)) return '—';
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? '—' : fmtCardTime(date.toISOString());
};

const renderSessionPicker = (): void => {
  if (!state.sessionPickerOpen) {
    modalRoot.removeAttribute('inert');
    if (sessionPickerRoot.childElementCount > 0) clearNode(sessionPickerRoot);
    return;
  }
  // 打开期间不重建：后台刷新与快照到达只更新列表，不重置搜索与滚动。
  if (sessionPickerRoot.childElementCount > 0) return;
  const detail = state.detail;
  if (!detail) {
    state.sessionPickerOpen = false;
    resetSessionPickerSub();
    clearNode(sessionPickerRoot);
    modalRoot.removeAttribute('inert');
    return;
  }
  const gen = pickerGen;
  const task = detail.task;
  const linkedIds = new Set(
    detail.sessions.filter((s) => s.state === 'active').map((s) => s.session_id),
  );
  const target = state.projectsLoaded
    ? resolveProjectTarget(task.project, state.directory, state.projects)
    : null;

  const backdrop = h('div', 'wb-modal-backdrop');
  const modal = h('div', 'wb-modal wb-session-picker');
  modal.tabIndex = -1;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', '关联会话');
  const head = h('div', 'wb-modal-head');
  text(head, '关联会话', 'wb-modal-title');
  const close = h('button', 'wb-icon-btn wb-modal-close');
  close.type = 'button';
  close.title = '关闭';
  close.setAttribute('aria-label', '关闭关联会话');
  close.innerHTML = CLOSE_SVG;
  close.addEventListener('click', closeSessionPicker);
  head.append(close);
  const body = h('div', 'wb-modal-body wb-session-picker-body');
  modal.append(head, body);
  backdrop.append(modal);
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) closeSessionPicker();
  });
  sessionPickerRoot.append(backdrop);
  modalRoot.setAttribute('inert', '');

  const searchRoot = h('div', 'wb-pick-search');
  body.append(searchRoot);
  mountSearchField(searchRoot, {
    value: pickerView.query,
    placeholder: '搜索会话…',
    autofocus: true,
    onChange: (value) => { pickerView.query = value; paint(); },
  });

  const list = h('div', 'wb-pick-list');
  body.append(list);

  const archivedRoot = h('div', 'wb-pick-archived');
  body.append(archivedRoot);
  mountCheckbox(archivedRoot, {
    label: '显示已归档',
    checked: pickerView.showArchived,
    onChange: (checked) => { pickerView.showArchived = checked; paint(); },
  });

  const actions = row(body, 'wb-pick-actions');
  const hint = text(actions, '', 'wb-muted wb-grow');

  const setPickerBusy = (value: boolean): void => {
    list.toggleAttribute('inert', value);
    list.setAttribute('aria-busy', value ? 'true' : 'false');
  };

  const manual = h('details', 'wb-pick-manual');
  const manualSummary = h('summary');
  manualSummary.textContent = '手动填写 Session ID';
  manual.append(manualSummary);
  const manualBody = row(manual, 'wb-pick-manual-body');
  let manualId = '';
  const manualField = h('div', 'wb-grow');
  manualBody.append(manualField);
  mountTextField(manualField, {
    label: 'Session ID', value: '', placeholder: 'ses_…', mono: true,
    onChange: (value) => { manualId = value; },
  });
  mountButton(manualBody, {
    label: '关联会话', variant: 'outline', size: 'sm',
    onClick: () => { void run(async () => {
      if (pickerBusy) return;
      const sessionId = manualId.trim();
      if (!sessionId) throw new Error('请填写 Session ID');
      pickerBusy = true;
      setPickerBusy(true);
      try {
        await svc('POST', `/api/tasks/${encodeURIComponent(task.id)}/sessions`, { body: { sessionId } });
      } finally {
        if (gen === pickerGen) {
          pickerBusy = false;
          setPickerBusy(false);
        }
      }
      toast('success', '会话已关联');
      closeSessionPicker();
      await openTask(task.id);
    }); },
  });
  body.append(manual);

  let snapshotSessions: GuestSessionRecord[] | null = null;

  const linkSession = async (record: GuestSessionRecord): Promise<void> => {
    if (pickerBusy) return;
    pickerBusy = true;
    setPickerBusy(true);
    try {
      await svc('POST', `/api/tasks/${encodeURIComponent(task.id)}/sessions`, {
        body: {
          sessionId: record.id,
          title: record.title || null,
          directory: record.directory,
        },
      });
      toast('success', '会话已关联');
      closeSessionPicker();
      await openTask(task.id);
    } catch (error) {
      toast('error', describeServiceError(error));
    } finally {
      if (gen === pickerGen) {
        pickerBusy = false;
        setPickerBusy(false);
      }
    }
  };

  const paintEmpty = (message: string): void => {
    clearNode(list);
    text(list, message, 'wb-pick-empty');
  };

  const paint = (): void => {
    if (gen !== pickerGen || !state.sessionPickerOpen) return;
    clearNode(list);
    if (!state.projectsLoaded || !target) {
      paintEmpty('正在加载项目…');
      return;
    }
    if (state.projectsFailed) {
      paintEmpty('无法读取项目列表，请检查 OpenChamber 连接后重试。');
      return;
    }
    if (target.kind === 'project-not-open') {
      paintEmpty(`任务所属项目未在 OpenChamber 中打开。请先打开 ${target.project}，再关联会话。`);
      return;
    }
    if (target.kind === 'no-project') {
      paintEmpty('任务未设置项目，且当前没有打开的项目，无法列出会话。可在下方手动填写 Session ID。');
      return;
    }
    if (!snapshotSessions) {
      paintEmpty('正在加载会话…');
      return;
    }
    const rows = pickableSessions(snapshotSessions, {
      query: pickerView.query,
      showArchived: pickerView.showArchived,
      linkedIds,
    });
    if (rows.length === 0) {
      paintEmpty(pickerView.query.trim() ? '没有匹配的会话。' : '没有可关联的会话。');
      return;
    }
    for (const { record, linked } of rows) {
      const item = h('button', 'wb-pick-item');
      item.type = 'button';
      if (linked) {
        item.disabled = true;
      } else {
        item.addEventListener('click', () => { void linkSession(record); });
      }
      const line = h('div', 'wb-pick-line');
      const titleEl = text(line, sessionTitle(record.title), 'wb-pick-title');
      titleEl.title = record.title.trim() ? `${record.title}（${record.id}）` : record.id;
      const busyActivity = record.activity === 'running'
        || record.activity === 'retrying'
        || record.activity === 'waiting-permission'
        || record.activity === 'waiting-question';
      text(line, ACTIVITY_LABELS[record.activity] ?? record.activity, `wb-chip ${busyActivity ? 'wb-chip-active' : 'wb-chip-unlinked'}`);
      if (linked) text(line, '已关联', 'wb-chip wb-chip-unlinked');
      text(line, fmtSessionUpdated(record.updatedAt), 'wb-time');
      item.append(line);
      const meta = h('div', 'wb-pick-meta');
      if (record.worktree?.branch) text(meta, record.worktree.branch, 'wb-pick-branch');
      if (record.directory) {
        const dirEl = text(meta, projectLabel(record.directory), 'wb-muted');
        dirEl.title = record.directory;
      }
      if (meta.childElementCount > 0) item.append(meta);
      list.append(item);
    }
  };

  hint.textContent = target?.kind === 'ok' ? `项目：${projectLabel(target.directory)}` : '';
  paint();

  if (target?.kind === 'ok') {
    void host.onSessions(target.projectId, (snapshot) => {
      if (gen !== pickerGen || !state.sessionPickerOpen) return;
      if (snapshot.state === 'ready') {
        snapshotSessions = snapshot.sessions;
        paint();
      } else if (snapshot.state === 'error') {
        paintEmpty('无法读取会话列表，请检查 OpenChamber 连接后重试。');
      }
    }).then((unsubscribe) => {
      if (gen !== pickerGen || !state.sessionPickerOpen) { unsubscribe(); return; }
      sessionSub?.();
      sessionSub = unsubscribe;
    }).catch((error: unknown) => {
      if (gen === pickerGen && state.sessionPickerOpen) paintEmpty(describeServiceError(error));
    });
  }
};

const closeDetail = (): void => {
  if (!state.detail) return;
  state.sessionPickerOpen = false;
  pickerGen += 1;
  pickerBusy = false;
  resetSessionPickerSub();
  clearNode(sessionPickerRoot);
  modalRoot.removeAttribute('inert');
  state.detail = null;
  state.editingDetail = false;
  state.completingDetail = false;
  render();
  void refresh({ silent: true });
};

const renderDetailModal = (): void => {
  clearNode(modalRoot);
  if (!state.detail) return;
  const backdrop = h('div', 'wb-modal-backdrop');
  const modal = h('div', 'wb-modal');
  modal.tabIndex = -1;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', '任务详情');
  const head = h('div', 'wb-modal-head');
  text(head, state.editingDetail ? '编辑任务' : '任务详情', 'wb-modal-title');
  const headActions = h('div', 'wb-modal-head-actions');
  if (!state.editingDetail && !state.completingDetail
    && state.detail.task.status !== 'completed' && state.detail.task.status !== 'pending_review') {
    mountButton(headActions, {
      label: '提交完成', variant: 'outline', size: 'sm',
      onClick: () => { state.completingDetail = true; render(); },
    });
  }
  if (!state.editingDetail && !state.completingDetail) {
    mountButton(headActions, {
      label: '编辑', variant: 'outline', size: 'sm',
      onClick: () => { state.editingDetail = true; render(); },
    });
  }
  const close = h('button', 'wb-icon-btn wb-modal-close');
  close.type = 'button';
  close.title = '关闭';
  close.setAttribute('aria-label', '关闭任务详情');
  close.innerHTML = CLOSE_SVG;
  close.addEventListener('click', closeDetail);
  headActions.append(close);
  head.append(headActions);
  const body = h('div', 'wb-modal-body wb-modal-body-detail');
  modal.append(head, body);
  backdrop.append(modal);
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) closeDetail();
  });
  modalRoot.append(backdrop);
  renderTaskDetail(body);
  if (state.focusDetail) {
    state.focusDetail = false;
    requestAnimationFrame(() => modal.focus());
  }
};

document.addEventListener('keydown', (event) => {
  // 搜索框等控件自己消费了 Escape（清空输入）时，不再关闭弹窗。
  if (event.defaultPrevented || event.key !== 'Escape') return;
  if (state.sessionPickerOpen) {
    event.preventDefault();
    closeSessionPicker();
  } else if (state.detail) {
    event.preventDefault();
    closeDetail();
  } else if (state.showNewTask) {
    event.preventDefault();
    closeNewTask();
  } else if (state.requestPreview) {
    event.preventDefault();
    closeRequestPreview();
  } else if (state.showReviews) {
    event.preventDefault();
    closeReviews();
  }
});

window.addEventListener('resize', syncBarHeight);

// ---------- 统一工作台 ----------

const REQUEST_FIELD_LABELS: Record<string, string> = {
  title: '标题', description: '描述', project: '项目', priority: '优先级', status: '状态', tags: '标签',
  requirement_url: '需求地址', requirement_doc_url: '需求文档地址', blocker: '阻塞点', todo: '待办',
};

const matchesQuery = (...values: unknown[]): boolean => {
  if (!state.query) return true;
  const q = state.query.toLowerCase();
  return values.some((value) => String(value ?? '').toLowerCase().includes(q));
};

const taskMatchesFilters = (task: TaskRow): boolean => {
  if (state.projectFilter && projectKey(task.project ?? '') !== projectKey(state.projectFilter)) return false;
  if (state.priorityFilter !== 'all' && task.priority !== state.priorityFilter) return false;
  if (state.tagFilter && !(task.tags ?? []).includes(state.tagFilter)) return false;
  return matchesQuery(task.task_key, task.title, task.description, task.project,
    task.requirement_url, task.requirement_doc_url, task.blocker, task.todo, ...(task.tags ?? []));
};

const requestPayloadOf = (request: RequestRow): Record<string, unknown> => {
  try {
    return JSON.parse(request.payload) as Record<string, unknown>;
  } catch {
    return {};
  }
};

const requestChangesOf = (payload: Record<string, unknown>): Record<string, unknown> => (
  payload.changes && typeof payload.changes === 'object' ? payload.changes as Record<string, unknown> : {}
);

const taskCard = (task: TaskRow): HTMLElement => {
  const cardEl = h('div', 'wb-board-card');
  cardEl.draggable = true;
  cardEl.dataset.taskId = task.id;
  cardEl.dataset.version = String(task.version);
  cardEl.dataset.status = task.status;
  cardEl.title = task.title;

  const titleEl = h('div', 'wb-board-title');
  titleEl.textContent = task.title;
  cardEl.append(titleEl);

  const meta = h('div', 'wb-card-meta');
  meta.append(priorityChip(task.priority));
  if (task.progress > 0 && task.progress < 100) progressInline(meta, task.progress, task.status);
  const tags = task.tags ?? [];
  for (const name of tags.slice(0, 2)) {
    const tagEl = text(meta, name, 'wb-board-tag');
    tagEl.title = name;
  }
  if (tags.length > 2) text(meta, `+${tags.length - 2}`, 'wb-board-tag wb-board-tag-more');
  const sessionCount = task.session_count ?? 0;
  if (sessionCount > 0) {
    const sessions = h('span', 'wb-card-sessions');
    sessions.title = `${sessionCount} 个活跃会话`;
    sessions.innerHTML = CHAT_SVG;
    text(sessions, String(sessionCount));
    meta.append(sessions);
  }
  if (meta.childElementCount > 0) cardEl.append(meta);

  if (task.status === 'blocked' && task.blocker) {
    const blockerEl = text(cardEl, task.blocker, 'wb-board-blocker');
    blockerEl.title = task.blocker;
  }
  bindClickable(cardEl, `打开任务 ${task.task_key} ${task.title}`, () => { void openTask(task.id); });
  cardEl.addEventListener('dragstart', (event) => {
    const drag = event as DragEvent;
    drag.dataTransfer?.setData('text/workboard-task', task.id);
    drag.dataTransfer?.setData('text/workboard-version', String(task.version));
  });
  cardEl.addEventListener('dragend', () => {
    document.querySelectorAll('.wb-lane.drop-target').forEach((el) => el.classList.remove('drop-target'));
  });
  return cardEl;
};

/** 审核卡公共头部：类型标签 + 提交时间，标题行由调用方填充。 */
const reviewCardHead = (kind: string, createdAt: string): { cardEl: HTMLDivElement; titleRow: HTMLDivElement } => {
  const cardEl = h('div', 'wb-review-card');
  const top = h('div', 'wb-review-top');
  text(top, kind, 'wb-review-tag');
  text(top, fmtCardTime(createdAt), 'wb-review-time');
  cardEl.append(top);
  const titleRow = h('div', 'wb-review-title-row');
  cardEl.append(titleRow);
  return { cardEl, titleRow };
};

const decideRequest = (request: RequestRow, decision: 'approved' | 'rejected'): void => {
  void run(async () => {
    await svc('POST', `/api/requests/${encodeURIComponent(request.id)}/decision`, { body: { decision } });
    toast(decision === 'approved' ? 'success' : 'info', decision === 'approved' ? '已批准并应用' : '已拒绝');
    await refresh({ silent: true });
  });
};

const requestCard = (request: RequestRow): HTMLElement => {
  const payload = requestPayloadOf(request);
  const changes = requestChangesOf(payload);
  const kind = request.kind === 'create' ? 'Agent 申请 · 创建' : 'Agent 申请 · 修改';
  const { cardEl, titleRow } = reviewCardHead(kind, request.created_at);
  const title = request.kind === 'create'
    ? String(payload.title ?? '未命名任务')
    : request.task_title ?? `修改 ${request.task_key ?? ''}`;
  const taskId = request.task_id;
  const openDetail = taskId
    ? (): void => { void openTask(taskId); }
    : (): void => { openRequestPreview(request); };
  const openLabel = taskId
    ? `打开任务 ${request.task_key ?? ''} ${request.task_title ?? title}`
    : `查看申请 ${title}`;
  const titleEl = text(titleRow, title, 'wb-review-title wb-review-link');
  bindClickable(titleEl, openLabel, openDetail);
  const open = h('button', 'wb-review-open');
  open.type = 'button';
  open.title = taskId ? '打开任务详情' : '查看申请详情';
  open.setAttribute('aria-label', openLabel);
  open.innerHTML = OPEN_SVG;
  open.addEventListener('click', openDetail);
  titleRow.append(open);

  const copyParts: string[] = [];
  if (request.kind === 'create') {
    if (payload.description) copyParts.push(String(payload.description));
    if (payload.project) copyParts.push(`项目：${projectLabel(String(payload.project))}`);
    if (payload.requirement_url) copyParts.push(`需求：${String(payload.requirement_url)}`);
    if (payload.requirement_doc_url) copyParts.push(`需求文档：${String(payload.requirement_doc_url)}`);
    if (payload.blocker) copyParts.push(`阻塞点：${String(payload.blocker)}`);
    if (payload.todo) copyParts.push(`待办：${String(payload.todo)}`);
  } else {
    for (const [key, value] of Object.entries(changes)) {
      const label = REQUEST_FIELD_LABELS[key] ?? key;
      const labels = key === 'status' ? STATUS_LABELS : PRIORITY_LABELS;
      const shown = key === 'tags'
        ? (Array.isArray(value) ? value.join('、') : String(value))
        : (typeof value === 'string' ? (labels[value] ?? value) : JSON.stringify(value));
      copyParts.push(`${label} → ${shown}`);
    }
  }
  if (request.reason) copyParts.push(`理由：${request.reason}`);
  if (copyParts.length > 0) {
    const copy = h('div', 'wb-review-copy');
    copy.textContent = copyParts.join(' · ');
    cardEl.append(copy);
  }

  const ops = h('div', 'wb-review-ops');
  mountButton(ops, {
    label: '批准', variant: 'outline', size: 'sm',
    onClick: () => decideRequest(request, 'approved'),
  });
  mountButton(ops, {
    label: '拒绝', variant: 'outline', size: 'sm',
    onClick: () => decideRequest(request, 'rejected'),
  });
  cardEl.append(ops);
  return cardEl;
};

const reportCard = (report: ReportRow): HTMLElement => {
  const task = state.tasks.find((row) => row.id === report.task_id);
  const title = task?.title ?? report.task_title ?? '任务不可用';
  const { cardEl, titleRow } = reviewCardHead('完成报告', report.created_at);
  if (task) {
    const titleEl = text(titleRow, title, 'wb-review-title wb-review-link');
    bindClickable(titleEl, `打开任务 ${report.task_key ?? ''} ${title}`, () => { void openTask(report.task_id); });
    const open = h('button', 'wb-review-open');
    open.type = 'button';
    open.title = '打开任务详情';
    open.setAttribute('aria-label', `打开任务 ${report.task_key ?? ''} ${title}`);
    open.innerHTML = OPEN_SVG;
    open.addEventListener('click', () => { void openTask(report.task_id); });
    titleRow.append(open);
  } else {
    text(titleRow, title, 'wb-review-title');
  }

  const copy = h('div', 'wb-review-copy');
  copy.textContent = report.summary.length > 160 ? `${report.summary.slice(0, 160)}…` : report.summary;
  cardEl.append(copy);

  const ops = h('div', 'wb-review-ops');
  confirmButton(ops, {
    label: '批准', confirmLabel: '再次点击确认', variant: 'outline', size: 'sm',
    onConfirm: async () => {
      await svc('POST', `/api/reports/${encodeURIComponent(report.id)}/decision`, { body: { decision: 'approved' } });
      toast('success', '已批准：任务标记为已完成');
      await refresh({ silent: true });
    },
  });
  mountButton(ops, {
    label: '拒绝', variant: 'outline', size: 'sm',
    onClick: () => { void run(async () => {
      await svc('POST', `/api/reports/${encodeURIComponent(report.id)}/decision`, { body: { decision: 'rejected' } });
      toast('info', '已拒绝：任务回到原状态');
      await refresh({ silent: true });
    }); },
  });
  cardEl.append(ops);
  return cardEl;
};

const openRequestPreview = (request: RequestRow): void => {
  state.detail = null;
  state.editingDetail = false;
  state.showNewTask = false;
  state.requestPreview = request;
  state.focusRequest = true;
  render();
};

const closeRequestPreview = (): void => {
  if (!state.requestPreview) return;
  state.requestPreview = null;
  render();
  requestAnimationFrame(() => {
    document.querySelector<HTMLButtonElement>('.wb-review-open')?.focus();
  });
};

// 创建申请还没有任务可开，用只读预览展示完整申请内容。
let requestPreviewId = '';

const renderRequestPreviewModal = (): void => {
  if (!state.requestPreview) {
    clearNode(requestRoot);
    requestPreviewId = '';
    return;
  }
  const request = state.requestPreview;
  if (!pendingReviews().requests.some((item) => item.id === request.id)) {
    state.requestPreview = null;
    clearNode(requestRoot);
    requestPreviewId = '';
    return;
  }
  // 内容没变就不重建，保留滚动位置和焦点。
  if (requestPreviewId === request.id && requestRoot.childElementCount > 0) return;
  requestPreviewId = request.id;
  const payload = requestPayloadOf(request);
  const isCreate = request.kind === 'create';
  const title = isCreate
    ? String(payload.title ?? '未命名任务')
    : request.task_title ?? `修改 ${request.task_key ?? ''}`;

  const backdrop = h('div', 'wb-modal-backdrop');
  const modal = h('div', 'wb-modal');
  modal.tabIndex = -1;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', '申请详情');
  const head = h('div', 'wb-modal-head');
  text(head, isCreate ? '申请详情 · 创建任务' : '申请详情 · 修改任务', 'wb-modal-title');
  const close = h('button', 'wb-icon-btn wb-modal-close');
  close.type = 'button';
  close.title = '关闭';
  close.setAttribute('aria-label', '关闭申请详情');
  close.innerHTML = CLOSE_SVG;
  close.addEventListener('click', closeRequestPreview);
  head.append(close);
  const body = h('div', 'wb-modal-body');
  modal.append(head, body);
  backdrop.append(modal);
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) closeRequestPreview();
  });
  requestRoot.append(backdrop);

  const headCard = card(body);
  const headRow = row(headCard, 'wb-detail-head');
  text(headRow, title, 'wb-task-title');
  mountBadge(headRow, { label: '待审核', tone: 'warning' });
  const facts = row(headCard, 'wb-detail-facts');
  const addFact = (label: string, value: string): void => {
    if (facts.childElementCount > 0) text(facts, '·', 'wb-detail-sep');
    text(facts, `${label}：${value}`, 'wb-detail-fact');
  };
  addFact('提交人', request.requested_by);
  addFact('提交于', fmtTime(request.created_at));
  if (payload.project) addFact('项目', projectLabel(String(payload.project)));
  if (payload.priority) addFact('优先级', PRIORITY_LABELS[String(payload.priority)] ?? String(payload.priority));

  const descCard = section(body, '需求描述');
  const description = String(payload.description ?? '').trim();
  if (description) {
    const desc = h('div', 'wb-detail-desc');
    renderMarkdown(desc, description);
    descCard.append(desc);
  } else {
    text(descCard, '未填写', 'wb-muted');
  }

  const infoCard = section(body, '申请信息');
  const info = h('div', 'wb-request-body');
  const addLine = (label: string, value: string, mono = false): void => {
    const line = h('div', 'wb-detail-link-item');
    text(line, label, 'wb-detail-link-label');
    const shown = text(line, value, mono ? 'wb-detail-link-path' : '');
    shown.title = value;
    info.append(line);
  };
  if (Array.isArray(payload.tags) && payload.tags.length > 0) addLine('标签', payload.tags.map(String).join('、'));
  if (payload.requirement_url) addLine('需求地址', String(payload.requirement_url), true);
  if (payload.requirement_doc_url) addLine('需求文档地址', String(payload.requirement_doc_url), true);
  if (payload.blocker) addLine('阻塞点', String(payload.blocker));
  if (payload.todo) addLine('待办', String(payload.todo));
  if (!isCreate) {
    for (const [key, value] of Object.entries(requestChangesOf(payload))) {
      const label = REQUEST_FIELD_LABELS[key] ?? key;
      const shown = Array.isArray(value) ? value.join('、') : typeof value === 'string' ? value : JSON.stringify(value);
      addLine(label, shown);
    }
  }
  if (info.childElementCount > 0) infoCard.append(info);
  else infoCard.remove();

  const reasonCard = section(body, '申请理由');
  if (request.reason) text(reasonCard, request.reason, 'wb-detail-desc');
  else text(reasonCard, '未填写', 'wb-muted');

  const ops = row(body, 'wb-form-actions');
  mountButton(ops, {
    label: '批准', variant: 'outline', size: 'sm',
    onClick: () => decideRequest(request, 'approved'),
  });
  mountButton(ops, {
    label: '拒绝', variant: 'outline', size: 'sm',
    onClick: () => decideRequest(request, 'rejected'),
  });

  if (state.focusRequest) {
    state.focusRequest = false;
    requestAnimationFrame(() => modal.focus());
  }
};

let reviewSignature = '';
let reviewScrollTop = 0;

const renderReviewDrawer = (): void => {
  if (!state.showReviews) {
    clearNode(reviewRoot);
    reviewSignature = '';
    return;
  }
  const { requests, reports } = pendingReviews();
  const total = requests.length + reports.length;
  // 内容没变就不重建，避免后台刷新打断抽屉里的滚动位置和键盘焦点。
  const signature = `${requests.map((item) => item.id).join(',')}#${reports.map((item) => item.id).join(',')}`;
  if (signature === reviewSignature && reviewRoot.childElementCount > 0) return;
  const prevList = reviewRoot.querySelector<HTMLElement>('.wb-review-list');
  if (prevList) reviewScrollTop = prevList.scrollTop;
  reviewSignature = signature;
  clearNode(reviewRoot);
  const drawer = h('aside', 'wb-review-drawer');
  drawer.id = 'wb-review-drawer';
  drawer.setAttribute('aria-label', '待审核队列');

  const head = h('div', 'wb-review-head');
  const headTitle = h('div', 'wb-review-head-title');
  text(headTitle, '待审核', 'wb-review-heading');
  if (total > 0) text(headTitle, String(total), 'wb-review-head-count');
  head.append(headTitle);
  const close = h('button', 'wb-icon-btn wb-review-close');
  close.type = 'button';
  close.title = '关闭';
  close.setAttribute('aria-label', '关闭待审核');
  close.innerHTML = CLOSE_SVG;
  close.addEventListener('click', closeReviews);
  head.append(close);
  drawer.append(head);

  const list = h('div', 'wb-review-list');
  if (total === 0) {
    const empty = h('div', 'wb-review-empty');
    const icon = h('span', 'wb-review-empty-icon');
    icon.innerHTML = CHECK_SVG;
    empty.append(icon);
    text(empty, '没有待审核的事项', 'wb-review-empty-text');
    list.append(empty);
  } else {
    const items: { at: string; node: () => HTMLElement }[] = [];
    for (const request of requests) items.push({ at: request.created_at, node: () => requestCard(request) });
    for (const report of reports) items.push({ at: report.created_at, node: () => reportCard(report) });
    items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    for (const item of items) list.append(item.node());
  }
  drawer.append(list);

  const foot = h('div', 'wb-review-foot');
  text(foot, '批准后才进入「已完成」；拒绝后退回原状态。', 'wb-review-foot-text');
  drawer.append(foot);
  reviewRoot.append(drawer);
  list.scrollTop = reviewScrollTop;
};

const renderDock = (): void => {
  const cancelled = state.tasks.filter((task) => task.status === 'cancelled');
  const completed = state.tasks.filter((task) => task.status === 'completed');
  const dock = h('div', 'wb-dock');
  dock.id = 'wb-dock';
  const head = h('div', 'wb-dock-head');
  text(head, '归档与维护', 'wb-dock-title');
  const tab = (id: 'trash' | 'cancelled' | 'completed' | 'backups', label: string, count: number): void => {
    const button = h('button', `wb-dock-tab${state.dock === id ? ' active' : ''}`);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(state.dock === id));
    text(button, label);
    if (count > 0) text(button, String(count), 'wb-dock-count');
    button.addEventListener('click', () => {
      state.dock = id;
      renderBody();
    });
    head.append(button);
  };
  tab('trash', '回收站', state.overview?.trashed ?? state.trash.length);
  tab('cancelled', '已取消', statusTotal('cancelled'));
  tab('completed', '已完成', statusTotal('completed'));
  tab('backups', '备份', state.backups.length);
  dock.append(head);

  const body = h('div', 'wb-dock-body');
  body.id = 'wb-dock-body';
  if (state.dock === 'trash') {
    if (state.trash.length === 0) {
      text(body, '回收站是空的。', 'wb-muted');
    } else {
      for (const task of state.trash) {
        const item = h('div', 'wb-dock-row');
        const main = h('div', 'wb-dock-row-main');
        text(main, task.title, 'wb-dock-row-title');
        text(main, `删除于 ${fmtTime(task.deleted_at)}${task.project ? ` · ${projectLabel(task.project)}` : ''}`, 'wb-dock-row-meta');
        const ops = h('div', 'wb-dock-ops');
        mountButton(ops, {
          label: '恢复', variant: 'outline', size: 'sm',
          onClick: () => { void run(async () => {
            await svc('POST', `/api/tasks/${encodeURIComponent(task.id)}/restore`);
            toast('success', '已恢复');
            await refresh({ silent: true });
          }); },
        });
        confirmButton(ops, {
          label: '彻底删除', confirmLabel: '再次点击确认', size: 'sm',
          onConfirm: async () => {
            await svc('DELETE', `/api/tasks/${encodeURIComponent(task.id)}/purge`);
            toast('info', '已彻底删除任务（版本历史一并删除，审计保留）');
            await refresh({ silent: true });
          },
        });
        item.append(main, ops);
        body.append(item);
      }
    }
    const trashTotal = state.overview?.trashed ?? state.trash.length;
    if (hasMoreTasks(state.trash.length, trashTotal)) {
      const more = h('button', 'wb-dock-more');
      more.type = 'button';
      text(more, `加载更多（还有 ${trashTotal - state.trash.length} 条）`);
      more.addEventListener('click', loadMoreTrash);
      body.append(more);
    }
  } else if (state.dock === 'cancelled') {
    if (cancelled.length === 0) {
      text(body, '没有已取消的任务。', 'wb-muted');
    } else {
      for (const task of cancelled) {
        const item = h('div', 'wb-dock-row');
        const main = h('div', 'wb-dock-row-main');
        text(main, task.title, 'wb-dock-row-title');
        text(main, `更新于 ${fmtTime(task.updated_at)}${task.project ? ` · ${projectLabel(task.project)}` : ''}`, 'wb-dock-row-meta');
        const ops = h('div', 'wb-dock-ops');
        mountButton(ops, {
          label: '打开', variant: 'outline', size: 'sm',
          onClick: () => { void openTask(task.id); },
        });
        mountButton(ops, {
          label: '恢复', size: 'sm',
          onClick: () => { void run(async () => {
            await svc('PATCH', `/api/tasks/${encodeURIComponent(task.id)}`, {
              body: { expected_version: task.version, status: 'pending' },
            });
            toast('success', '已恢复为待处理');
            await refresh({ silent: true });
          }); },
        });
        item.append(main, ops);
        body.append(item);
      }
    }
    const cancelledTotal = statusTotal('cancelled');
    if (hasMoreTasks(statusLoaded('cancelled'), cancelledTotal)) {
      const more = h('button', 'wb-dock-more');
      more.type = 'button';
      text(more, `加载更多（还有 ${cancelledTotal - statusLoaded('cancelled')} 条）`);
      more.addEventListener('click', () => loadMoreStatus('cancelled'));
      body.append(more);
    }
  } else if (state.dock === 'completed') {
    if (completed.length === 0) {
      text(body, '还没有已完成的任务。', 'wb-muted');
    } else {
      for (const task of completed) {
        const item = h('div', 'wb-dock-row');
        const main = h('div', 'wb-dock-row-main');
        text(main, task.title, 'wb-dock-row-title');
        text(main, `完成于 ${fmtTime(task.updated_at)}${task.project ? ` · ${projectLabel(task.project)}` : ''}`, 'wb-dock-row-meta');
        const ops = h('div', 'wb-dock-ops');
        mountButton(ops, {
          label: '打开', variant: 'outline', size: 'sm',
          onClick: () => { void openTask(task.id); },
        });
        item.append(main, ops);
        body.append(item);
      }
    }
    const completedTotal = statusTotal('completed');
    if (hasMoreTasks(completed.length, completedTotal)) {
      const more = h('button', 'wb-dock-more');
      more.type = 'button';
      text(more, `加载更多（还有 ${completedTotal - completed.length} 条）`);
      more.addEventListener('click', () => loadMoreStatus('completed'));
      body.append(more);
    }
  } else if (state.dock === 'backups') {
    const head = h('div', 'wb-dock-backup-head');
    const info = h('div', 'wb-dock-backup-info');
    const title = h('div', 'wb-dock-backup-title');
    text(title, '自动备份', 'wb-dock-backup-name');
    text(title, '每日 10:00 · 保留最近 14 份', 'wb-dock-backup-meta');
    info.append(title);
    text(info, '扩展卸载会删除其数据目录，重要数据请及时导出。', 'wb-dock-backup-note');
    head.append(info);
    mountButton(head, {
      label: '导出备份', size: 'sm',
      onClick: () => { void run(async () => {
        const result = await svc<{ name: string }>('POST', '/api/backups');
        toast('success', `已导出备份：${result.name}`);
        await loadBackups();
      }); },
    });
    body.append(head);
    const list = h('div', 'wb-backup-list');
    body.append(list);
    paintBackupList(list);
  }
  dock.append(body);
  contentEl.append(dock);
};

const hasActiveFilters = (): boolean =>
  Boolean(state.projectFilter || state.tagFilter || state.query || state.priorityFilter !== 'all');

const openCompletedDock = (): void => {
  void run(async () => {
    state.dock = 'completed';
    const loaded = statusLoaded('completed');
    if (hasMoreTasks(loaded, statusTotal('completed'))) {
      const page = await fetchTaskPage('completed', loaded, COMPLETED_PAGE_SIZE);
      state.tasks = mergeTaskRows(state.tasks, page);
    }
    renderBody();
    requestAnimationFrame(() => {
      document.getElementById('wb-dock')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  });
};

const renderBoard = (): void => {
  if (state.tasks.length === 0 && !state.overview) { contentEl.append(busy('加载中…')); return; }

  const visibleTasks = state.tasks.filter(taskMatchesFilters);

  const lanes = h('div', 'wb-lanes');
  for (const status of STATUS_ORDER) {
    const filtered = visibleTasks.filter((task) => task.status === status);
    const items = status === 'completed' ? filtered.slice(0, COMPLETED_PREVIEW) : filtered;
    const lane = h('div', 'wb-lane');
    lane.dataset.status = status;
    const head = h('div', 'wb-lane-head');
    const ico = h('span', 'wb-status-ico');
    ico.dataset.status = status;
    ico.innerHTML = STATUS_ICONS[status] ?? STATUS_ICONS.pending;
    head.append(ico);
    head.append(document.createTextNode(STATUS_LABELS[status]));
    const count = h('span', 'wb-tab-count');
    count.textContent = String(statusHeadCount(status, hasActiveFilters(), filtered.length, statusTotal('completed')));
    head.append(count);
    lane.append(head);
    const body = h('div', 'wb-lane-body');

    for (const task of items) body.append(taskCard(task));
    if (items.length === 0) {
      if (status === 'pending') {
        const add = h('button', 'wb-lane-add');
        add.type = 'button';
        text(add, '+ 新建任务');
        add.addEventListener('click', openNewTask);
        body.append(add);
      } else {
        const empty = h('div', 'wb-lane-empty');
        empty.textContent = '暂无任务';
        body.append(empty);
      }
    }

    if (status === 'completed') {
      const total = statusTotal('completed');
      if (total > items.length) {
        const more = h('button', 'wb-lane-more');
        more.type = 'button';
        text(more, hasActiveFilters() ? '查看全部已完成 ›' : `查看全部 ${total} 项已完成 ›`);
        more.addEventListener('click', openCompletedDock);
        body.append(more);
      }
    } else {
      const loaded = statusLoaded(status);
      const total = statusTotal(status);
      if (hasMoreTasks(loaded, total)) {
        const more = h('button', 'wb-lane-more');
        more.type = 'button';
        text(more, `加载更多（还有 ${total - loaded} 条）`);
        more.addEventListener('click', () => loadMoreStatus(status));
        body.append(more);
      }
    }

    lane.append(body);
    lane.addEventListener('dragenter', (event) => {
      if (lane.dataset.status === 'completed') return;
      event.preventDefault();
      lane.classList.add('drop-target');
    });
    lane.addEventListener('dragleave', (event) => {
      if (event.relatedTarget instanceof Node && lane.contains(event.relatedTarget)) return;
      lane.classList.remove('drop-target');
    });
    lane.addEventListener('dragover', (event) => { event.preventDefault(); });
    lane.addEventListener('drop', (event) => {
      const drag = event as DragEvent;
      event.preventDefault();
      lane.classList.remove('drop-target');
      const id = drag.dataTransfer?.getData('text/workboard-task');
      const version = drag.dataTransfer?.getData('text/workboard-version');
      if (!id || lane.dataset.status === undefined) return;
      const target = state.tasks.find((task) => task.id === id);
      if (!target || target.status === lane.dataset.status) return;
      if (lane.dataset.status === 'completed') {
        toast('error', '该状态不能手动设置：完成须由 Agent 提交报告并经你审核。');
        return;
      }
      void run(async () => {
        await svc('PATCH', `/api/tasks/${encodeURIComponent(id)}`, {
          body: { expected_version: Number(version), status: lane.dataset.status },
        });
        toast('success', `已移动到「${STATUS_LABELS[lane.dataset.status!]}」`);
        await refresh({ silent: true });
      });
    });
    lanes.append(lane);
  }
  contentEl.append(lanes);

  const hint = h('div', 'wb-muted wb-board-hint');
  text(hint, '拖动卡片切换状态；完成报告在顶栏「待审核」中确认。');
  contentEl.append(hint);
  renderDock();
};

// ---------- 通用错误包装 ----------

const run = async (fn: () => Promise<void>): Promise<void> => {
  try {
    await fn();
  } catch (error) {
    toast('error', describeServiceError(error));
  }
};

// ---------- 宿主事件 ----------

let projectsSubscribed = false;

const repaintIfPickerOpen = (): void => {
  if (!state.sessionPickerOpen || sessionPickerRoot.childElementCount === 0) return;
  pickerGen += 1;
  pickerBusy = false;
  resetSessionPickerSub();
  clearNode(sessionPickerRoot);
  renderSessionPicker();
};

host.onReady((ctx) => {
  applyHostReady(ctx, document.documentElement);
  state.directory = ctx.directory;
  if (ctx.directory && !state.newProjectPreset) state.newProjectPreset = ctx.directory;
  if (!projectsSubscribed) {
    projectsSubscribed = true;
    void host.onProjects((snapshot) => {
      if (snapshot.state === 'ready') {
        const signature = snapshot.projects.map((project) => `${project.id}\u0000${project.directory}`).join('\n');
        const changed = signature !== state.projectsSignature;
        state.projects = snapshot.projects;
        state.projectsSignature = signature;
        state.projectsFailed = false;
        state.projectsLoaded = true;
        if (changed) {
          if (state.sessionPickerOpen) repaintIfPickerOpen();
          else if (state.detail && !state.editingDetail) render();
        }
      } else if (snapshot.state === 'error') {
        state.projectsFailed = true;
        state.projectsLoaded = true;
        repaintIfPickerOpen();
      } else {
        return;
      }
    }).catch(() => {
      state.projectsFailed = true;
      state.projectsLoaded = true;
      repaintIfPickerOpen();
    });
  }
  void refresh();
});

host.onDirectory((directory) => {
  state.directory = directory;
  if (directory && !state.newProjectPreset) state.newProjectPreset = directory;
});

host.onServiceEvent((payload) => {
  if (payload.topic === 'change') scheduleRefresh();
});

// 立即绘制骨架（头部/页签），连接状态由 onReady → refresh() 更新。
render();

