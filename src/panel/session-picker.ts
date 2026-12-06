/**
 * 「关联会话」选择器的纯逻辑：目录匹配、目标项目判定、会话过滤与排序。
 * 不接触 DOM 与宿主，便于用 bun test 覆盖。
 */
import type { GuestSessionActivity, GuestSessionRecord } from '@openchamber/sdk';

export type ProjectTarget =
  | { kind: 'ok'; projectId: string; directory: string }
  | { kind: 'project-not-open'; project: string }
  | { kind: 'no-project' };

const normalizeDirectory = (value: string): string => {
  const slashed = value.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  // Windows 盘符与 UNC 路径大小写不敏感；POSIX 路径保持大小写。
  const windowsPath = /^[a-z]:\//i.test(slashed) || slashed.startsWith('//');
  return windowsPath ? slashed.toLowerCase() : slashed;
};

/** Windows 大小写、反斜杠与尾斜杠不影响同一项目的判定。 */
export const sameDirectory = (a: string, b: string): boolean => {
  const left = normalizeDirectory(a);
  return left !== '' && left === normalizeDirectory(b);
};

export const resolveProjectTarget = (
  taskProject: string | null | undefined,
  currentDirectory: string | null | undefined,
  projects: { id: string; directory: string }[],
): ProjectTarget => {
  const wanted = (taskProject ?? '').trim();
  if (wanted) {
    const match = projects.find((project) => sameDirectory(project.directory, wanted));
    return match
      ? { kind: 'ok', projectId: match.id, directory: match.directory }
      : { kind: 'project-not-open', project: wanted };
  }
  const current = (currentDirectory ?? '').trim();
  if (current) {
    const match = projects.find((project) => sameDirectory(project.directory, current));
    if (match) return { kind: 'ok', projectId: match.id, directory: match.directory };
  }
  return { kind: 'no-project' };
};

export const ACTIVITY_LABELS: Record<GuestSessionActivity, string> = {
  unknown: '未知',
  idle: '空闲',
  running: '运行中',
  retrying: '重试中',
  'waiting-permission': '等待授权',
  'waiting-question': '等待回答',
};

export const sessionTitle = (title: string): string => title.trim() || '未命名会话';

// startSession 的 attach url 必须是 http(s)：宿主的 guest 消息处理会拒绝其他协议。
// 任务没有可打开的链接时用一个真实存在的页面兜底，避免消息被拒。
const FALLBACK_ATTACH_URL = 'https://github.com/openchamber/openchamber';

const httpUrlOrNull = (value: string | null | undefined): string | null => {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? trimmed : null;
  } catch {
    return null;
  }
};

export const attachUrlFor = (
  requirementUrl: string | null | undefined,
  requirementDocUrl: string | null | undefined,
  _taskKey: string,
): string => httpUrlOrNull(requirementUrl)
  ?? httpUrlOrNull(requirementDocUrl)
  ?? FALLBACK_ATTACH_URL;

export type PickableSession = { record: GuestSessionRecord; linked: boolean };

export const pickableSessions = (
  sessions: GuestSessionRecord[],
  options: { query: string; showArchived: boolean; linkedIds: ReadonlySet<string> },
): PickableSession[] => {
  const query = options.query.trim().toLowerCase();
  return sessions
    .filter((record) => options.showArchived || record.archivedAt == null)
    .filter((record) => {
      if (!query) return true;
      return [record.title, record.directory, record.worktree?.branch, record.worktree?.name]
        .some((value) => (value ?? '').toLowerCase().includes(query));
    })
    .map((record) => ({ record, linked: options.linkedIds.has(record.id) }))
    .sort((left, right) => right.record.updatedAt - left.record.updatedAt);
};
