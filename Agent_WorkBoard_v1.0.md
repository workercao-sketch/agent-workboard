# Agent WorkBoard：产品需求与技术设计文档

**V1.0｜2026-12-05**

> 注：本文为 V1.0 初始需求文档，保留作历史参考；工作记录功能已移除，当前实现以 README 与源码为准。

> 目标：在 OpenChamber 侧边栏中，统一管理任务、Agent 执行记录与 Session 关联。

## 已确认的产品规则

1. **任务范围：** 全局统一管理，可按项目筛选。
2. **工作记录：** Agent 自动按执行阶段汇报。
3. **任务创建：** 用户手动创建；Agent 可以申请创建，但不能直接创建正式任务。

## 产品定位

Agent WorkBoard 是 OpenChamber 的侧边栏扩展，以任务为中心串联用户需求、Agent 执行过程、多个 Session 和最终交付。它不是聊天记录归档器，也不是独立 Web 管理平台。

## 核心架构

- **Panel：** 侧边栏界面，负责任务、工作记录、Session、审批展示。
- **Service：** 唯一业务入口，负责权限、参数校验、SQLite 事务和审计。
- **OpenCode Plugin：** 向 Agent 提供 WorkBoard Tools，通过 Service API 操作业务数据。
- **Session Events Adapter：** 接收宿主 Session 生命周期事件，作为工作记录的补充。
- **SQLite：** 本地长期数据存储。

> 重要：Plugin 不直接写 SQLite；Panel 不直接访问 SQLite。Plugin 与 Service 的通信、身份校验、Windows 运行行为必须先做 P0 原型验证。

## 主要页面

1. 总览
2. 全部任务（全局列表、项目筛选、搜索）
3. 看板
4. 工作记录
5. 待审核
6. 回收站

## 任务状态

| 内部值 | 中文显示 |
|---|---|
| `pending` | 待处理 |
| `in_progress` | 进行中 |
| `pending_review` | 待审核 |
| `completed` | 已完成 |
| `cancelled` | 已取消 |
| `blocked` | 受阻 |

`completed` 必须经过用户审核完成报告后才能设置。

## 权限规则

| 操作 | Agent | 用户 |
|---|---|---|
| 查询任务/读取原始要求 | 允许 | 允许 |
| 追加工作记录 | 允许 | 允许 |
| 汇报进度 | 允许 | 允许 |
| 申请创建/修改任务 | 允许 | 不需要申请 |
| 直接创建/修改正式任务 | 禁止 | 允许 |
| 删除/恢复任务 | 禁止 | 允许 |
| 提交完成报告 | 允许 | 允许 |
| 批准/拒绝申请或报告 | 禁止 | 允许 |

## 数据库表

首期建议包含：

- `tasks`：任务主表，含原始标题/描述、当前字段、项目、状态、进度、版本号、软删除时间。
- `work_logs`：追加式 Agent/用户工作记录。
- `task_sessions`：任务与 Session 多对多关联，保留解除关联和失效状态。
- `agent_change_requests`：Agent 创建/修改申请。
- `completion_reports`：完成报告及审核结果。
- `task_revisions`：任务字段版本快照。
- `audit_events`：关键操作审计。
- `task_tags`、`task_tag_links`：标签定义与关联。

关键约束：
- UUID/ULID 主键；`task_key` 使用可读编号。
- `tasks.version` 乐观锁；更新必须带 `expected_version`。
- 工作记录、版本历史、审计和完成报告默认只追加。
- Session 删除不得级联删除任务和日志。
- 时间统一 UTC 保存，界面本地化显示。
- SQLite 使用 WAL、外键和 busy timeout；Windows 多进程锁必须实测。

## Agent Tools 草案

| 工具 | 功能 |
|---|---|
| `workboard_list_tasks` | 查询任务 |
| `workboard_get_task` | 读取任务详情 |
| `workboard_append_log` | 追加工作记录 |
| `workboard_report_progress` | 汇报进度 |
| `workboard_request_create` | 申请创建任务 |
| `workboard_request_update` | 申请修改任务 |
| `workboard_submit_completion` | 提交完成报告 |

Agent Tool 的 Session 身份应从可信运行上下文注入，不能让模型随意伪造。Agent 必须明确指定 `task_id`，不得猜测当前任务。

## 开发阶段

| 阶段 | 范围 |
|---|---|
| P0 | 验证 SDK manifest、Panel、Service、Plugin 通信、Windows SQLite |
| P1 | 任务 CRUD、列表/看板、项目筛选 |
| P2 | Agent Tools、Session 关联、阶段性工作日志 |
| P3 | 申请审批、完成审核、审计 |
| P4 | 备份恢复、回收站、并发与 Windows 回归 |

## P0 必须验证

1. OpenChamber v2.9.0 实际安装环境中的 SDK manifest、Panel 和 Service 生命周期。
2. Plugin 是否能在受管 OpenCode 中加载，并通过授权通道访问 Service。
3. Service API 的身份校验和请求来源验证。
4. Windows SQLite 驱动、WAL、多进程锁和备份一致性。
5. Session Events 的真实事件名、负载结构和触发行为。
6. 扩展更新/卸载时数据目录的保留与删除行为。

## 数据目录提醒

OpenChamber SDK 提供 `OPENCHAMBER_SERVICE_DATA_DIR` 专属 Service 数据目录。更新/替换扩展时保留，但真正卸载扩展时会删除。因此必须实现数据库导出、备份和恢复；不要假设 SDK 一定提供卸载前确认钩子。

## 参考资料

- [OpenChamber v2.9.0](https://github.com/openchamber/openchamber/tree/v2.9.0)
- [官方 Tasks Demo](https://github.com/openchamber/openchamber/tree/v2.9.0/packages/sdk/examples/tasks-demo)
- [Tasks Demo Board](https://github.com/openchamber/openchamber/blob/v2.9.0/packages/sdk/examples/tasks-demo/panel/board.ts)
- [Tasks Demo 数据模型](https://github.com/openchamber/openchamber/blob/v2.9.0/packages/sdk/examples/tasks-demo/panel/tasks.ts)
- [SDK Session Events](https://github.com/openchamber/openchamber/blob/v2.9.0/packages/sdk/src/session-events.ts)
- [SDK Guest Services 文档](https://github.com/openchamber/openchamber/blob/v2.9.0/packages/sdk/GUEST_SERVICES.md)
- [OpenChamber Changelog](https://openchamber.dev/changelog/)

**文档定位：** 本文档是本地开发启动基线；所有 SDK 接口和运行时集成以锁定版本源码及 P0 实测为准。
