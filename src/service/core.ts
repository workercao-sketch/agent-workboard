/**
 * 业务核心：Service 的唯一业务入口。
 * - 权限矩阵：role 'user'（宿主代理通道，来自 Panel）拥有全部权限；
 *   role 'agent'（OpenCode Plugin 握手令牌）只能查询/记录/汇报/申请/提交报告。
 * - 乐观锁：tasks.version + expected_version。
 * - 只追加表：task_revisions / audit_events / completion_reports 不做更新删除。
 */
import fs from 'node:fs';
import path from 'node:path';
import { SCHEMA_VERSION, type Db } from './db.ts';
import {
  badRequest, clampProgress, conflict, HttpError, isNonEmptyString, newId, notFound, nowIso, taskKeyOf, truncate,
} from './util.ts';

export type Role = 'user' | 'agent';

export const TASK_STATUSES = ['pending', 'in_progress', 'pending_review', 'completed', 'cancelled', 'blocked'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  pending: '待处理',
  in_progress: '进行中',
  pending_review: '待审核',
  completed: '已完成',
  cancelled: '已取消',
  blocked: '受阻',
};

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABELS: Record<Priority, string> = { low: '低', normal: '普通', high: '高', urgent: '紧急' };

export type TaskRow = {
  id: string; task_key: string; title: string; description: string;
  original_title: string; original_description: string;
  project: string | null; priority: string; status: string;
  progress: number; version: number; created_by: string;
  requirement_url: string | null; requirement_doc_url: string | null; blocker: string | null; todo: string | null;
  created_at: string; updated_at: string; deleted_at: string | null;
  /** 列表接口附带：任务标签名（详情接口另有 tags 字段）。 */
  tags?: string[];
  /** 列表接口附带：活跃会话数，面板卡片显示会话标记。 */
  session_count?: number;
};

export type ChangeNotice = { kind: string };

export class Core {
  db: Db;
  /** 变更通知回调（main.ts 用来 emit 给 Panel）。 */
  onChange: (notice: ChangeNotice) => void = () => undefined;

  constructor(db: Db) { this.db = db; }

  // ---------- 基础工具 ----------

  private run(sql: string, ...params: unknown[]): import('node:sqlite').StatementSyncRunResult {
    return this.db.raw.prepare(sql).run(...params);
  }

  private get<T>(sql: string, ...params: unknown[]): T | undefined {
    return this.db.raw.prepare(sql).get(...params) as T | undefined;
  }

  private all<T>(sql: string, ...params: unknown[]): T[] {
    return this.db.raw.prepare(sql).all(...params) as T[];
  }

