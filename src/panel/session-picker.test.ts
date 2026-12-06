import { describe, expect, test } from 'bun:test';
import type { GuestSessionRecord } from '@openchamber/sdk';
import {
  ACTIVITY_LABELS, attachUrlFor, pickableSessions, resolveProjectTarget, sameDirectory, sessionTitle,
} from './session-picker';

const rec = (over: Partial<GuestSessionRecord> = {}): GuestSessionRecord => ({
  id: 'ses_1', title: '实现筛选', projectId: 'p1', directory: 'D:/Project/demo',
  parentId: null, createdAt: 1, updatedAt: 2, archivedAt: null, worktree: null,
  activity: 'idle', outcome: null, items: [], ...over,
});

describe('sameDirectory', () => {
  test('忽略反斜杠、尾斜杠与大小写', () => {
    expect(sameDirectory('D:\\Project\\Demo\\', 'd:/project/demo')).toBe(true);
  });
  test('不同目录不相等', () => {
    expect(sameDirectory('D:/Project/demo', 'D:/Project/docs')).toBe(false);
  });
  test('POSIX 路径大小写敏感', () => {
    expect(sameDirectory('/srv/Demo', '/srv/demo')).toBe(false);
  });
  test('空路径不相等', () => {
    expect(sameDirectory('', '')).toBe(false);
  });
});

describe('resolveProjectTarget', () => {
  const projects = [
    { id: 'p-demo', directory: 'D:/Project/demo' },
    { id: 'p-wb', directory: 'D:/Project/agent-workboard' },
  ];
  test('任务有项目且已注册 → ok', () => {
    expect(resolveProjectTarget('d:\\project\\demo', 'D:/Project/agent-workboard', projects))
      .toEqual({ kind: 'ok', projectId: 'p-demo', directory: 'D:/Project/demo' });
  });
  test('任务有项目但未注册 → project-not-open', () => {
    expect(resolveProjectTarget('D:/Project/other', 'D:/Project/demo', projects))
      .toEqual({ kind: 'project-not-open', project: 'D:/Project/other' });
  });
  test('任务无项目 → 用当前目录', () => {
    expect(resolveProjectTarget(null, 'D:/Project/agent-workboard', projects))
      .toEqual({ kind: 'ok', projectId: 'p-wb', directory: 'D:/Project/agent-workboard' });
  });
  test('任务无项目且当前目录未注册 → no-project', () => {
    expect(resolveProjectTarget(undefined, 'D:/Project/unknown', projects))
      .toEqual({ kind: 'no-project' });
  });
  test('项目列表为空时任务项目视为未打开', () => {
    expect(resolveProjectTarget('D:/Project/demo', 'D:/Project/demo', []))
      .toEqual({ kind: 'project-not-open', project: 'D:/Project/demo' });
  });
});

describe('pickableSessions', () => {
  const ids = new Set(['ses_linked']);
  test('默认隐藏归档，勾选后显示', () => {
    const list = [rec({ id: 'a' }), rec({ id: 'b', archivedAt: 5 })];
    expect(pickableSessions(list, { query: '', showArchived: false, linkedIds: ids }).map((s) => s.record.id)).toEqual(['a']);
    expect(pickableSessions(list, { query: '', showArchived: true, linkedIds: ids }).map((s) => s.record.id)).toEqual(['a', 'b']);
  });
  test('按下 updatedAt 倒序；已关联仍在列表并标记', () => {
    const list = [rec({ id: 'old', updatedAt: 1 }), rec({ id: 'ses_linked', updatedAt: 9 })];
    const out = pickableSessions(list, { query: '', showArchived: false, linkedIds: ids });
    expect(out.map((s) => s.record.id)).toEqual(['ses_linked', 'old']);
    expect(out.find((s) => s.record.id === 'ses_linked')?.linked).toBe(true);
  });
  test('搜索匹配标题、目录、worktree 分支，且不区分大小写', () => {
    const list = [
      rec({ id: 'a', title: 'Login 登录页' }),
      rec({ id: 'b', title: '其他', directory: 'D:/Project/Login' }),
      rec({ id: 'c', title: '其他', worktree: { directory: 'D:/Project/demo-wt', name: 'demo-wt', branch: 'feat/login', status: 'ready' } }),
    ];
    expect(pickableSessions(list, { query: 'LOGIN', showArchived: false, linkedIds: new Set() }).map((s) => s.record.id).sort())
      .toEqual(['a', 'b', 'c']);
  });
  test('搜索命中的 worktree 名称', () => {
    const list = [
      rec({ id: 'a', worktree: { directory: 'D:/Project/wt', name: 'demo-wt', branch: 'main', status: 'ready' } }),
      rec({ id: 'b', title: '无关', directory: 'D:/Project/other' }),
    ];
    expect(pickableSessions(list, { query: 'demo-wt', showArchived: false, linkedIds: new Set() }).map((s) => s.record.id))
      .toEqual(['a']);
  });
});

describe('文案', () => {
  test('空标题显示未命名会话', () => {
    expect(sessionTitle('   ')).toBe('未命名会话');
    expect(sessionTitle(' 修筛选 ')).toBe('修筛选');
  });
  test('六种活跃状态都有中文', () => {
    expect(Object.values(ACTIVITY_LABELS)).toEqual(['未知', '空闲', '运行中', '重试中', '等待授权', '等待回答']);
  });
});

describe('attachUrlFor', () => {
  test('优先用任务需求地址', () => {
    expect(attachUrlFor('https://example.com/t/1', 'https://example.com/doc', 'WB-1'))
      .toBe('https://example.com/t/1');
  });
  test('需求地址不是 http(s) 时退回需求文档地址', () => {
    expect(attachUrlFor('PROJ-12', 'https://example.com/doc', 'WB-1'))
      .toBe('https://example.com/doc');
  });
  test('都不是 http(s) 时用可打开的兜底链接', () => {
    expect(attachUrlFor('PROJ-12', 'D:/docs/spec.md', 'WB-1'))
      .toBe('https://github.com/openchamber/openchamber');
  });
  test('拒绝 javascript: 与 file:', () => {
    expect(attachUrlFor('javascript:alert(1)', 'file:///C:/secret.txt', 'WB-1'))
      .toBe('https://github.com/openchamber/openchamber');
  });
});
