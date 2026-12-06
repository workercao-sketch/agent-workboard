# Agent WorkBoard

OpenChamber 侧边栏扩展：以任务为中心串联用户需求、Agent 执行过程、多个 Session 和最终交付。
基于 [`Agent_WorkBoard_v1.0.md`](./Agent_WorkBoard_v1.0.md) 需求文档实现；工作记录功能已移除。

## 安装（普通用户）

要求 **OpenChamber 2.9.0 或更新版本**。

1. 打开 [Releases](https://github.com/workercao-sketch/agent-workboard/releases/latest)，下载最新的 `agent-workboard-<版本>.zip`。
2. 在 OpenChamber 中打开 **Settings → Extensions → Add**，选择刚下载的 zip。
3. 在批准对话框中允许：本地服务（保持运行 + 每日备份计划）、读取会话内容、向 OpenCode 添加插件，以及 `prompt` / `sessions` 能力。
4. 安装完成后，从 **左侧导航 → 页面 → 看板** 打开。

> 不要直接用 GitHub 的 “Download ZIP” 安装：仓库根目录是开发工作区，扩展清单在 `package/`。请使用 Releases 里的 zip，或按下方“从源码安装”选择 `package/` 文件夹。

## 目录结构

```
Agent_WorkBoard_v1.0.md   需求文档
src/                      TypeScript 源码
  service/                Service：唯一业务入口（HTTP API + SQLite + 审计 + 备份）
    main.ts               入口：路由、双通道身份校验、Session 事件适配、定时备份、握手
    core.ts               业务核心：权限矩阵、任务生命周期、审批流、乐观锁
    db.ts                 SQLite（node:sqlite）：WAL / 外键 / busy_timeout / 迁移
    util.ts               ID / 时间 / 错误
  panel/
    main.ts               单一工作台（四列看板 + 待审核抽屉 + 归档抽屉）
    session-picker.ts     任务详情「关联会话」选择器
    session-picker.test.ts
    task-paging.ts        任务列表分页
    task-paging.test.ts
  plugin/index.ts         OpenCode 插件：6 个 workboard_* 工具
package/                  可安装的 OpenChamber 扩展（index.html 手维护，JS 由构建生成）
  package.json            manifest（page + service + sessionEvents + opencodePlugin + tools）
  panel/                  index.html + main.js（IIFE）
  service/                main.js（ESM）
  plugin/                 index.js（ESM，无依赖）
scripts/
  build.ts                bun 构建脚本（含安装清单完整性检查）
  pack.mjs                生成可安装的 dist/agent-workboard-<version>.zip
  preview-server.mjs      假宿主预览服务器（浏览器里检查面板排版）
  smoke.mjs               Service 端到端冒烟测试（45 组断言）
  plugin-test.mjs         插件端到端测试（真实加载 + 6 工具 + 身份强制）
  seed.mjs                铺地数据：写入/清理演示任务（自动备份，可重复执行）
```

## 架构

```
Panel (iframe) ──serviceRequest──> OpenChamber 宿主 ──127.0.0.1──> Service ──> SQLite (WAL)
OpenCode Plugin (workboard_* 工具) ──握手文件+独立令牌──────────> Service
OpenChamber 宿主 ──POST /session-events──> Service（更新会话标题与活跃时间）
```

- **Panel** 不直接访问 SQLite，全部经宿主代理（宿主令牌）。
- **Plugin** 不直接写库，经握手文件（`~/.openchamber-workboard/handshake.json`，
  含端口 + 独立 Agent 令牌）调用 Service；Session 身份由 OpenCode 运行时上下文
  注入（`context.sessionID`），模型无法伪造。
- **权限矩阵**：宿主令牌 = 用户（全权）；握手令牌 = Agent（仅查询/汇报/申请/提交报告，
  直改任务、删除、审批一律 403）。
- **completed** 状态只能通过完成报告审核进入：Agent 或你本人都能提交完成报告，
  任务先进入「待审核」，由你批准后才会变为已完成。

## 数据与安全要点

- SQLite：WAL + `foreign_keys=ON` + `busy_timeout=5000`；时间统一 UTC 存储、界面本地化显示。
- 项目路径统一存为正斜杠并去掉尾部斜杠：service 写入时归一，`v3` 迁移会合并历史数据里的
  `D:\…` / `D:/…` 重复项；面板按归一后的路径分组筛选。
- 乐观锁：所有任务更新必须携带 `expected_version`，冲突返回 409。
- 只追加表：`task_revisions`、`completion_reports`、`audit_events`。
- Session 删除不级联任务；`task_sessions` 保留 `unlinked/stale` 状态。
- 备份：每日 10:00 定时（`service.schedule`）+ 手动导出，JSON 全量格式，保留 14 份；
  卸载扩展会删除 `OPENCHAMBER_SERVICE_DATA_DIR`，请及时导出。

## 开发

需要 **Node 22.13+**（Service 使用 `node:sqlite`）与 **Bun 1.4+**。

```bash
bun install          # 安装 @openchamber/sdk 2.9.0
bun run build        # 构建三个产物并校验安装清单
bun run check        # 校验构建产物 + 官方 check-guest 安装清单
bun run test         # 单元测试 + Service 冒烟 + 插件端到端
bun run pack         # 生成 dist/agent-workboard-<version>.zip
node scripts/seed.mjs        # 写入演示数据（先自动备份；重复执行会先清理旧铺地数据）
node scripts/seed.mjs --clean # 只清理铺地数据，保留真实任务
```

## 从源码安装（开发者）

```bash
git clone https://github.com/workercao-sketch/agent-workboard.git
cd agent-workboard
bun install
bun run build
bun run check
```

然后在 **Settings → Extensions → Add** 选择 `package/` 文件夹；或先 `bun run pack`，
选择生成的 `dist/agent-workboard-<版本>.zip`。批准对话框中允许：
本地服务（keepRunning + 每日备份计划）、读取会话内容（Session 事件）、
向 OpenCode 添加插件。本版本起还会申请 `prompt` 能力（用于在任务详情里新建会话），
更新扩展时请在批准对话框再确认一次。批准后服务自动拉起，OpenCode 在数秒内加载
`workboard_*` 工具。

面板入口：**左侧导航 → 页面 → 看板**（`contributes.page`，全屏页，桌面宽屏下内容限宽 1120px 居中）。

## 发布（维护者）

```bash
bun run build
bun run check
bun run test
bun run pack
gh release create v<版本> dist/agent-workboard-<版本>.zip --generate-notes
```

Agent 使用指引（模型可直接读到的工具描述已内置）：
- 查询/读详情/汇报进度：直接调用，必须显式给 `task_id`。
- 新建/修改任务：先 `workboard_request_create/update` 申请，等用户批准。
- 完成：`workboard_submit_completion` 提交报告，用户审核后才置为已完成。