  transaction<T>(fn: () => T): T {
    this.db.raw.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.raw.exec('COMMIT');
      return result;
    } catch (error) {
      try { this.db.raw.exec('ROLLBACK'); } catch { /* 忽略 */ }
      throw error;
    }
  }

  audit(role: Role, actor: string, action: string, entity?: string, entityId?: string, detail?: unknown): void {
    this.run(
      'INSERT INTO audit_events (id, at, actor, role, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      newId(), nowIso(), actor, role, action, entity ?? null, entityId ?? null,
      detail === undefined ? null : JSON.stringify(detail),
    );
  }

  // ---------- 任务 ----------

  private nextTaskKey(): string {
    const row = this.get<{ value: string }>('SELECT value FROM meta WHERE key = ?', 'task_counter');
    const n = row ? Number(row.value) + 1 : 1;
    this.run(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      'task_counter', String(n),
    );
    return taskKeyOf(n);
  }

  createTask(role: Role, actor: string, input: Record<string, unknown>): TaskRow {
    if (role !== 'user') throw new HttpError(403, 'FORBIDDEN', 'Agent 不能直接创建正式任务，请使用 workboard_request_create 申请');
    const title = String(input.title ?? '').trim();
    if (!title) throw badRequest('任务标题不能为空');
    const description = String(input.description ?? '').trim();
    const project = normalizeProjectOrNull(input.project);
    const priority = normalizePriority(input.priority);
    const requirementUrl = optionalString(input.requirement_url);
    const requirementDocUrl = optionalString(input.requirement_doc_url);
    const blocker = optionalString(input.blocker);
    const todo = optionalString(input.todo);
    const id = newId();
    const at = nowIso();
    this.transaction(() => {
      this.run(
        `INSERT INTO tasks (id, task_key, title, description, original_title, original_description, project, priority, requirement_url, requirement_doc_url, blocker, todo, status, progress, version, created_by, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 1, ?, ?, ?, NULL)`,
        id, this.nextTaskKey(), title, description, title, description, project, priority,
        requirementUrl, requirementDocUrl, blocker, todo, actor, at, at,
      );
      this.setTags(id, toArrayOfStrings(input.tags));
      this.snapshotRevision(id, 1, actor, '创建任务');
      this.audit(role, actor, 'task.create', 'task', id, { title });
    });
    this.onChange({ kind: 'task.created' });
    return this.getTaskOrThrow(id);
  }

  getTaskOrThrow(idOrKey: string): TaskRow {
    const row = this.findTask(idOrKey);
    if (!row) throw notFound(`任务不存在：${idOrKey}`);
    return row;
  }

  findTask(idOrKey: string): TaskRow | undefined {
    return this.get<TaskRow>(
      'SELECT * FROM tasks WHERE (id = ? OR task_key = ?) AND deleted_at IS NULL', idOrKey, idOrKey,
    );
  }

  updateTask(role: Role, actor: string, idOrKey: string, input: Record<string, unknown>): TaskRow {
    if (role !== 'user') throw new HttpError(403, 'FORBIDDEN', 'Agent 不能直接修改任务，请使用 workboard_request_update 申请');
    const task = this.getTaskOrThrow(idOrKey);
    if (task.status === 'pending_review') {
      throw badRequest('任务正在等待完成报告审核，不能编辑；请先批准或驳回报告');
    }
    const expected = input.expected_version;
    const expectedVersion = typeof expected === 'number' ? expected : Number(expected);
    if (!Number.isInteger(expectedVersion)) throw badRequest('必须携带 expected_version 以做乐观锁校验');

    const fields: { sql: string; value: unknown }[] = [];
    if (input.title !== undefined) {
      const title = String(input.title).trim();
      if (!title) throw badRequest('任务标题不能为空');
      fields.push({ sql: 'title = ?', value: title });
    }
    if (input.description !== undefined) fields.push({ sql: 'description = ?', value: String(input.description).trim() });
    if (input.project !== undefined) {
      fields.push({ sql: 'project = ?', value: normalizeProjectOrNull(input.project) });
    }
    if (input.priority !== undefined) fields.push({ sql: 'priority = ?', value: normalizePriority(input.priority) });
    if (input.requirement_url !== undefined) fields.push({ sql: 'requirement_url = ?', value: optionalString(input.requirement_url) });
    if (input.requirement_doc_url !== undefined) fields.push({ sql: 'requirement_doc_url = ?', value: optionalString(input.requirement_doc_url) });
    if (input.blocker !== undefined) fields.push({ sql: 'blocker = ?', value: optionalString(input.blocker) });
    if (input.todo !== undefined) fields.push({ sql: 'todo = ?', value: optionalString(input.todo) });
    if (input.status !== undefined) {
      const status = normalizeStatus(input.status);
      if (status === 'completed') {
        throw badRequest('completed 状态只能通过完成报告审核设置（在“待审核”里批准报告）');
      }
      if (status === 'pending_review') throw badRequest('pending_review 状态由 Agent 提交完成报告自动进入');
      fields.push({ sql: 'status = ?', value: status });
    }
    if (input.progress !== undefined) fields.push({ sql: 'progress = ?', value: clampProgress(input.progress) });

    if (fields.length === 0 && input.tags === undefined) throw badRequest('没有任何要修改的字段');
    if (task.version !== expectedVersion) {
      throw conflict(`版本冲突：当前 version=${task.version}，请求携带 expected_version=${expectedVersion}`);
    }

    const newVersion = task.version + 1;
    const at = nowIso();
    this.transaction(() => {
      const sets = fields.map((f) => f.sql).join(', ');
      const sql = `UPDATE tasks SET ${sets}${fields.length ? ', ' : ''}version = ?, updated_at = ? WHERE id = ? AND version = ?`;
      const result = this.run(sql, ...fields.map((f) => f.value), newVersion, at, task.id, expectedVersion);
      if (result.changes === 0) throw conflict('版本冲突：任务已被并发修改');
      if (input.tags !== undefined) this.setTags(task.id, toArrayOfStrings(input.tags));
      this.snapshotRevision(task.id, newVersion, actor, '用户修改任务');
      this.audit(role, actor, 'task.update', 'task', task.id, { fields: fields.map((f) => f.sql), from_version: task.version, to_version: newVersion });
    });
    this.onChange({ kind: 'task.updated' });
    return this.getTaskOrThrow(task.id);
  }

  deleteTask(role: Role, actor: string, idOrKey: string): void {
    if (role !== 'user') throw new HttpError(403, 'FORBIDDEN', 'Agent 不能删除任务');
    const task = this.getTaskOrThrow(idOrKey);
    const at = nowIso();
    this.transaction(() => {
      this.run('UPDATE tasks SET deleted_at = ?, updated_at = ? WHERE id = ?', at, at, task.id);
      // 回收站里的任务不应继续在「待审核」里挂着无法处理的项目。
      this.run(
        "UPDATE agent_change_requests SET status = 'rejected', decided_at = ?, decided_note = ? WHERE task_id = ? AND status = 'pending'",
        at, '任务已删除', task.id,
      );
      this.run(
        "UPDATE completion_reports SET status = 'rejected', decided_at = ?, decided_note = ? WHERE task_id = ? AND status = 'pending'",
        at, '任务已删除', task.id,
      );
      this.audit(role, actor, 'task.delete', 'task', task.id, { title: task.title });
    });
    this.onChange({ kind: 'task.deleted' });
  }

  restoreTask(role: Role, actor: string, idOrKey: string): TaskRow {
    if (role !== 'user') throw new HttpError(403, 'FORBIDDEN', 'Agent 不能恢复任务');
    const task = this.get<TaskRow>('SELECT * FROM tasks WHERE (id = ? OR task_key = ?) AND deleted_at IS NOT NULL', idOrKey, idOrKey);
    if (!task) throw notFound('回收站中没有该任务');
    this.run('UPDATE tasks SET deleted_at = NULL, updated_at = ? WHERE id = ?', nowIso(), task.id);
    this.audit(role, actor, 'task.restore', 'task', task.id);
    this.onChange({ kind: 'task.restored' });
    return this.getTaskOrThrow(task.id);
  }

  purgeTask(role: Role, actor: string, idOrKey: string): void {
    if (role !== 'user') throw new HttpError(403, 'FORBIDDEN', 'Agent 不能彻底删除任务');
    const task = this.get<TaskRow>('SELECT * FROM tasks WHERE id = ? OR task_key = ?', idOrKey, idOrKey);
    if (!task) throw notFound('任务不存在');
    if (!task.deleted_at) throw badRequest('任务尚未进入回收站，先删除再彻底删除');
    this.transaction(() => {
      this.run('DELETE FROM task_tag_links WHERE task_id = ?', task.id);
      this.run('DELETE FROM task_revisions WHERE task_id = ?', task.id);
      this.run('DELETE FROM task_sessions WHERE task_id = ?', task.id);
      this.run('DELETE FROM completion_reports WHERE task_id = ?', task.id);
      this.run('DELETE FROM agent_change_requests WHERE task_id = ?', task.id);
      this.run('DELETE FROM tasks WHERE id = ?', task.id);
      this.audit(role, actor, 'task.purge', 'task', task.id, { title: task.title });
    });
    this.onChange({ kind: 'task.purged' });
  }

  listTasks(query: {
    project?: string | null; status?: string; q?: string; tag?: string; includeDeleted?: boolean; limit?: number; offset?: number;
  }): TaskRow[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (query.includeDeleted) {
      // 回收站视图：只要已删除的
      where.push('deleted_at IS NOT NULL');
    } else {
      where.push('deleted_at IS NULL');
    }
    if (query.project) { where.push('project = ?'); params.push(normalizeProjectOrNull(query.project)); }
    if (query.status && query.status !== 'all') { where.push('status = ?'); params.push(query.status); }
    if (query.q) {
      where.push('(title LIKE ? OR description LIKE ? OR task_key = ? OR requirement_url LIKE ? OR requirement_doc_url LIKE ? OR blocker LIKE ? OR todo LIKE ?)');
      const like = `%${query.q}%`;
      params.push(like, like, query.q.toUpperCase(), like, like, like, like);
    }
    if (query.tag) {
      where.push('id IN (SELECT l.task_id FROM task_tag_links l JOIN task_tags t ON t.id = l.tag_id WHERE t.name = ?)');
      params.push(query.tag);
    }
    const limit = Math.min(Math.max(1, Number(query.limit) || 200), 500);
    const offset = Math.max(0, Math.floor(Number(query.offset) || 0));
    const sql = `SELECT tasks.*,
      (SELECT COUNT(*) FROM task_sessions s WHERE s.task_id = tasks.id AND s.state = 'active') AS session_count
      FROM tasks WHERE ${where.join(' AND ')} ORDER BY updated_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`;
    const rows = this.all<TaskRow>(sql, ...params);
    this.attachTags(rows);
    return rows;
  }

  /** 给任务列表批量附带标签，避免逐条查询。 */
  private attachTags(rows: TaskRow[]): void {
    if (rows.length === 0) return;
    const ids = rows.map((row) => row.id);
    const links = this.all<{ task_id: string; name: string }>(
      `SELECT l.task_id, t.name FROM task_tag_links l JOIN task_tags t ON t.id = l.tag_id
       WHERE l.task_id IN (${ids.map(() => '?').join(',')}) ORDER BY t.name`,
      ...ids,
    );
    const byTask = new Map<string, string[]>();
    for (const link of links) {
      const list = byTask.get(link.task_id) ?? [];
      list.push(link.name);
      byTask.set(link.task_id, list);
    }
    for (const row of rows) row.tags = byTask.get(row.id) ?? [];
  }

  // ---------- 标签 ----------

  private setTags(taskId: string, names: string[]): void {
    this.run('DELETE FROM task_tag_links WHERE task_id = ?', taskId);
    for (const name of names) {
      let tag = this.get<{ id: string }>('SELECT id FROM task_tags WHERE name = ?', name);
      if (!tag) {
        const tagId = newId();
        this.run('INSERT INTO task_tags (id, name) VALUES (?, ?)', tagId, name);
        tag = { id: tagId };
      }
      this.run('INSERT INTO task_tag_links (task_id, tag_id) VALUES (?, ?) ON CONFLICT DO NOTHING', taskId, tag.id);
    }
  }

  tagsOf(taskId: string): string[] {
    return this.all<{ name: string }>(
      'SELECT t.name FROM task_tag_links l JOIN task_tags t ON t.id = l.tag_id WHERE l.task_id = ? ORDER BY t.name', taskId,
    ).map((r) => r.name);
  }

  /** 标签库：名称 + 仍在使用的任务数（不含回收站任务）。 */
  listTags(): { name: string; n: number }[] {
    return this.all<{ name: string; n: number }>(`
      SELECT t.name, COUNT(k.id) AS n
      FROM task_tags t
      LEFT JOIN task_tag_links l ON l.tag_id = t.id
      LEFT JOIN tasks k ON k.id = l.task_id AND k.deleted_at IS NULL
      GROUP BY t.id, t.name
      ORDER BY n DESC, t.name
    `);
  }

  /** 全局重命名标签；目标名称已存在时自动合并。 */
  renameTag(role: Role, actor: string, input: Record<string, unknown>): { name: string; merged: boolean; changed: boolean } {
    if (role !== 'user') throw new HttpError(403, 'FORBIDDEN', '只有用户可以重命名标签');
    const from = normalizeTagName(input.from);
    const to = normalizeTagName(input.to);
    if (from === to) return { name: to, merged: false, changed: false };
    const source = this.get<{ id: string }>('SELECT id FROM task_tags WHERE name = ?', from);
    if (!source) throw notFound(`标签不存在：${from}`);
    const target = this.get<{ id: string }>('SELECT id FROM task_tags WHERE name = ?', to);
    this.transaction(() => {
      if (target) {
        this.run(
          'INSERT OR IGNORE INTO task_tag_links (task_id, tag_id) SELECT task_id, ? FROM task_tag_links WHERE tag_id = ?',
          target.id, source.id,
        );
        this.run('DELETE FROM task_tag_links WHERE tag_id = ?', source.id);
        this.run('DELETE FROM task_tags WHERE id = ?', source.id);
      } else {
        this.run('UPDATE task_tags SET name = ? WHERE id = ?', to, source.id);
      }
      this.audit(role, actor, 'tag.rename', 'tag', source.id, { from, to, merged: Boolean(target) });
    });
    this.onChange({ kind: 'tag.renamed' });
    return { name: to, merged: Boolean(target), changed: true };
  }

  /** 全局删除标签：从所有任务移除并从标签库删除。 */
  deleteTag(role: Role, actor: string, input: Record<string, unknown>): { name: string; removed: number } {
    if (role !== 'user') throw new HttpError(403, 'FORBIDDEN', '只有用户可以删除标签');
    const name = normalizeTagName(input.name);
    const tag = this.get<{ id: string }>('SELECT id FROM task_tags WHERE name = ?', name);
    if (!tag) throw notFound(`标签不存在：${name}`);
    let removed = 0;
    this.transaction(() => {
      removed = Number(this.get<{ n: number }>('SELECT COUNT(*) AS n FROM task_tag_links WHERE tag_id = ?', tag.id)?.n ?? 0);
      this.run('DELETE FROM task_tag_links WHERE tag_id = ?', tag.id);
      this.run('DELETE FROM task_tags WHERE id = ?', tag.id);
      this.audit(role, actor, 'tag.delete', 'tag', tag.id, { name, tasks: removed });
    });
    this.onChange({ kind: 'tag.deleted' });
    return { name, removed };
  }

  reportProgress(role: Role, actor: string, taskId: string, input: Record<string, unknown>): TaskRow {
    const task = this.getTaskOrThrow(taskId);
    if (task.status === 'completed') {
      throw badRequest('任务已完成，不能汇报进度；如需重开，请由用户在任务详情中修改状态');
    }
    if (task.status === 'pending_review') {
      throw badRequest('任务正在等待完成报告审核，不能修改进度；请先批准或驳回报告');
    }
    if (task.status === 'cancelled') {
      throw badRequest('任务已取消，不能汇报进度');
    }
    const progress = clampProgress(input.progress);
    let status: string | null = null;
    if (input.status !== undefined) {
      const requested = normalizeStatus(input.status);
      if (requested !== 'in_progress' && requested !== 'blocked') {
        throw badRequest('汇报进度只能将任务切换为 in_progress 或 blocked；完成请提交完成报告');
      }
      status = requested;
    }
    const newVersion = task.version + 1;
    const at = nowIso();
    this.transaction(() => {
      let effectiveStatus = status;
      if (!effectiveStatus && task.status === 'pending') effectiveStatus = 'in_progress';
      if (effectiveStatus === 'completed' || effectiveStatus === 'pending_review') {
        throw badRequest('进度汇报不能进入 completed / pending_review');
      }
      const result = this.run(
        'UPDATE tasks SET progress = ?, status = COALESCE(?, status), version = ?, updated_at = ? WHERE id = ? AND version = ?',
        progress, effectiveStatus, newVersion, at, task.id, task.version,
      );
      if (result.changes === 0) throw conflict('版本冲突：任务已被并发修改，请重新读取任务');
      this.snapshotRevision(task.id, newVersion, actor, `进度汇报 ${progress}%`);
      this.audit(role, actor, 'task.progress', 'task', task.id, { progress, status: effectiveStatus });
    });
    this.onChange({ kind: 'task.updated' });
    return this.getTaskOrThrow(task.id);
  }

  // ---------- Session 关联（多对多，保留解除/失效状态） ----------

  linkSession(role: Role, actor: string, taskId: string, sessionId: string, title?: string | null, directory?: string | null): void {
    const task = this.getTaskOrThrow(taskId);
    if (!isNonEmptyString(sessionId)) throw badRequest('sessionId 不能为空');
    const existing = this.get<{ id: string; state: string }>(
      'SELECT id, state FROM task_sessions WHERE task_id = ? AND session_id = ?', task.id, sessionId,
    );
    const at = nowIso();
    if (existing) {
      this.run(
        'UPDATE task_sessions SET state = ?, linked_at = ?, last_seen_at = ?, unlinked_at = NULL, session_title = COALESCE(?, session_title), directory = COALESCE(?, directory) WHERE id = ?',
        'active', at, at, title ?? null, directory ?? null, existing.id,
      );
    } else {
      this.run(
        'INSERT INTO task_sessions (id, task_id, session_id, session_title, directory, state, linked_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        newId(), task.id, sessionId, title ?? null, directory ?? null, 'active', at, at,
      );
      this.audit(role, actor, 'session.link', 'task', task.id, { sessionId });
    }
    this.onChange({ kind: 'session.linked' });
  }

  unlinkSession(role: Role, actor: string, taskId: string, sessionId: string): void {
    if (role !== 'user' && role !== 'agent') throw badRequest('未知角色');
    const task = this.getTaskOrThrow(taskId);
    const row = this.get<{ id: string }>('SELECT id FROM task_sessions WHERE task_id = ? AND session_id = ?', task.id, sessionId);
    if (!row) throw notFound('该会话未关联到此任务');
    this.run('UPDATE task_sessions SET state = ?, unlinked_at = ? WHERE id = ?', 'unlinked', nowIso(), row.id);
    this.audit(role, actor, 'session.unlink', 'task', task.id, { sessionId });
    this.onChange({ kind: 'session.unlinked' });
  }

  /** Agent 工具调用时的自动关联与活跃时间更新。 */
  touchSession(taskId: string, sessionId: string, directory?: string | null): void {
    const at = nowIso();
    const existing = this.get<{ id: string }>('SELECT id FROM task_sessions WHERE task_id = ? AND session_id = ?', taskId, sessionId);
    if (existing) {
      this.run('UPDATE task_sessions SET last_seen_at = ?, directory = COALESCE(?, directory) WHERE id = ?', at, directory ?? null, existing.id);
    } else {
      this.run(
        'INSERT INTO task_sessions (id, task_id, session_id, directory, state, linked_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        newId(), taskId, sessionId, directory ?? null, 'active', at, at,
      );
      this.audit('agent', sessionId, 'session.link', 'task', taskId, { auto: true });
    }
  }

  sessionsOf(taskId: string): unknown[] {
    return this.all(
      'SELECT id, session_id, session_title, directory, state, linked_at, last_seen_at, unlinked_at FROM task_sessions WHERE task_id = ? ORDER BY COALESCE(last_seen_at, linked_at) DESC',
      taskId,
    );
  }

  /** Session 事件到达时：刷新标题与最近活跃，返回该会话关联的任务（活跃优先）。 */
  sessionsById(sessionId: string): { task_id: string; state: string }[] {
    return this.all('SELECT task_id, state FROM task_sessions WHERE session_id = ?', sessionId);
  }

  updateSessionTitle(sessionId: string, title: string): void {
    if (!isNonEmptyString(title)) return;
    this.run('UPDATE task_sessions SET session_title = ? WHERE session_id = ?', truncate(title, 300), sessionId);
  }

  // ---------- Agent 申请 ----------

  requestCreate(role: Role, actor: string, input: Record<string, unknown>): { id: string } {
    if (role !== 'agent') throw badRequest('只有 Agent 需要走申请流程；用户可直接创建任务');
    const title = String(input.title ?? '').trim();
    if (!title) throw badRequest('任务标题不能为空');
    const payload = {
      title,
      description: String(input.description ?? '').trim(),
      project: normalizeProjectOrNull(input.project),
      priority: normalizePriority(input.priority),
      tags: toArrayOfStrings(input.tags),
      requirement_url: optionalString(input.requirement_url),
      requirement_doc_url: optionalString(input.requirement_doc_url),
      blocker: optionalString(input.blocker),
      todo: optionalString(input.todo),
    };
    const id = newId();
    this.run(
      'INSERT INTO agent_change_requests (id, kind, task_id, payload, reason, status, requested_by, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?)',
      id, 'create', JSON.stringify(payload), optionalString(input.reason), 'pending', actor, nowIso(),
    );
    this.audit(role, actor, 'request.create', 'change_request', id, { title });
    this.onChange({ kind: 'request.created' });
    return { id };
  }

  requestUpdate(role: Role, actor: string, input: Record<string, unknown>): { id: string } {
    if (role !== 'agent') throw badRequest('只有 Agent 需要走申请流程；用户可直接修改任务');
    const task = this.getTaskOrThrow(String(input.task_id ?? input.taskId ?? ''));
    if (task.status === 'pending_review') {
      throw badRequest('任务正在等待完成报告审核，不能申请修改；请先批准或驳回报告');
    }
    const changes = (input.changes ?? {}) as Record<string, unknown>;
    if (!changes || typeof changes !== 'object') throw badRequest('缺少 changes');
    if (changes.status === 'completed') throw badRequest('完成状态请通过 workboard_submit_completion 提交完成报告');
    const expectedVersion = Number(input.expected_version ?? input.expectedVersion);
    if (!Number.isInteger(expectedVersion)) throw badRequest('必须携带 expected_version');
    const payload = {
      task_id: task.id, task_key: task.task_key, expected_version: expectedVersion,
      changes: sanitizeUpdateChanges(changes),
    };
    const id = newId();
    this.run(
      'INSERT INTO agent_change_requests (id, kind, task_id, payload, reason, status, requested_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      id, 'update', task.id, JSON.stringify(payload), optionalString(input.reason), 'pending', actor, nowIso(),
    );
    this.audit(role, actor, 'request.update', 'change_request', id, { task: task.task_key });
    this.onChange({ kind: 'request.created' });
    return { id };
  }

  listRequests(): unknown[] {
    return this.all(`
      SELECT r.*, t.task_key, t.title AS task_title
      FROM agent_change_requests r LEFT JOIN tasks t ON t.id = r.task_id
      WHERE r.status <> 'pending' OR r.task_id IS NULL OR t.deleted_at IS NULL
      ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC
    `);
  }

  decideRequest(role: Role, actor: string, requestId: string, decision: 'approved' | 'rejected', note?: string): void {
    if (role !== 'user') throw new HttpError(403, 'FORBIDDEN', '只有用户可以批准或拒绝申请');
    const request = this.get<{ id: string; kind: string; task_id: string | null; payload: string; status: string }>(
      'SELECT * FROM agent_change_requests WHERE id = ?', requestId,
    );
    if (!request) throw notFound('申请不存在');
    if (request.status !== 'pending') throw badRequest('该申请已处理');
    const payload = JSON.parse(request.payload) as Record<string, unknown>;
    this.transaction(() => {
      if (decision === 'approved' && request.kind === 'create') {
        const id = newId();
        const at = nowIso();
        const createdBy = `agent:${request.requested_by.replace(/^session:/, '')}`;
        this.run(
          `INSERT INTO tasks (id, task_key, title, description, original_title, original_description, project, priority, requirement_url, requirement_doc_url, blocker, todo, status, progress, version, created_by, created_at, updated_at, deleted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 1, ?, ?, ?, NULL)`,
          id, this.nextTaskKey(), payload.title, payload.description ?? '', payload.title, payload.description ?? '',
          normalizeProjectOrNull(payload.project), payload.priority ?? 'normal',
          payload.requirement_url ?? null, payload.requirement_doc_url ?? null, payload.blocker ?? null, payload.todo ?? null,
          createdBy, at, at,
        );
        this.setTags(id, Array.isArray(payload.tags) ? payload.tags.map(String) : []);
        this.snapshotRevision(id, 1, createdBy, '批准 Agent 创建申请');
      }
      if (decision === 'approved' && request.kind === 'update' && request.task_id) {
        const task = this.getTaskOrThrow(request.task_id);
        const changes = (payload.changes ?? {}) as Record<string, unknown>;
        const expectedVersion = Number(payload.expected_version);
        if (task.version !== expectedVersion) {
          throw conflict(`任务当前 version=${task.version}，与申请时的 expected_version=${expectedVersion} 不一致，请让 Agent 重新申请`);
        }
        const fields: { sql: string; value: unknown }[] = [];
        if (changes.title !== undefined) {
          const title = String(changes.title).trim();
          if (!title) throw badRequest('任务标题不能为空');
          fields.push({ sql: 'title = ?', value: title });
        }
        if (changes.description !== undefined) fields.push({ sql: 'description = ?', value: String(changes.description).trim() });
        if (changes.project !== undefined) fields.push({ sql: 'project = ?', value: normalizeProjectOrNull(changes.project) });
        if (changes.priority !== undefined) fields.push({ sql: 'priority = ?', value: normalizePriority(changes.priority) });
        if (changes.requirement_url !== undefined) fields.push({ sql: 'requirement_url = ?', value: optionalString(changes.requirement_url) });
        if (changes.requirement_doc_url !== undefined) fields.push({ sql: 'requirement_doc_url = ?', value: optionalString(changes.requirement_doc_url) });
        if (changes.blocker !== undefined) fields.push({ sql: 'blocker = ?', value: optionalString(changes.blocker) });
        if (changes.todo !== undefined) fields.push({ sql: 'todo = ?', value: optionalString(changes.todo) });
        if (changes.progress !== undefined) fields.push({ sql: 'progress = ?', value: clampProgress(changes.progress) });
        if (changes.status !== undefined) {
          const status = normalizeStatus(changes.status);
          if (status === 'completed' || status === 'pending_review') throw badRequest('该状态不允许由修改申请设置');
          fields.push({ sql: 'status = ?', value: status });
        }
        const newVersion = task.version + 1;
        const sets = fields.map((f) => f.sql).join(', ');
        const result = this.run(
          `UPDATE tasks SET ${sets ? sets + ', ' : ''}version = ?, updated_at = ? WHERE id = ? AND version = ?`,
          ...fields.map((f) => f.value), newVersion, nowIso(), task.id, expectedVersion,
        );
        if (result.changes === 0) throw conflict('版本冲突');
        if (changes.tags !== undefined) this.setTags(task.id, toArrayOfStrings(changes.tags));
        this.snapshotRevision(task.id, newVersion, `agent:${request.requested_by}`, '批准 Agent 修改申请');
      }
      this.run(
        'UPDATE agent_change_requests SET status = ?, decided_at = ?, decided_note = ?, applied_at = ? WHERE id = ?',
        decision, nowIso(), optionalString(note), decision === 'approved' ? nowIso() : null, requestId,
      );
      this.audit(role, actor, `request.${decision}`, 'change_request', requestId, {});
    });
    this.onChange({ kind: 'request.decided' });
  }

  // ---------- 完成报告 ----------

  submitCompletion(role: Role, actor: string, taskId: string, input: Record<string, unknown>): { id: string; task: TaskRow } {
    const task = this.getTaskOrThrow(taskId);
    if (task.status === 'completed') throw badRequest('任务已完成，无需重复提交报告');
    if (task.status === 'pending_review') throw badRequest('任务已有一份待审核的完成报告');
    const summary = String(input.summary ?? '').trim();
    if (!summary) throw badRequest('完成报告摘要不能为空');
    const expectedVersion = Number(input.expected_version);
    if (!Number.isInteger(expectedVersion)) throw badRequest('必须携带 expected_version');
    if (task.version !== expectedVersion) {
      throw conflict(`版本冲突：当前 version=${task.version}，请求携带 expected_version=${expectedVersion}`);
    }
    const id = newId();
    this.transaction(() => {
      this.run(
        'INSERT INTO completion_reports (id, task_id, session_id, summary, status, submitted_by, status_before, expected_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, task.id, isNonEmptyString(input.session_id) ? input.session_id : null, truncate(summary, 8000),
        'pending', actor, task.status, expectedVersion, nowIso(),
      );
      const result = this.run(
        "UPDATE tasks SET status = 'pending_review', version = ?, updated_at = ? WHERE id = ? AND version = ?",
        task.version + 1, nowIso(), task.id, expectedVersion,
      );
      if (result.changes === 0) throw conflict('版本冲突');
      this.snapshotRevision(task.id, task.version + 1, actor, '提交完成报告');
      this.audit(role, actor, 'completion.submit', 'task', task.id, { report: id });
    });
    this.onChange({ kind: 'completion.submitted' });
    return { id, task: this.getTaskOrThrow(task.id) };
  }

  listReports(): unknown[] {
    return this.all(`
      SELECT r.*, t.task_key, t.title AS task_title
      FROM completion_reports r JOIN tasks t ON t.id = r.task_id
      WHERE r.status <> 'pending' OR t.deleted_at IS NULL
      ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC
    `);
  }

  decideReport(role: Role, actor: string, reportId: string, decision: 'approved' | 'rejected', note?: string): void {
    if (role !== 'user') throw new HttpError(403, 'FORBIDDEN', '只有用户可以审核完成报告');
    const report = this.get<{
      id: string; task_id: string; status: string; status_before: string; expected_version: number;
    }>('SELECT * FROM completion_reports WHERE id = ?', reportId);
    if (!report) throw notFound('报告不存在');
    if (report.status !== 'pending') throw badRequest('该报告已处理');
    this.transaction(() => {
      const task = this.getTaskOrThrow(report.task_id);
      if (task.status !== 'pending_review') {
        throw conflict('任务已不在待审核状态，请刷新后重试');
      }
      if (task.version !== Number(report.expected_version) + 1) {
        throw conflict('任务在待审核期间被修改，请让提交人重新提交完成报告');
      }
      const newVersion = task.version + 1;
      if (decision === 'approved') {
        this.run(
          "UPDATE tasks SET status = 'completed', progress = 100, version = ?, updated_at = ? WHERE id = ?",
          newVersion, nowIso(), task.id,
        );
        this.snapshotRevision(task.id, newVersion, actor, '审核通过完成报告');
      } else {
        this.run(
          'UPDATE tasks SET status = ?, version = ?, updated_at = ? WHERE id = ?',
          report.status_before === 'pending_review' ? 'in_progress' : report.status_before,
          newVersion, nowIso(), task.id,
        );
        this.snapshotRevision(task.id, newVersion, actor, '驳回完成报告');
      }
      this.run(
        'UPDATE completion_reports SET status = ?, decided_at = ?, decided_note = ? WHERE id = ?',
        decision, nowIso(), optionalString(note), reportId,
      );
      this.audit(role, actor, `completion.${decision}`, 'task', task.id, { report: reportId });
    });
    this.onChange({ kind: 'completion.decided' });
  }

  // ---------- 详情 / 总览 / 辅助查询 ----------

  taskDetail(idOrKey: string): Record<string, unknown> {
    const task = this.getTaskOrThrow(idOrKey);
    return {
      task,
      tags: this.tagsOf(task.id),
      sessions: this.sessionsOf(task.id),
      revisions: this.all(
        'SELECT id, version, created_by, reason, created_at FROM task_revisions WHERE task_id = ? ORDER BY version DESC', task.id,
      ),
      reports: this.all(
        'SELECT * FROM completion_reports WHERE task_id = ? ORDER BY created_at DESC', task.id,
      ),
      pending_requests: this.all(
        "SELECT * FROM agent_change_requests WHERE task_id = ? AND status = 'pending' ORDER BY created_at DESC", task.id,
      ),
    };
  }

  overview(): Record<string, unknown> {
    const counts = Object.fromEntries(
      this.all<{ status: string; n: number }>(
        "SELECT status, COUNT(*) AS n FROM tasks WHERE deleted_at IS NULL GROUP BY status",
      ).map((r) => [r.status, r.n]),
    ) as Record<string, number>;
    for (const status of TASK_STATUSES) counts[status] ??= 0;
    const pendingRequests = this.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM agent_change_requests r LEFT JOIN tasks t ON t.id = r.task_id
       WHERE r.status = 'pending' AND (r.task_id IS NULL OR t.deleted_at IS NULL)`,
    )!.n;
    const pendingReports = this.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM completion_reports r JOIN tasks t ON t.id = r.task_id
       WHERE r.status = 'pending' AND t.deleted_at IS NULL`,
    )!.n;
    const projects = this.all<{ project: string; n: number }>(
      'SELECT project, COUNT(*) AS n FROM tasks WHERE deleted_at IS NULL AND project IS NOT NULL GROUP BY project ORDER BY project',
    );
    const activeSessions = this.all(
      "SELECT s.task_id, t.task_key, t.title AS task_title, s.session_id, s.session_title, s.directory, s.last_seen_at FROM task_sessions s JOIN tasks t ON t.id = s.task_id WHERE s.state = 'active' AND t.deleted_at IS NULL ORDER BY COALESCE(s.last_seen_at, s.linked_at) DESC LIMIT 12",
    );
    const trashed = this.get<{ n: number }>('SELECT COUNT(*) AS n FROM tasks WHERE deleted_at IS NOT NULL')!.n;
    return { counts, pendingRequests, pendingReports, projects, activeSessions, trashed };
  }

  listAudit(limit = 100): unknown[] {
    const safe = Number.isFinite(limit) ? Math.min(Math.max(1, Math.trunc(limit)), 500) : 100;
    return this.all(`SELECT * FROM audit_events ORDER BY at DESC LIMIT ${safe}`);
  }

  private snapshotRevision(taskId: string, version: number, actor: string, reason: string): void {
    const task = this.get<TaskRow>('SELECT * FROM tasks WHERE id = ?', taskId);
    if (!task) return;
    const snapshot = {
      title: task.title, description: task.description, project: task.project,
      priority: task.priority, status: task.status, progress: task.progress, tags: this.tagsOf(taskId),
      requirement_url: task.requirement_url, requirement_doc_url: task.requirement_doc_url, blocker: task.blocker, todo: task.todo,
    };
    this.run(
      'INSERT INTO task_revisions (id, task_id, version, snapshot, created_by, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      newId(), taskId, version, JSON.stringify(snapshot), actor, reason, nowIso(),
    );
  }

  // ---------- Session 事件适配 ----------

  /** 收到宿主 Session 事件：更新关联会话的标题与活跃时间。 */
  onSessionEvent(event: {
    type: string; sessionId: string; directory?: string | null; title?: string | null;
  }): void {
    this.updateSessionTitle(event.sessionId, event.title ?? '');
    const links = this.sessionsById(event.sessionId);
    const targets = links.filter((l) => l.state === 'active');
    if (targets.length === 0) return;
    // 只补充到最近活跃的关联任务，避免刷屏。
    const latest = this.all<{ task_id: string }>(
      `SELECT task_id FROM task_sessions WHERE session_id = ? AND state = 'active' ORDER BY COALESCE(last_seen_at, linked_at) DESC LIMIT 1`,
      event.sessionId,
    )[0];
    if (!latest) return;
    this.run("UPDATE task_sessions SET last_seen_at = ? WHERE session_id = ? AND state = 'active'", nowIso(), event.sessionId);
  }

  // ---------- 备份与恢复 ----------

  backupDir(): string { return path.join(this.db.dataDir, 'backups'); }

  exportBackup(actor: string): { file: string; name: string } {
    const dir = this.backupDir();
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const name = `workboard-backup-${stamp}.json`;
    const file = path.join(dir, name);
    const dump = this.transaction(() => this.dumpAll());
    const payload = { format: 'agent-workboard-backup', version: 1, exportedAt: nowIso(), data: dump };
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload), 'utf8');
    fs.renameSync(tmp, file);
    this.pruneBackups(dir, 14);
    this.audit('system', actor, 'backup.export', 'backup', name);
    return { file, name };
  }

  listBackups(): { name: string; size: number; mtime: string }[] {
    const dir = this.backupDir();
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
      .filter((n) => n.endsWith('.json') && n.startsWith('workboard-backup-'))
      .map((name) => {
        const st = fs.statSync(path.join(dir, name));
        return { name, size: st.size, mtime: st.mtime.toISOString() };
      })
      .sort((a, b) => b.name.localeCompare(a.name));
  }

  restoreBackup(role: Role, actor: string, name: string): { tasks: number } {
    if (role !== 'user') throw new HttpError(403, 'FORBIDDEN', '只有用户可以恢复备份');
    if (!/^[A-Za-z0-9._-]+$/.test(name) || !name.startsWith('workboard-backup-')) throw badRequest('非法备份文件名');
    const file = path.join(this.backupDir(), name);
    if (!fs.existsSync(file)) throw notFound('备份文件不存在');
    let parsed: { format?: string; data?: Record<string, unknown[]> };
    try {
      parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as typeof parsed;
    } catch {
      throw badRequest('备份文件不是有效 JSON');
    }
    if (parsed.format !== 'agent-workboard-backup' || !parsed.data) throw badRequest('不是 Agent WorkBoard 备份文件');
    const data = parsed.data;
    this.transaction(() => {
      // 按依赖顺序清空再导入。审计表保留历史（只追加原则），其余表整体替换。
      for (const table of ['task_tag_links', 'task_revisions', 'task_sessions', 'completion_reports', 'agent_change_requests', 'task_tags', 'tasks']) {
        this.run(`DELETE FROM ${table}`);
      }
      const tables = ['tasks', 'task_sessions', 'agent_change_requests', 'completion_reports', 'task_revisions', 'audit_events', 'task_tags', 'task_tag_links'];
      for (const table of tables) {
        const rows = data[table];
        if (!Array.isArray(rows)) continue;
        // 备份可能来自旧版本或被手工修改：只导入当前表真实存在的列。
        const columns = new Set(this.all<{ name: string }>(`PRAGMA table_info(${table})`).map((row) => row.name));
        for (const row of rows as Record<string, unknown>[]) {
          const keys = Object.keys(row).filter((key) => columns.has(key));
          if (keys.length === 0) continue;
          const placeholders = keys.map(() => '?').join(', ');
          this.run(`INSERT OR REPLACE INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`, ...keys.map((k) => row[k]));
        }
      }
      // 备份里的 meta 不可信：保留当前 schema_version，只重算任务编号计数器。
      const maxKey = this.all<{ task_key: string }>('SELECT task_key FROM tasks').reduce((acc, r) => {
        const n = Number(r.task_key.replace(/^WB-/, ''));
        return Number.isFinite(n) ? Math.max(acc, n) : acc;
      }, 0);
      this.run("INSERT INTO meta (key, value) VALUES ('task_counter', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(maxKey));
      this.run("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(SCHEMA_VERSION));
      this.audit('system', actor, 'backup.restore', 'backup', name);
    });
    this.onChange({ kind: 'backup.restored' });
    return {
      tasks: Array.isArray(data.tasks) ? data.tasks.length : 0,
    };
  }

  deleteBackup(role: Role, actor: string, name: string): void {
    if (role !== 'user') throw new HttpError(403, 'FORBIDDEN', '只有用户可以删除备份');
    if (!/^[A-Za-z0-9._-]+$/.test(name) || !name.startsWith('workboard-backup-')) throw badRequest('非法备份文件名');
    const file = path.join(this.backupDir(), name);
    if (fs.existsSync(file)) fs.unlinkSync(file);
    this.audit('system', actor, 'backup.delete', 'backup', name);
  }

  private pruneBackups(dir: string, keep: number): void {
    const names = fs.readdirSync(dir).filter((n) => n.startsWith('workboard-backup-') && n.endsWith('.json'))
      .sort((a, b) => b.localeCompare(a));
    for (const name of names.slice(keep)) {
      try { fs.unlinkSync(path.join(dir, name)); } catch { /* 忽略 */ }
    }
  }

  private dumpAll(): Record<string, unknown[]> {
    const tables = ['tasks', 'task_sessions', 'agent_change_requests', 'completion_reports', 'task_revisions', 'audit_events', 'task_tags', 'task_tag_links'];
    const out: Record<string, unknown[]> = {};
    for (const table of tables) {
      out[table] = this.all(`SELECT * FROM ${table}`);
    }
    return out;
  }
}

// ---------- 归一化辅助 ----------

const normalizeStatus = (value: unknown): TaskStatus => {
  const s = String(value ?? '');
  if (!TASK_STATUSES.includes(s as TaskStatus)) throw badRequest(`未知任务状态：${s}`);
  return s as TaskStatus;
};

const normalizePriority = (value: unknown): Priority => {
  const s = String(value ?? 'normal');
  return PRIORITIES.includes(s as Priority) ? (s as Priority) : 'normal';
};

const toArrayOfStrings = (value: unknown): string[] => {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean).map((s) => truncate(s, 40)).slice(0, 16);
  if (typeof value === 'string') return value.split(/[,，]/).map((s) => s.trim()).filter(Boolean).map((s) => truncate(s, 40)).slice(0, 16);
  return [];
};

const optionalString = (value: unknown): string | null => {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s ? truncate(s, 2000) : null;
};

/** 项目路径统一为正斜杠并去掉尾部斜杠，避免同一目录因分隔符不同被拆成两个项目。 */
const normalizeProjectOrNull = (value: unknown): string | null => {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/\\/g, '/').replace(/\/+$/, '');
  return normalized || null;
};

const normalizeTagName = (value: unknown): string => {
  const s = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!s) throw badRequest('标签名不能为空');
  if (/[,，]/.test(s)) throw badRequest('标签名不能包含逗号');
  return truncate(s, 40);
};

const sanitizeUpdateChanges = (changes: Record<string, unknown>): Record<string, unknown> => {
  const allowed = ['title', 'description', 'project', 'priority', 'status', 'tags', 'progress',
    'requirement_url', 'requirement_doc_url', 'blocker', 'todo'];
  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    if (changes[key] !== undefined) out[key] = changes[key];
  }
  if (Object.keys(out).length === 0) throw badRequest('changes 中没有任何允许修改的字段');
  return out;
};


