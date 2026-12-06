// @bun
// src/plugin/index.ts
var SERVICE_DOWN = `WorkBoard \u670D\u52A1\u5F53\u524D\u4E0D\u53EF\u7528\u3002\u53EF\u80FD\u539F\u56E0\uFF1A
` + `1) OpenChamber \u6269\u5C55 Agent WorkBoard \u5C1A\u672A\u5B89\u88C5\u6216\u672A\u6388\u6743\u672C\u5730\u670D\u52A1\uFF08\u8BBE\u7F6E \u2192 \u6269\u5C55\uFF09\uFF1B
` + `2) \u670D\u52A1\u8FDB\u7A0B\u6682\u65F6\u505C\u6B62\uFF08\u6253\u5F00 WorkBoard \u9762\u677F\u5373\u53EF\u81EA\u52A8\u62C9\u8D77\uFF09\u3002
` + "\u8BF7\u63D0\u793A\u7528\u6237\u5904\u7406\u540E\u91CD\u8BD5\u3002";
var readHandshake = async () => {
  const override = process.env.OPENCHAMBER_WORKBOARD_HANDSHAKE_DIR;
  const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
  if (!override && !home)
    return null;
  const fs = await import("fs");
  const path = await import("path");
  const file = override ? path.join(override, "handshake.json") : path.join(home, ".openchamber-workboard", "handshake.json");
  try {
    const text = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(text);
    if (parsed && parsed.v === 1 && Number.isInteger(parsed.port) && parsed.port > 0 && parsed.port < 65536 && typeof parsed.token === "string")
      return parsed;
    return null;
  } catch {
    return null;
  }
};
var callService = async (options) => {
  const handshake = await readHandshake();
  if (!handshake)
    return { status: 503, body: { error: { message: SERVICE_DOWN } } };
  const url = new URL(`http://127.0.0.1:${handshake.port}${options.path}`);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== "")
      url.searchParams.set(key, String(value));
  }
  const headers = {
    Authorization: `Bearer ${handshake.token}`,
    "x-workboard-session": options.context.sessionID
  };
  if (options.context.directory)
    headers["x-workboard-directory"] = options.context.directory;
  if (options.body !== undefined)
    headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(url, {
      method: options.method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    return { status: 503, body: { error: { message: SERVICE_DOWN } } };
  }
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
};
var STATUS_LABELS = {
  pending: "\u5F85\u5904\u7406",
  in_progress: "\u8FDB\u884C\u4E2D",
  pending_review: "\u5F85\u5BA1\u6838",
  completed: "\u5DF2\u5B8C\u6210",
  cancelled: "\u5DF2\u53D6\u6D88",
  blocked: "\u53D7\u963B"
};
var ok = (text) => ({ content: text });
var fail = (text) => ({ content: `\u5931\u8D25\uFF1A${text}` });
var errorMessage = (body) => {
  const error = body.error;
  return error?.message ?? `\u670D\u52A1\u8FD4\u56DE\u9519\u8BEF\uFF08HTTP \u72B6\u6001\u5F02\u5E38\uFF09`;
};
var requireSession = (context) => {
  return typeof context?.sessionID === "string" && context.sessionID ? context.sessionID : null;
};
var formatTaskLine = (task) => `${task.task_key} ${task.title}\uFF5C${STATUS_LABELS[task.status] ?? task.status}\uFF5C\u8FDB\u5EA6 ${task.progress}%\uFF5C\u7248\u672C v${task.version}${task.project ? `\uFF5C\u9879\u76EE ${task.project}` : ""}${task.tags?.length ? `\uFF5C\u6807\u7B7E ${task.tags.join("\u3001")}` : ""}`;
var formatTaskDetail = (detail) => {
  const task = detail.task;
  const tags = detail.tags ?? [];
  const sessions = detail.sessions ?? [];
  const lines = [];
  lines.push(`\u4EFB\u52A1 ${task.task_key}\uFF08id: ${task.id}\uFF09`);
  lines.push(`\u6807\u9898\uFF1A${task.title}`);
  if (task.description)
    lines.push(`\u63CF\u8FF0\uFF1A${task.description}`);
  lines.push(`\u539F\u59CB\u8981\u6C42\uFF1A${task.original_title}${task.original_description ? ` \u2014\u2014 ${task.original_description}` : ""}`);
  lines.push(`\u72B6\u6001\uFF1A${STATUS_LABELS[task.status] ?? task.status}\uFF5C\u8FDB\u5EA6 ${task.progress}%\uFF5C\u4F18\u5148\u7EA7 ${task.priority}\uFF5C\u7248\u672C v${task.version}`);
  if (task.project)
    lines.push(`\u9879\u76EE\uFF1A${task.project}`);
  if (task.requirement_url)
    lines.push(`\u9700\u6C42\u5730\u5740\uFF1A${task.requirement_url}`);
  if (task.requirement_doc_url)
    lines.push(`\u9700\u6C42\u6587\u6863\u5730\u5740\uFF1A${task.requirement_doc_url}`);
  if (task.blocker)
    lines.push(`\u963B\u585E\u70B9\uFF1A${task.blocker}`);
  if (task.todo)
    lines.push(`\u5F85\u529E\uFF1A${task.todo}`);
  if (tags.length)
    lines.push(`\u6807\u7B7E\uFF1A${tags.join("\u3001")}`);
  if (sessions.length) {
    lines.push(`\u5173\u8054\u4F1A\u8BDD\uFF08${sessions.length}\uFF09\uFF1A`);
    for (const s of sessions.slice(0, 5)) {
      lines.push(`  - ${s.session_id}${s.state !== "active" ? `\uFF08${s.state === "unlinked" ? "\u5DF2\u89E3\u9664" : "\u5DF2\u5931\u6548"}\uFF09` : ""}${s.session_title ? ` ${s.session_title}` : ""}`);
    }
  }
  lines.push("\u63D0\u793A\uFF1A\u4FEE\u6539\u4EFB\u52A1\u987B\u8D70 workboard_request_update \u7533\u8BF7\uFF1B\u5B8C\u6210\u987B\u63D0\u4EA4 workboard_submit_completion \u62A5\u544A\uFF0C\u7531\u7528\u6237\u5BA1\u6838\u3002");
  return lines.join(`
`);
};
var taskIdProperty = { type: "string", description: "\u4EFB\u52A1\u7F16\u53F7\uFF08\u5982 WB-0001\uFF09\u6216\u4EFB\u52A1 id\u3002\u5FC5\u987B\u660E\u786E\u6307\u5B9A\uFF0C\u4E0D\u8981\u731C\u6D4B\u3002" };
var expectedVersionProperty = { type: "integer", description: "\u4EFB\u52A1\u5F53\u524D\u7248\u672C\u53F7\uFF08\u8BFB\u53D6\u4EFB\u52A1\u8BE6\u60C5\u83B7\u5F97\uFF09\u3002\u7528\u4E8E\u4E50\u89C2\u9501\u6821\u9A8C\u3002" };
var statusEnum = ["pending", "in_progress", "pending_review", "completed", "cancelled", "blocked"];
var plugin_default = {
  id: "agent-workboard",
  setup: async (ctx) => {
    await ctx.tool.transform((tools) => {
      tools.add({
        name: "workboard_list_tasks",
        description: "\u67E5\u8BE2 WorkBoard \u4EFB\u52A1\u5217\u8868\u3002\u53EF\u7528\u9879\u76EE\u3001\u72B6\u6001\u3001\u5173\u952E\u8BCD\u8FC7\u6EE4\u3002",
        options: { codemode: false },
        input: {
          type: "object",
          properties: {
            project: { type: "string", description: "\u6309\u9879\u76EE\u76EE\u5F55\u8FC7\u6EE4\uFF0C\u53EF\u9009" },
            status: { type: "string", enum: statusEnum, description: "\u6309\u72B6\u6001\u8FC7\u6EE4\uFF0C\u53EF\u9009" },
            q: { type: "string", description: "\u6807\u9898/\u63CF\u8FF0\u5173\u952E\u8BCD\uFF0C\u53EF\u9009" },
            limit: { type: "number", description: "\u6700\u591A\u8FD4\u56DE\u6761\u6570\uFF081-500\uFF0C\u9ED8\u8BA4 50\uFF09" }
          },
          additionalProperties: false
        },
        async execute(input, context) {
          if (!requireSession(context))
            return fail("\u7F3A\u5C11\u4F1A\u8BDD\u8EAB\u4EFD\uFF0C\u65E0\u6CD5\u8C03\u7528 WorkBoard\u3002");
          const result = await callService({
            method: "GET",
            path: "/agent/tasks",
            context,
            query: { project: input.project, status: input.status, q: input.q, limit: input.limit }
          });
          if (result.status !== 200)
            return fail(errorMessage(result.body));
          const tasks = result.body;
          if (!Array.isArray(tasks) || tasks.length === 0)
            return ok("\u6CA1\u6709\u5339\u914D\u7684\u4EFB\u52A1\u3002\u5982\u9700\u65B0\u5EFA\u4EFB\u52A1\uFF0C\u8BF7\u4F7F\u7528 workboard_request_create \u63D0\u4EA4\u7533\u8BF7\u3002");
          return ok(`\u5171 ${tasks.length} \u4E2A\u4EFB\u52A1\uFF1A
${tasks.map(formatTaskLine).join(`
`)}`);
        }
      });
      tools.add({
        name: "workboard_get_task",
        description: "\u8BFB\u53D6\u4EFB\u52A1\u8BE6\u60C5\uFF1A\u5F53\u524D\u5B57\u6BB5\u3001\u539F\u59CB\u8981\u6C42\u4E0E\u5173\u8054\u4F1A\u8BDD\u3002",
        options: { codemode: false },
        input: {
          type: "object",
          properties: { task_id: taskIdProperty },
          required: ["task_id"],
          additionalProperties: false
        },
        async execute(input, context) {
          if (!requireSession(context))
            return fail("\u7F3A\u5C11\u4F1A\u8BDD\u8EAB\u4EFD\uFF0C\u65E0\u6CD5\u8C03\u7528 WorkBoard\u3002");
          const id = String(input.task_id ?? "");
          const result = await callService({ method: "GET", path: `/agent/tasks/${encodeURIComponent(id)}`, context });
          if (result.status !== 200)
            return fail(errorMessage(result.body));
          return ok(formatTaskDetail(result.body));
        }
      });
      tools.add({
        name: "workboard_report_progress",
        description: "\u6C47\u62A5\u4EFB\u52A1\u8FDB\u5EA6\u767E\u5206\u6BD4\u3002\u5F85\u5904\u7406\u4EFB\u52A1\u4F1A\u81EA\u52A8\u8F6C\u4E3A\u8FDB\u884C\u4E2D\uFF1B\u4E5F\u53EF\u6807\u8BB0 blocked\u3002",
        options: { codemode: false },
        input: {
          type: "object",
          properties: {
            task_id: taskIdProperty,
            progress: { type: "number", description: "\u8FDB\u5EA6\u767E\u5206\u6BD4 0-100" },
            status: { type: "string", enum: ["in_progress", "blocked"], description: "\u53EF\u5207\u6362\u5230\u8FDB\u884C\u4E2D/\u53D7\u963B\uFF0C\u53EF\u9009" }
          },
          required: ["task_id", "progress"],
          additionalProperties: false
        },
        async execute(input, context) {
          if (!requireSession(context))
            return fail("\u7F3A\u5C11\u4F1A\u8BDD\u8EAB\u4EFD\uFF0C\u65E0\u6CD5\u8C03\u7528 WorkBoard\u3002");
          const id = String(input.task_id ?? "");
          const result = await callService({
            method: "POST",
            path: `/agent/tasks/${encodeURIComponent(id)}/progress`,
            context,
            body: { progress: input.progress, status: input.status }
          });
          if (result.status !== 200)
            return fail(errorMessage(result.body));
          const task = result.body;
          return ok(`\u8FDB\u5EA6\u5DF2\u66F4\u65B0\uFF1A${task.task_key} \u73B0\u4E3A ${STATUS_LABELS[task.status] ?? task.status}\uFF0C\u8FDB\u5EA6 ${task.progress}%\uFF08v${task.version}\uFF09\u3002`);
        }
      });
      tools.add({
        name: "workboard_request_create",
        description: "\u7533\u8BF7\u521B\u5EFA\u4E00\u4E2A\u65B0\u4EFB\u52A1\uFF08\u9700\u8981\u7528\u6237\u5728\u201C\u5F85\u5BA1\u6838\u201D\u4E2D\u6279\u51C6\u540E\u624D\u4F1A\u6210\u4E3A\u6B63\u5F0F\u4EFB\u52A1\uFF09\u3002",
        options: { codemode: false },
        input: {
          type: "object",
          properties: {
            title: { type: "string", description: "\u4EFB\u52A1\u6807\u9898" },
            description: { type: "string", description: "\u4EFB\u52A1\u63CF\u8FF0/\u9A8C\u6536\u6807\u51C6" },
            project: { type: "string", description: "\u6240\u5C5E\u9879\u76EE\u76EE\u5F55\uFF0C\u53EF\u9009" },
            requirement_url: { type: "string", description: "\u9700\u6C42\u5730\u5740\uFF08\u94FE\u63A5\u3001\u5DE5\u5355\u53F7\u7B49\uFF09\uFF0C\u53EF\u9009" },
            requirement_doc_url: { type: "string", description: "\u9700\u6C42\u6587\u6863\u5730\u5740\uFF08\u94FE\u63A5\u6216\u672C\u5730\u8DEF\u5F84\uFF09\uFF0C\u53EF\u9009" },
            blocker: { type: "string", description: "\u963B\u585E\u70B9\uFF0C\u53EF\u9009" },
            todo: { type: "string", description: "\u5F85\u529E\u4E8B\u9879\uFF0C\u53EF\u9009" },
            tags: { type: "array", items: { type: "string" }, description: "\u6807\u7B7E\uFF0C\u53EF\u9009" },
            reason: { type: "string", description: "\u7533\u8BF7\u7406\u7531\uFF0C\u5C55\u793A\u7ED9\u7528\u6237" }
          },
          required: ["title"],
          additionalProperties: false
        },
        async execute(input, context) {
          if (!requireSession(context))
            return fail("\u7F3A\u5C11\u4F1A\u8BDD\u8EAB\u4EFD\uFF0C\u65E0\u6CD5\u8C03\u7528 WorkBoard\u3002");
          const result = await callService({
            method: "POST",
            path: "/agent/requests/create",
            context,
            body: {
              title: input.title,
              description: input.description,
              project: input.project,
              requirement_url: input.requirement_url,
              requirement_doc_url: input.requirement_doc_url,
              blocker: input.blocker,
              todo: input.todo,
              tags: input.tags,
              reason: input.reason
            }
          });
          if (result.status !== 200)
            return fail(errorMessage(result.body));
          return ok(`\u5DF2\u63D0\u4EA4\u521B\u5EFA\u7533\u8BF7\uFF08\u7533\u8BF7\u7F16\u53F7 ${String(result.body.id)}\uFF09\u3002\u63D0\u9192\u7528\u6237\u5728 WorkBoard \u9762\u677F\u201C\u5F85\u5BA1\u6838\u201D\u4E2D\u5904\u7406\u3002`);
        }
      });
      tools.add({
        name: "workboard_request_update",
        description: "\u7533\u8BF7\u4FEE\u6539\u4EFB\u52A1\u5B57\u6BB5\uFF08\u6807\u9898/\u63CF\u8FF0/\u9879\u76EE/\u4F18\u5148\u7EA7/\u72B6\u6001/\u6807\u7B7E/\u9700\u6C42\u5730\u5740/\u9700\u6C42\u6587\u6863\u5730\u5740/\u963B\u585E\u70B9/\u5F85\u529E\uFF09\u3002\u4E0D\u80FD\u7533\u8BF7 completed\uFF0C\u5B8C\u6210\u987B\u63D0\u4EA4\u5B8C\u6210\u62A5\u544A\u3002",
        options: { codemode: false },
        input: {
          type: "object",
          properties: {
            task_id: taskIdProperty,
            expected_version: expectedVersionProperty,
            changes: {
              type: "object",
              properties: {
                title: { type: "string" },
                description: { type: "string" },
                project: { type: "string" },
                priority: { type: "string", enum: ["low", "normal", "high", "urgent"] },
                status: { type: "string", enum: ["pending", "in_progress", "blocked", "cancelled"] },
                requirement_url: { type: "string" },
                requirement_doc_url: { type: "string" },
                blocker: { type: "string" },
                todo: { type: "string" },
                tags: { type: "array", items: { type: "string" } }
              },
              additionalProperties: false,
              description: "\u8981\u4FEE\u6539\u7684\u5B57\u6BB5"
            },
            reason: { type: "string", description: "\u4FEE\u6539\u7406\u7531\uFF0C\u5C55\u793A\u7ED9\u7528\u6237" }
          },
          required: ["task_id", "expected_version", "changes"],
          additionalProperties: false
        },
        async execute(input, context) {
          if (!requireSession(context))
            return fail("\u7F3A\u5C11\u4F1A\u8BDD\u8EAB\u4EFD\uFF0C\u65E0\u6CD5\u8C03\u7528 WorkBoard\u3002");
          const result = await callService({
            method: "POST",
            path: "/agent/requests/update",
            context,
            body: {
              task_id: input.task_id,
              expected_version: input.expected_version,
              changes: input.changes,
              reason: input.reason
            }
          });
          if (result.status !== 200)
            return fail(errorMessage(result.body));
          return ok(`\u5DF2\u63D0\u4EA4\u4FEE\u6539\u7533\u8BF7\uFF08\u7533\u8BF7\u7F16\u53F7 ${String(result.body.id)}\uFF09\u3002\u63D0\u9192\u7528\u6237\u5728 WorkBoard \u9762\u677F\u201C\u5F85\u5BA1\u6838\u201D\u4E2D\u5904\u7406\u3002`);
        }
      });
      tools.add({
        name: "workboard_submit_completion",
        description: "\u63D0\u4EA4\u4EFB\u52A1\u5B8C\u6210\u62A5\u544A\uFF08\u4EFB\u52A1\u8F6C\u4E3A\u5F85\u5BA1\u6838\uFF0C\u7531\u7528\u6237\u6279\u51C6\u540E\u624D\u6807\u8BB0\u4E3A\u5DF2\u5B8C\u6210\uFF09\u3002",
        options: { codemode: false },
        input: {
          type: "object",
          properties: {
            task_id: taskIdProperty,
            summary: { type: "string", description: "\u5B8C\u6210\u62A5\u544A\u6458\u8981\uFF1A\u505A\u4E86\u4EC0\u4E48\u3001\u7ED3\u679C\u3001\u9057\u7559\u95EE\u9898" },
            expected_version: expectedVersionProperty
          },
          required: ["task_id", "summary", "expected_version"],
          additionalProperties: false
        },
        async execute(input, context) {
          if (!requireSession(context))
            return fail("\u7F3A\u5C11\u4F1A\u8BDD\u8EAB\u4EFD\uFF0C\u65E0\u6CD5\u8C03\u7528 WorkBoard\u3002");
          const id = String(input.task_id ?? "");
          const result = await callService({
            method: "POST",
            path: `/agent/tasks/${encodeURIComponent(id)}/completion`,
            context,
            body: { summary: input.summary, expected_version: input.expected_version }
          });
          if (result.status !== 200)
            return fail(errorMessage(result.body));
          return ok("\u5B8C\u6210\u62A5\u544A\u5DF2\u63D0\u4EA4\uFF0C\u4EFB\u52A1\u8FDB\u5165\u201C\u5F85\u5BA1\u6838\u201D\u3002\u63D0\u9192\u7528\u6237\u5728 WorkBoard \u9762\u677F\u4E2D\u5BA1\u6838\u3002");
        }
      });
    });
  }
};
export {
  plugin_default as default
};
