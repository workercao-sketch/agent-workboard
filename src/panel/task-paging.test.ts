import { describe, expect, test } from 'bun:test';
import { hasMoreTasks, mergeTaskRows, rebuildTaskRows, statusHeadCount } from './task-paging';

const row = (id: string, title = id) => ({ id, title });

describe('mergeTaskRows', () => {
  test('按 id 去重并保留首次出现的顺序', () => {
    const merged = mergeTaskRows([row('a'), row('b')], [row('b'), row('c')]);
    expect(merged.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });
  test('后到的行覆盖旧值', () => {
    const merged = mergeTaskRows([row('a', 'old')], [row('a', 'new')]);
    expect(merged).toHaveLength(1);
    expect(merged[0].title).toBe('new');
  });
});

describe('hasMoreTasks', () => {
  test('已加载少于总数 → true', () => {
    expect(hasMoreTasks(8, 43)).toBe(true);
  });
  test('已加载等于或超过总数 → false', () => {
    expect(hasMoreTasks(43, 43)).toBe(false);
    expect(hasMoreTasks(44, 43)).toBe(false);
  });
});

describe('statusHeadCount', () => {
  test('已完成列有筛选时用匹配数，不用 8 条预览', () => {
    expect(statusHeadCount('completed', true, 30, 121)).toBe(30);
  });
  test('已完成列无筛选时用总数', () => {
    expect(statusHeadCount('completed', false, 8, 121)).toBe(121);
  });
  test('其他列始终用当前可见数', () => {
    expect(statusHeadCount('pending', true, 3, 10)).toBe(3);
  });
});

const taskRow = (id: string, status: string) => ({ id, status });

describe('rebuildTaskRows', () => {
  test('某个状态页失败时保留该状态旧数据', () => {
    const previous = [taskRow('p1', 'pending'), taskRow('c1', 'completed')];
    const next = rebuildTaskRows(previous, [
      { status: 'pending', rows: null },
      { status: 'completed', rows: [taskRow('c2', 'completed')] },
    ]);
    expect(next.map((item) => item.id)).toEqual(['p1', 'c2']);
  });
  test('成功返回的状态页替换旧数据', () => {
    const previous = [taskRow('c1', 'completed')];
    const next = rebuildTaskRows(previous, [
      { status: 'completed', rows: [taskRow('c2', 'completed')] },
    ]);
    expect(next.map((item) => item.id)).toEqual(['c2']);
  });
});
