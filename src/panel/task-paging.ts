/** 看板分页参数与合并工具：只做纯计算，方便单独测试。 */

export const TASK_PAGE_SIZE = 100;
export const COMPLETED_PREVIEW = 8;
export const DOCK_PAGE_SIZE = 50;
export const COMPLETED_PAGE_SIZE = 100;

/** 合并两批任务：按 id 去重，后到的行覆盖旧值，并保留首次出现的顺序。 */
export const mergeTaskRows = <T extends { id: string }>(existing: T[], incoming: T[]): T[] => {
  const byId = new Map(existing.map((row) => [row.id, row]));
  for (const row of incoming) byId.set(row.id, row);
  return [...byId.values()];
};

/** 已加载数小于总数时还可以继续分页。 */
export const hasMoreTasks = (loaded: number, total: number): boolean => loaded < total;

/**
 * 列头计数：已完成列无筛选时显示总数；有筛选（或其他列）显示当前匹配的已加载数，
 * 不能被 8 条预览常数截断。
 */
export const statusHeadCount = (
  status: string,
  filtering: boolean,
  filteredCount: number,
  total: number,
): number => (status === 'completed' && !filtering ? total : filteredCount);

export type StatusPage<T> = { status: string; rows: T[] | null };

/**
 * 用本次刷新结果重建任务列表。rows 为 null 表示该状态页请求失败，
 * 保留该状态的旧数据，避免一列任务凭空消失。
 */
export const rebuildTaskRows = <T extends { id: string; status: string }>(
  previous: T[],
  pages: StatusPage<T>[],
): T[] => {
  const rows: T[] = [];
  for (const page of pages) {
    rows.push(...(page.rows ?? previous.filter((task) => task.status === page.status)));
  }
  return mergeTaskRows([], rows);
};
