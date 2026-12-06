(() => {
  // node_modules/@openchamber/sdk/dist/api-version.js
  var OPENCHAMBER_SDK_CHANNEL = "openchamber.sdk";
  var OPENCHAMBER_SDK_API_VERSION = 1;
  // node_modules/@openchamber/sdk/dist/scrollbar-style.js
  var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
  var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
  function installGuestScrollbarActivity(doc) {
    const root = doc.documentElement;
    if (root.hasAttribute("data-oc-scrollbar-activity"))
      return;
    root.setAttribute("data-oc-scrollbar-activity", "");
    const timers = new WeakMap;
    doc.addEventListener("scroll", (event) => {
      const target = event.target === doc ? root : event.target;
      if (!(target instanceof Element))
        return;
      if (!target.hasAttribute("data-oc-scrolling"))
        target.setAttribute("data-oc-scrolling", "");
      const pending = timers.get(target);
      if (pending !== undefined)
        clearTimeout(pending);
      timers.set(target, setTimeout(() => {
        timers.delete(target);
        target.removeAttribute("data-oc-scrolling");
      }, 1000));
    }, { capture: true, passive: true });
  }
  var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;
  // node_modules/@openchamber/sdk/dist/workspace.js
  var GUEST_STORAGE_KEY_MAX = 128;
  var GUEST_STORAGE_VALUE_BYTES = 65536;
  // node_modules/@openchamber/sdk/dist/shells.js
  var GUEST_SHELL_ID_MAX = 128;
  var GUEST_SHELL_OUTPUT_TAIL_MAX = 65536;
  // node_modules/@openchamber/sdk/dist/microphone.js
  var GUEST_MICROPHONE_SAMPLE_RATE_MIN = 8000;
  var GUEST_MICROPHONE_SAMPLE_RATE_MAX = 192000;
  var GUEST_MICROPHONE_OPEN_TIMEOUT_MS = 120000;
  var createSampleQueue = (capacity) => {
    const chunks = [];
    let offset = 0;
    let queued = 0;
    return {
      push: (samples) => {
        chunks.push(samples);
        queued += samples.length;
        while (queued - offset > capacity && chunks.length > 1) {
          const dropped = chunks.shift();
          queued -= dropped?.length ?? 0;
          offset = 0;
        }
      },
      pull: (out) => {
        let written = 0;
        while (written < out.length && chunks.length > 0) {
          const head = chunks[0];
          const count = Math.min(out.length - written, head.length - offset);
          out.set(head.subarray(offset, offset + count), written);
          written += count;
          offset += count;
          if (offset >= head.length) {
            chunks.shift();
            queued -= head.length;
            offset = 0;
          }
        }
        out.fill(0, written);
      },
      clear: () => {
        chunks.length = 0;
        offset = 0;
        queued = 0;
      },
      get size() {
        return queued - offset;
      }
    };
  };
  // node_modules/@openchamber/sdk/dist/status-controls.js
  var GUEST_STATUS_CONTROLS_MAX = 4;
  var GUEST_STATUS_CONTROL_ID = /^[a-z][a-z0-9-]{0,39}$/;
  var GUEST_STATUS_CONTROL_LABEL_MAX = 60;
  var GUEST_STATUS_CONTROL_OPTIONS_MAX = 16;
  var GUEST_STATUS_CONTROL_VALUE_MAX = 80;
  var isControlObject = (value) => Object(value) === value && !Array.isArray(value);
  var hasOnlyKeys = (value, keys) => Object.keys(value).every((key) => keys.includes(key));
  var isLabel = (value) => String(value) === value && value.length >= 1 && value.length <= GUEST_STATUS_CONTROL_LABEL_MAX;
  var isValue = (value) => String(value) === value && value.length >= 1 && value.length <= GUEST_STATUS_CONTROL_VALUE_MAX;
  var isGuestStatusControls = (controls) => {
    if (!Array.isArray(controls) || controls.length > GUEST_STATUS_CONTROLS_MAX)
      return false;
    const ids = new Set;
    for (const control of controls) {
      if (!isControlObject(control) || !GUEST_STATUS_CONTROL_ID.test(control.id) || !isLabel(control.label))
        return false;
      if (control.disabled !== undefined && control.disabled !== true && control.disabled !== false)
        return false;
      if (ids.has(control.id))
        return false;
      ids.add(control.id);
      if (control.kind === "button") {
        if (!hasOnlyKeys(control, ["kind", "id", "label", "disabled"]))
          return false;
        continue;
      }
      if (control.kind !== "select" || !hasOnlyKeys(control, ["kind", "id", "label", "value", "options", "disabled"]))
        return false;
      if (!isValue(control.value) || !Array.isArray(control.options) || control.options.length < 1 || control.options.length > GUEST_STATUS_CONTROL_OPTIONS_MAX)
        return false;
      const values = new Set;
      for (const option of control.options) {
        if (!isControlObject(option) || !hasOnlyKeys(option, ["value", "label"]) || !isValue(option.value) || !isLabel(option.label) || values.has(option.value))
          return false;
        values.add(option.value);
      }
      if (!values.has(control.value))
        return false;
    }
    return true;
  };
  // node_modules/@openchamber/sdk/dist/manifest.js
  var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
  var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
  var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);
  // node_modules/@openchamber/sdk/dist/session-events.js
  var GUEST_SESSION_EVENT_TYPES = [
    "turn-finished",
    "turn-failed",
    "permission-asked",
    "question-asked",
    "turn-started",
    "session-created",
    "session-archived",
    "session-deleted"
  ];
  var SESSION_EVENTS_IDLE_MS = 10 * 60000;
  var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);
  // node_modules/@openchamber/sdk/dist/service-host.js
  var SERVICE_SCHEDULE_IDLE_MS = 10 * 60000;
  var MENTIONS_IDLE_MS = 10 * 60000;
  // node_modules/@openchamber/sdk/dist/file-editor.js
  var GUEST_FILE_EDITOR_CONTENT_MAX = 20000000;
  var GUEST_FILE_EDITOR_VERSION_MAX = 256;
  var patternExpressions = new Map;
  var fileEditorPayloadSize = (value) => ("bytes" in value) ? value.bytes.byteLength : value.content.length;
  var sameFileEditorDocument = (left, right) => {
    if (left.path !== right.path || left.readOnly !== right.readOnly)
      return false;
    if (left.encoding === "text" || right.encoding === "text") {
      return left.encoding === "text" && right.encoding === "text" && left.content === right.content;
    }
    if (left.bytes.byteLength !== right.bytes.byteLength)
      return false;
    for (let index = 0;index < left.bytes.byteLength; index += 1) {
      if (left.bytes[index] !== right.bytes[index])
        return false;
    }
    return true;
  };
  // node_modules/@openchamber/sdk/dist/popover.js
  var GUEST_POPOVER_ID = /^[A-Za-z0-9_-]{1,80}$/;
  var GUEST_POPOVER_COORDINATE_MAX = 1e5;
  var GUEST_POPOVER_WIDTH_MIN = 160;
  var GUEST_POPOVER_WIDTH_MAX = 640;
  var GUEST_POPOVER_HEIGHT_MIN = 48;
  var GUEST_POPOVER_HEIGHT_MAX = 480;
  var GUEST_POPOVER_DATA_MAX = 16000;
  var GUEST_POPOVER_DATA_DEPTH_MAX = 32;
  var GUEST_POPOVER_SIDES = ["left", "right", "top", "bottom"];
  var hasBoundedJsonTree = (value, depth = 0, budget = { remaining: GUEST_POPOVER_DATA_MAX }) => {
    if (--budget.remaining < 0 || depth >= GUEST_POPOVER_DATA_DEPTH_MAX)
      return false;
    if (value === null)
      return true;
    const children = Array.isArray(value) ? value : Object(value) === value ? Object.values(value) : [];
    for (const item of children) {
      if (!hasBoundedJsonTree(item, depth + 1, budget))
        return false;
    }
    return true;
  };
  var isFiniteJson = (value) => {
    if (value === null || value === true || value === false)
      return true;
    if (Array.isArray(value))
      return Object.keys(value).every((key) => /^(0|[1-9]\d*)$/.test(key) && Number(key) < value.length) && value.every(isFiniteJson);
    if (Object(value) === value) {
      const prototype = Object.getPrototypeOf(value);
      return (prototype === null || prototype === Object.prototype) && Object.values(value).every(isFiniteJson);
    }
    return String(value) === value || Number.isFinite(value);
  };
  var isGuestPopoverRequest = (request) => {
    try {
      if (String(request.id) !== request.id || !GUEST_POPOVER_ID.test(request.id) || !Number.isFinite(request.anchor.x) || Math.abs(request.anchor.x) > GUEST_POPOVER_COORDINATE_MAX || !Number.isFinite(request.anchor.y) || Math.abs(request.anchor.y) > GUEST_POPOVER_COORDINATE_MAX || !Number.isFinite(request.anchor.width) || !Number.isFinite(request.anchor.height) || request.anchor.width <= 0 || request.anchor.height <= 0 || request.anchor.width > GUEST_POPOVER_COORDINATE_MAX || request.anchor.height > GUEST_POPOVER_COORDINATE_MAX || !Number.isInteger(request.width) || request.width < GUEST_POPOVER_WIDTH_MIN || request.width > GUEST_POPOVER_WIDTH_MAX || !Number.isInteger(request.height) || request.height < GUEST_POPOVER_HEIGHT_MIN || request.height > GUEST_POPOVER_HEIGHT_MAX || request.side !== undefined && !GUEST_POPOVER_SIDES.includes(request.side) || request.focus !== undefined && request.focus !== true && request.focus !== false || !hasBoundedJsonTree(request.data) || !isFiniteJson(request.data))
        return false;
      return JSON.stringify(request.data).length <= GUEST_POPOVER_DATA_MAX;
    } catch {
      return false;
    }
  };

  // node_modules/@openchamber/sdk/dist/navigation.js
  var GUEST_COMMIT_SHA = /^[0-9a-f]{7,64}$/i;
  var isGuestCommitSha = (value) => GUEST_COMMIT_SHA.test(value);
  var GUEST_WALKTHROUGH_BASE_MAX = 255;
  var guestNavigationCalls = (request, nextId, refuse) => ({
    openSurface: (surfaceId, options) => request({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: "open-surface",
      id: nextId(),
      payload: options === undefined ? { surfaceId } : { surfaceId, options }
    }),
    openCommit: (sha) => isGuestCommitSha(sha) ? request({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: "open-commit", id: nextId(), payload: { sha } }) : refuse("Commit id must be 7 to 64 hex characters."),
    openWalkthrough: ({ base }) => {
      const trimmed = base.trim();
      if (!trimmed || trimmed.length > GUEST_WALKTHROUGH_BASE_MAX)
        return refuse(`Base must contain 1 to ${GUEST_WALKTHROUGH_BASE_MAX} characters.`);
      return request({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: "open-walkthrough", id: nextId(), payload: { base: trimmed } });
    }
  });

  // node_modules/@openchamber/sdk/dist/contract.js
  var GUEST_BLOCK_ANSWER_MAX = 2000;
  var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
  var isStartSessionResult = (value) => Boolean(value && "sessionId" in value);
  var isPromptResult = (value) => Boolean(value && "sent" in value && !("sessionId" in value));
  var GUEST_TOAST_MAX = 500;
  var GUEST_CLIPBOARD_TEXT_MAX = 32000;
  var GUEST_COMPOSE_TEXT_MAX = 16000;
  var GUEST_ATTACH_ID_MAX = 128;
  var GUEST_ATTACH_TITLE_MAX = 200;
  var GUEST_ATTACH_URL_MAX = 2000;
  var GUEST_ATTACH_TEXT_MAX = 16000;
  var GUEST_ATTACH_AUTHOR_MAX = 80;
  var GUEST_ATTACH_BRANCH_MAX = 200;
  var GUEST_ATTACH_DATA_MAX = 16000;
  var GUEST_REQUEST_PATH_MAX = 2000;
  var GUEST_REQUEST_TIMEOUT_MS = 20000;
  var GUEST_FILE_PATH_MAX = 1024;
  var GUEST_FILE_CONTENT_MAX = 2000000;
  var GUEST_GENERATE_PROMPT_MAX = 64000;
  var GUEST_GENERATE_SYSTEM_MAX = 8000;
  var GUEST_GENERATE_OUTPUT_TOKENS_MAX = 4000;
  var GUEST_GENERATE_TIMEOUT_MS = 960000;
  var GUEST_GENERATE_LATE_KEEP_MS = 60 * 60000;
  var GUEST_BADGE_MAX = 999;
  var GUEST_FRAME_HEIGHT_MAX = 1e4;
  var GUEST_RESOLVE_ERROR_MAX = 500;
  var HOST_REQUEST_ERROR_CODES = [
    "HOST_UNAVAILABLE",
    "HOST_TIMEOUT",
    "HOST_REJECTED",
    "DISCONNECTED",
    "DISABLED",
    "BAD_PATH",
    "NO_INTEGRATION",
    "NO_SERVICE",
    "SERVICE_FAILED",
    "REQUEST_FAILED",
    "RESPONSE_TOO_LARGE",
    "NO_SESSION",
    "SESSION_BUSY",
    "NOT_GRANTED",
    "NO_DIRECTORY",
    "NOT_FOUND",
    "FILE_TOO_LARGE",
    "DENIED",
    "NO_MODEL",
    "MODEL_FAILED",
    "UNSUPPORTED"
  ];
  var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
  var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
  var isHostRequestErrorCode = (value) => hostRequestErrorCodeSet.has(value);
  var resolveHostRequestErrorCode = (value) => value && isHostRequestErrorCode(value) ? value : "HOST_REJECTED";
  var isJsonValue = (value) => {
    if (value === undefined)
      return false;
    if (value === null || value === true || value === false)
      return true;
    if (String(value) === value)
      return true;
    if (Number(value) === value)
      return Number.isFinite(value);
    if (Array.isArray(value))
      return value.every(isJsonValue);
    if (Object(value) === value)
      return Object.values(value).every(isJsonValue);
    return false;
  };
  var isAttachData = (value) => isJsonValue(value) && JSON.stringify(value).length <= GUEST_ATTACH_DATA_MAX;
  var clampBranch = (value) => value?.trim().slice(0, GUEST_ATTACH_BRANCH_MAX) ?? "";
  var clampAttachRequest = (request) => {
    const id = request.id.trim().slice(0, GUEST_ATTACH_ID_MAX);
    const title = request.title.trim().slice(0, GUEST_ATTACH_TITLE_MAX);
    const url = request.url.trim().slice(0, GUEST_ATTACH_URL_MAX);
    const text = request.text?.trim().slice(0, GUEST_ATTACH_TEXT_MAX);
    const author = request.author?.trim().slice(0, GUEST_ATTACH_AUTHOR_MAX);
    const kind = request.kind === "pull" ? "pull" : "issue";
    const next = {
      providerId: request.providerId.trim(),
      id,
      title: title || id,
      url,
      kind
    };
    if (text) {
      next.text = text;
    }
    if (author) {
      next.author = author;
    }
    if (kind === "pull") {
      const head = clampBranch(request.branches?.head);
      const base = clampBranch(request.branches?.base);
      if (head && base) {
        next.branches = { head, base };
      }
    }
    if (isAttachData(request.data)) {
      next.data = request.data;
    }
    return next;
  };
  var clampStartSessionRequest = (request) => {
    const next = clampAttachRequest(request);
    if (request.projectId)
      next.projectId = request.projectId;
    if (request.navigation)
      next.navigation = request.navigation;
    if (request.worktree) {
      next.worktree = request.worktree;
    }
    return next;
  };
  var clampPromptRequest = (request) => {
    const next = {
      text: request.text.trim().slice(0, GUEST_COMPOSE_TEXT_MAX)
    };
    if (request.send) {
      next.send = true;
    }
    return next;
  };
  var clampBadgeCount = (count) => {
    if (count === null || !Number.isFinite(count))
      return null;
    return Math.min(GUEST_BADGE_MAX, Math.max(0, Math.round(count)));
  };
  var clampFrameHeight = (height) => {
    if (!Number.isFinite(height))
      return 0;
    return Math.min(GUEST_FRAME_HEIGHT_MAX, Math.max(0, Math.ceil(height)));
  };
  var isGuestFilePath = (value) => value.length > 0 && value.length <= GUEST_FILE_PATH_MAX && !value.includes("\x00") && !value.includes("\\");
  var isGuestRequestPath = (value) => {
    if (!value.startsWith("/") || value.includes("\x00") || value.includes("\\") || value.includes("://")) {
      return false;
    }
    if (value.length > GUEST_REQUEST_PATH_MAX) {
      return false;
    }
    const segments = value.split("/");
    return !segments.some((segment) => segment === "." || segment === "..");
  };
  var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
  var isServiceStatusResult = (value) => Boolean(value && "status" in value && serviceStatusSet.has(String(value.status)) && !("body" in value));
  var isGuestRequestResult = (value) => Boolean(value && "status" in value && "body" in value && Number.isInteger(value.status));
  var isFileReadResult = (value) => Boolean(value && "content" in value && String(value.content) === value.content);
  var isFileWriteResult = (value) => Boolean(value && "written" in value && value.written === true);
  var isFileListResult = (value) => Boolean(value && "entries" in value && Array.isArray(value.entries));
  var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);
  var isFileStatResult = (value) => Boolean(value && "kind" in value && "size" in value && fileStatKindSet.has(String(value.kind)) && Number.isFinite(value.size));
  var isGenerateResult = (value) => Boolean(value && "text" in value && String(value.text) === value.text && !("status" in value));
  var HOST_PUSH_TYPES = new Set([
    "workspace",
    "shells",
    "ready",
    "directory",
    "session",
    "connection",
    "settings",
    "session-lifecycle",
    "item",
    "resolve",
    "action",
    "service-event",
    "status-control-event",
    "popover-closed",
    "file-open",
    "file-snapshot",
    "file-saved",
    "generate-late",
    "microphone-audio",
    "microphone-ended"
  ]);
  var asWireRecord = (data) => Object(data) === data ? data : null;
  var isNonEmptyString = (value) => String(value) === value && value.length > 0;
  var readResultMessage = (wire) => {
    if (!isNonEmptyString(wire.id))
      return null;
    if (wire.ok === true) {
      const message = {
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "result",
        id: wire.id,
        ok: true
      };
      if (Object(wire.payload) === wire.payload) {
        message.payload = wire.payload;
      }
      return message;
    }
    if (wire.ok === false && isNonEmptyString(wire.error)) {
      return {
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "result",
        id: wire.id,
        ok: false,
        error: wire.error,
        code: resolveHostRequestErrorCode(isNonEmptyString(wire.code) ? wire.code : undefined)
      };
    }
    return null;
  };
  var readHostMessage = (data) => {
    const wire = asWireRecord(data);
    if (!wire || wire.channel !== OPENCHAMBER_SDK_CHANNEL || wire.v !== OPENCHAMBER_SDK_API_VERSION)
      return null;
    if (wire.type === "result")
      return readResultMessage(wire);
    if (!HOST_PUSH_TYPES.has(String(wire.type)) || Object(wire.payload) !== wire.payload)
      return null;
    return wire;
  };

  // node_modules/@openchamber/sdk/dist/session-links.js
  var guestSessionLinkCalls = (request, nextId, refuse, hostSupportsTargets) => {
    const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION };
    const badTarget = (sessionId) => sessionId !== undefined && (!sessionId.trim() || sessionId.length > 1024);
    const unsupported = () => refuse("UNSUPPORTED", "This OpenChamber cannot target a session or remove a link.");
    return {
      sessionLink: (payload) => {
        if (badTarget(payload.sessionId))
          return refuse("HOST_REJECTED", "Identity must contain 1 to 1024 characters.");
        if (payload.sessionId !== undefined && !hostSupportsTargets())
          return unsupported();
        return request({ ...envelope, type: "session-link", id: nextId(), payload: { ...clampAttachRequest(payload), sessionId: payload.sessionId } });
      },
      sessionUnlink: ({ url, sessionId }) => {
        if (badTarget(sessionId))
          return refuse("HOST_REJECTED", "Identity must contain 1 to 1024 characters.");
        if (!hostSupportsTargets())
          return unsupported();
        const address = url.trim().slice(0, GUEST_ATTACH_URL_MAX);
        if (!address)
          return refuse("BAD_PATH", "A link URL is required.");
        return request({ ...envelope, type: "session-unlink", id: nextId(), payload: { url: address, sessionId } });
      }
    };
  };

  // node_modules/@openchamber/sdk/dist/project-icon.js
  var isGuestProjectIcon = (value) => {
    if (!value || Object(value) !== value)
      return false;
    const icon = value;
    if (icon.kind === "image") {
      const mime = String(icon.mime);
      const dataUrl = String(icon.dataUrl);
      const background = icon.background === null ? null : String(icon.background);
      return mime === icon.mime && mime.length > 0 && dataUrl === icon.dataUrl && dataUrl.startsWith("data:") && (background === null || background === icon.background);
    }
    if (icon.kind === "symbol") {
      const symbol = String(icon.symbol);
      const color = icon.color === null ? null : String(icon.color);
      return symbol === icon.symbol && symbol.length > 0 && (color === null || color === icon.color);
    }
    return false;
  };

  // node_modules/@openchamber/sdk/dist/workspace-client.js
  var guestWorkspaceCalls = (send, nextId, requireIdentity, refuse) => {
    const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION };
    const readWorkspace = async (query) => {
      if (query.kind !== "projects")
        requireIdentity(query.projectId);
      const result = await send({ ...envelope, type: "workspace-read", id: nextId(), payload: query });
      if (!result || !("kind" in result) || !("state" in result) || result.kind !== query.kind)
        return refuse("Host did not return workspace data.");
      return result;
    };
    return {
      listProjects: async () => {
        const result = await readWorkspace({ kind: "projects" });
        if (result.kind !== "projects")
          return refuse("Expected projects.");
        return result;
      },
      getProjectIcon: async (projectId) => {
        requireIdentity(projectId);
        const result = await send({ ...envelope, type: "project-icon", id: nextId(), payload: { projectId } });
        if (!isGuestProjectIcon(result))
          return refuse("Host did not return a project icon.");
        return result;
      },
      listWorktrees: async (projectId) => {
        const result = await readWorkspace({ kind: "worktrees", projectId });
        if (result.kind !== "worktrees")
          return refuse("Expected worktrees.");
        return result;
      },
      listSessions: async (projectId) => {
        const result = await readWorkspace({ kind: "sessions", projectId });
        if (result.kind !== "sessions")
          return refuse("Expected sessions.");
        return result;
      }
    };
  };

  // node_modules/@openchamber/sdk/dist/host.js
  var isKeyEvent = (event) => ("key" in event) && ("metaKey" in event) && ("ctrlKey" in event);
  var isSaveShortcut = (event) => (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s";

  class HostRequestError extends Error {
    code;
    constructor(code, message) {
      super(message);
      this.name = "HostRequestError";
      this.code = code;
    }
  }
  var rejectBadPath = () => Promise.reject(new HostRequestError("BAD_PATH", 'Request path must start with "/" and stay on the declared origin.'));
  var rejectBadFilePath = () => Promise.reject(new HostRequestError("BAD_PATH", `File path must be 1 to ${GUEST_FILE_PATH_MAX} characters without NUL or backslash.`));
  var deviceStorageScope = (options) => {
    if (options === undefined)
      return;
    if (Object(options) !== options || Array.isArray(options) || options.scope !== undefined && options.scope !== "instance" && options.scope !== "device") {
      throw new HostRequestError("HOST_REJECTED", 'Storage scope must be "instance" or "device".');
    }
    return options.scope === "device" ? "device" : undefined;
  };
  var nextId = (n) => {
    n.value += 1;
    return `oc-${n.value}`;
  };
  var connectHost = (options = {}) => {
    const target = options.target ?? ("window" in globalThis ? window : null);
    if (!target) {
      throw new HostRequestError("HOST_UNAVAILABLE", "No window. connectHost runs in a browser frame.");
    }
    const acceptSource = options.acceptSource ?? ((source) => source === target.parent);
    const requestTimeoutMs = options.requestTimeoutMs ?? GUEST_REQUEST_TIMEOUT_MS;
    const readyListeners = new Set;
    const directoryListeners = new Set;
    const sessionListeners = new Set;
    const lifecycleListeners = new Set;
    const connectionListeners = new Set;
    const settingsListeners = new Set;
    const itemListeners = new Set;
    const blockListeners = new Set;
    const serviceEventListeners = new Set;
    const statusControlListeners = new Set;
    const popoverClosedListeners = new Set;
    const lateGenerateListeners = new Set;
    const unclaimedLateGenerate = [];
    let resolveHandler = null;
    let actionHandler = null;
    const fileOpenListeners = new Set;
    const fileSavedListeners = new Set;
    let fileSnapshotHandler = null;
    let lastFile = null;
    let saveShortcutInstalled = false;
    const pending = new Map;
    const workspaceListeners = new Map;
    const shellsListeners = new Map;
    let disposed = false;
    const ids = { value: 0 };
    let lastReady = null;
    let lastLifecycle = null;
    let popoverPointerActive = false;
    let popoverFocusActive = false;
    let popoverActivityReported = null;
    let microphone = null;
    const lifecycleFromSession = (session) => {
      if (!session)
        return null;
      return {
        sessionId: session.id,
        phase: session.busy ? "started" : "completed"
      };
    };
    const post = (message) => {
      target.parent.postMessage(message, "*");
    };
    const listenForLateGenerate = () => {
      if (disposed || target.parent === target || lateGenerateListeners.size === 0 || lastReady?.features?.lateGenerateResults !== true)
        return;
      post({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: "generate-late-listen" });
    };
    const emit = (listeners, value) => {
      for (const listener of listeners) {
        try {
          listener(value);
        } catch (error) {
          console.error(error);
        }
      }
    };
    const onMessage = (event) => {
      if (!(event instanceof MessageEvent))
        return;
      if (!acceptSource(event.source))
        return;
      const message = readHostMessage(event.data);
      if (!message)
        return;
      if (message.type === "workspace") {
        const listener = workspaceListeners.get(message.payload.subscriptionId);
        if (listener)
          emit([listener], message.payload.snapshot);
        return;
      }
      if (message.type === "shells") {
        const listener = shellsListeners.get(message.payload.subscriptionId);
        if (listener)
          emit([listener], message.payload.snapshot);
        return;
      }
      if (message.type === "microphone-audio") {
        microphone?.queue.push(message.payload.samples);
        return;
      }
      if (message.type === "microphone-ended") {
        const open = microphone;
        if (!open)
          return;
        microphone = null;
        open.release();
        emit(open.endedListeners, message.payload.reason);
        return;
      }
      if (message.type === "ready") {
        lastReady = message.payload;
        lastLifecycle = lifecycleFromSession(message.payload.session);
        emit(readyListeners, message.payload);
        emit(directoryListeners, message.payload.directory);
        emit(sessionListeners, message.payload.session);
        if (lastLifecycle) {
          emit(lifecycleListeners, lastLifecycle);
        }
        emit(connectionListeners, message.payload.connection);
        emit(settingsListeners, message.payload.settings);
        emit(itemListeners, message.payload.item);
        if (message.payload.block)
          emit(blockListeners, message.payload.block);
        listenForLateGenerate();
        return;
      }
      if (message.type === "service-event") {
        emit(serviceEventListeners, message.payload);
        return;
      }
      if (message.type === "generate-late") {
        if (lateGenerateListeners.size === 0)
          unclaimedLateGenerate.push(message.payload);
        else
          emit(lateGenerateListeners, message.payload);
        return;
      }
      if (message.type === "directory") {
        if (lastReady) {
          lastReady = { ...lastReady, directory: message.payload.directory };
        }
        emit(directoryListeners, message.payload.directory);
        return;
      }
      if (message.type === "session") {
        if (lastReady) {
          lastReady = { ...lastReady, session: message.payload.session };
        }
        if (!message.payload.session) {
          lastLifecycle = null;
        } else if (lastLifecycle?.sessionId !== message.payload.session.id) {
          lastLifecycle = lifecycleFromSession(message.payload.session);
        }
        emit(sessionListeners, message.payload.session);
        return;
      }
      if (message.type === "session-lifecycle") {
        lastLifecycle = message.payload;
        emit(lifecycleListeners, message.payload);
        return;
      }
      if (message.type === "connection") {
        if (lastReady) {
          lastReady = { ...lastReady, connection: message.payload.connection };
        }
        emit(connectionListeners, message.payload.connection);
        return;
      }
      if (message.type === "settings") {
        if (lastReady) {
          lastReady = { ...lastReady, settings: message.payload.settings };
        }
        emit(settingsListeners, message.payload.settings);
        return;
      }
      if (message.type === "item") {
        if (lastReady) {
          lastReady = { ...lastReady, item: message.payload.item };
        }
        emit(itemListeners, message.payload.item);
        const receipt = event.ports[0];
        receipt?.postMessage(null);
        receipt?.close();
        return;
      }
      if (message.type === "status-control-event") {
        emit(statusControlListeners, message.payload);
        return;
      }
      if (message.type === "popover-closed") {
        emit(popoverClosedListeners, message.payload);
        return;
      }
      if (message.type === "action") {
        const answer = (payload) => {
          if (!disposed)
            post({
              channel: OPENCHAMBER_SDK_CHANNEL,
              v: OPENCHAMBER_SDK_API_VERSION,
              type: "action-result",
              id: message.id,
              payload
            });
        };
        const handler = actionHandler;
        if (!handler) {
          answer({ ok: false, error: "This extension does not handle background actions." });
          return;
        }
        Promise.resolve().then(() => handler(message.payload)).then(() => answer({ ok: true }), (error) => {
          const text = (error instanceof Error ? error.message : String(error)).trim();
          answer({ ok: false, error: (text || "Action failed.").slice(0, GUEST_RESOLVE_ERROR_MAX) });
        });
        return;
      }
      if (message.type === "file-open") {
        const next = message.payload;
        if (lastFile && sameFileEditorDocument(lastFile, next))
          return;
        lastFile = next;
        emit(fileOpenListeners, message.payload);
        return;
      }
      if (message.type === "file-saved") {
        emit(fileSavedListeners, message.payload.version);
        return;
      }
      if (message.type === "file-snapshot") {
        const answer = (payload) => {
          if (!disposed)
            post({
              channel: OPENCHAMBER_SDK_CHANNEL,
              v: OPENCHAMBER_SDK_API_VERSION,
              type: "file-snapshot-result",
              id: message.id,
              payload
            });
        };
        const fail = (text) => answer({ error: (text.trim() || "Could not read the edited file.").slice(0, GUEST_RESOLVE_ERROR_MAX) });
        const handler = fileSnapshotHandler;
        if (!handler) {
          fail("This extension does not edit files.");
          return;
        }
        Promise.resolve().then(() => handler(message.payload.purpose)).then((snapshot) => {
          if (fileEditorPayloadSize(snapshot) > GUEST_FILE_EDITOR_CONTENT_MAX) {
            fail(`The file is over ${GUEST_FILE_EDITOR_CONTENT_MAX} ${"bytes" in snapshot ? "bytes" : "characters"}.`);
            return;
          }
          if (snapshot.version.length > GUEST_FILE_EDITOR_VERSION_MAX) {
            fail(`The snapshot version is over ${GUEST_FILE_EDITOR_VERSION_MAX} characters.`);
            return;
          }
          answer({ snapshot: "bytes" in snapshot ? { bytes: snapshot.bytes, version: snapshot.version } : { content: snapshot.content, version: snapshot.version } });
        }, (error) => fail(error instanceof Error ? error.message : String(error)));
        return;
      }
      if (message.type === "resolve") {
        const answer = (payload) => {
          post({
            channel: OPENCHAMBER_SDK_CHANNEL,
            v: OPENCHAMBER_SDK_API_VERSION,
            type: "resolve-result",
            id: message.id,
            payload
          });
        };
        const handler = resolveHandler;
        if (!handler) {
          answer({ error: "This extension does not resolve commands." });
          return;
        }
        Promise.resolve().then(() => handler(message.payload)).then((item) => answer({ item: item ? clampAttachRequest(item) : null }), (error) => {
          const text = (error instanceof Error ? error.message : String(error)).trim();
          answer({ error: (text || "Command failed.").slice(0, GUEST_RESOLVE_ERROR_MAX) });
        });
        return;
      }
      const waiter = pending.get(message.id);
      if (!waiter)
        return;
      clearTimeout(waiter.timer);
      pending.delete(message.id);
      if (message.ok) {
        waiter.resolve(message.payload);
        return;
      }
      waiter.reject(new HostRequestError(message.code, message.error));
    };
    target.addEventListener("message", onMessage);
    post({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: "hello"
    });
    const send = (message, timeoutMs = requestTimeoutMs) => {
      if (disposed || target.parent === target) {
        return Promise.reject(new HostRequestError("HOST_UNAVAILABLE", "No host frame. This page is not in an iframe."));
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(message.id);
          reject(new HostRequestError("HOST_TIMEOUT", "Host did not answer in time."));
        }, timeoutMs);
        pending.set(message.id, { resolve, reject, timer });
        post(message);
      });
    };
    const request = (message) => send(message).then(() => {
      return;
    });
    const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION };
    const notify = (message) => {
      if (!disposed && target.parent !== target)
        post(message);
    };
    const requestFileSave = () => notify({ ...envelope, type: "file-save" });
    const postMicrophoneClose = () => {
      if (!disposed && target.parent !== target)
        post({ ...envelope, type: "microphone-close", id: nextId(ids) });
    };
    const openMicrophone = async () => {
      if (microphone)
        throw new HostRequestError("HOST_REJECTED", "The microphone is already open in this frame.");
      if (lastReady?.features?.microphone !== true) {
        throw new HostRequestError("UNSUPPORTED", "This OpenChamber cannot share the microphone with extensions.");
      }
      const AudioContextCtor = globalThis.AudioContext;
      if (typeof AudioContextCtor !== "function")
        throw new HostRequestError("UNSUPPORTED", "This frame has no Web Audio.");
      const context = new AudioContextCtor;
      if (context.sampleRate < GUEST_MICROPHONE_SAMPLE_RATE_MIN || context.sampleRate > GUEST_MICROPHONE_SAMPLE_RATE_MAX) {
        context.close().catch(() => {
          return;
        });
        throw new HostRequestError("UNSUPPORTED", `Audio at ${context.sampleRate} Hz is not supported.`);
      }
      const resumed = context.state === "suspended" ? context.resume().catch(() => {
        return;
      }) : undefined;
      const queue = createSampleQueue(Math.round(context.sampleRate / 4));
      const processor = context.createScriptProcessor(1024, 1, 1);
      processor.onaudioprocess = (event) => queue.pull(event.outputBuffer.getChannelData(0));
      const destination = context.createMediaStreamDestination();
      processor.connect(destination);
      const endedListeners = new Set;
      const open = {
        queue,
        endedListeners,
        release: () => {
          processor.onaudioprocess = null;
          processor.disconnect();
          queue.clear();
          for (const track of destination.stream.getTracks())
            track.stop();
          context.close().catch(() => {
            return;
          });
        }
      };
      microphone = open;
      try {
        const result = await send({ ...envelope, type: "microphone-open", id: nextId(ids), payload: { sampleRate: context.sampleRate } }, GUEST_MICROPHONE_OPEN_TIMEOUT_MS);
        if (!result || !("opened" in result) || result.opened !== true) {
          throw new HostRequestError("HOST_REJECTED", "Host did not open the microphone.");
        }
        await resumed;
        if (microphone !== open)
          throw new HostRequestError("DISCONNECTED", "The microphone closed while it was opening.");
      } catch (error) {
        if (microphone === open)
          microphone = null;
        open.release();
        postMicrophoneClose();
        throw error;
      }
      return {
        stream: destination.stream,
        close: () => {
          if (microphone !== open)
            return;
          microphone = null;
          open.release();
          postMicrophoneClose();
        },
        onEnded: (listener) => {
          endedListeners.add(listener);
          return () => {
            endedListeners.delete(listener);
          };
        }
      };
    };
    const onSaveShortcut = (event) => {
      if (!isKeyEvent(event) || !isSaveShortcut(event))
        return;
      event.preventDefault();
      requestFileSave();
    };
    const onPopoverEscape = (event) => {
      if (!isKeyEvent(event) || event.key !== "Escape" || lastReady?.surface !== "popover" || !lastReady.popover)
        return;
      event.preventDefault();
      closePopover(lastReady.popover.id, "escape").catch(() => {
        return;
      });
    };
    const reportPopoverActivity = () => {
      const popover = lastReady?.surface === "popover" ? lastReady.popover : undefined;
      if (!popover)
        return;
      const active = popoverPointerActive || popoverFocusActive;
      if (popoverActivityReported === active)
        return;
      popoverActivityReported = active;
      setPopoverAnchorActive(popover.id, active).catch(() => {
        return;
      });
    };
    const onPopoverPointerOver = () => {
      if (lastReady?.surface !== "popover" || popoverPointerActive)
        return;
      popoverPointerActive = true;
      reportPopoverActivity();
    };
    const onPopoverPointerOut = (event) => {
      if (lastReady?.surface !== "popover" || event.relatedTarget !== null || !popoverPointerActive)
        return;
      popoverPointerActive = false;
      reportPopoverActivity();
    };
    const onPopoverFocus = () => {
      if (lastReady?.surface !== "popover" || popoverFocusActive)
        return;
      popoverFocusActive = true;
      reportPopoverActivity();
    };
    const onPopoverBlur = () => {
      if (lastReady?.surface !== "popover" || !popoverFocusActive)
        return;
      popoverFocusActive = false;
      reportPopoverActivity();
    };
    const requireIdentity = (value, maximum = 1024) => {
      if (!value.trim() || value.length > maximum)
        throw new HostRequestError("HOST_REJECTED", `Identity must contain 1 to ${maximum} characters.`);
    };
    const subscribeWorkspace = async (query, listener) => {
      if (query.kind !== "projects")
        requireIdentity(query.projectId);
      const subscriptionId = nextId(ids);
      workspaceListeners.set(subscriptionId, listener);
      try {
        await request({ ...envelope, type: "workspace-subscribe", id: nextId(ids), payload: { subscriptionId, query } });
      } catch (error) {
        workspaceListeners.delete(subscriptionId);
        if (!disposed)
          post({ ...envelope, type: "workspace-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        throw error;
      }
      return () => {
        if (!workspaceListeners.delete(subscriptionId) || disposed)
          return;
        post({ ...envelope, type: "workspace-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
      };
    };
    const subscribeShells = async (scope, listener) => {
      if (scope.kind === "session")
        requireIdentity(scope.sessionId);
      if (scope.kind === "project")
        requireIdentity(scope.projectId);
      const subscriptionId = nextId(ids);
      shellsListeners.set(subscriptionId, listener);
      try {
        await request({ ...envelope, type: "shells-subscribe", id: nextId(ids), payload: { subscriptionId, scope } });
      } catch (error) {
        shellsListeners.delete(subscriptionId);
        if (!disposed)
          post({ ...envelope, type: "shells-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        throw error;
      }
      return () => {
        if (!shellsListeners.delete(subscriptionId) || disposed)
          return;
        post({ ...envelope, type: "shells-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
      };
    };
    const storage = async (payload) => {
      if ("key" in payload && (payload.key.length === 0 || payload.key.length > GUEST_STORAGE_KEY_MAX)) {
        throw new HostRequestError("HOST_REJECTED", "Storage key must contain 1 to 128 characters.");
      }
      if (payload.op === "set" && !isJsonValue(payload.value)) {
        throw new HostRequestError("HOST_REJECTED", "Storage values must be JSON.");
      }
      if (payload.op === "set" && new TextEncoder().encode(JSON.stringify(payload.value)).length > GUEST_STORAGE_VALUE_BYTES) {
        throw new HostRequestError("HOST_REJECTED", "Storage value exceeds 64 KiB.");
      }
      if (payload.scope === "device" && lastReady?.features?.deviceStorage !== true) {
        throw new HostRequestError("UNSUPPORTED", "This host does not support device storage.");
      }
      const result = await send({ ...envelope, type: "storage", id: nextId(ids), payload });
      if (!result || !("storage" in result) || result.op !== payload.op)
        throw new HostRequestError("HOST_REJECTED", "Host did not return storage data.");
      return result;
    };
    const closePopover = (id, reason) => lastReady?.features?.popovers !== true && !(lastReady?.surface === "popover" && lastReady.popover?.id === id) ? Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support popovers.")) : request({ ...envelope, type: "popover-close", id: nextId(ids), payload: reason ? { id, reason } : { id } });
    const setPopoverAnchorActive = (id, active) => lastReady?.features?.popovers !== true && !(lastReady?.surface === "popover" && lastReady.popover?.id === id) ? Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support popovers.")) : request({ ...envelope, type: "popover-anchor", id: nextId(ids), payload: { id, active } });
    target.addEventListener("keydown", onPopoverEscape, true);
    target.addEventListener("pointerover", onPopoverPointerOver);
    target.addEventListener("pointermove", onPopoverPointerOver);
    target.addEventListener("pointerout", onPopoverPointerOut);
    target.addEventListener("focus", onPopoverFocus);
    target.addEventListener("blur", onPopoverBlur);
    return {
      onAction: (handler) => {
        actionHandler = handler;
        return () => {
          if (actionHandler === handler)
            actionHandler = null;
        };
      },
      ...guestWorkspaceCalls(send, () => nextId(ids), requireIdentity, (message) => Promise.reject(new HostRequestError("HOST_REJECTED", message))),
      onProjects: (listener) => subscribeWorkspace({ kind: "projects" }, (snapshot) => {
        if (snapshot.kind === "projects")
          listener(snapshot);
      }),
      onWorktrees: (projectId, listener) => subscribeWorkspace({ kind: "worktrees", projectId }, (snapshot) => {
        if (snapshot.kind === "worktrees")
          listener(snapshot);
      }),
      onSessions: (projectId, listener) => subscribeWorkspace({ kind: "sessions", projectId }, (snapshot) => {
        if (snapshot.kind === "sessions")
          listener(snapshot);
      }),
      onRunningShells: (scope, listener) => subscribeShells(scope, listener),
      readShellOutput: async (shellId, options) => {
        requireIdentity(shellId, GUEST_SHELL_ID_MAX);
        const cursor = options?.cursor;
        if (cursor !== undefined && (!Number.isInteger(cursor) || cursor < 0)) {
          throw new HostRequestError("HOST_REJECTED", "Shell output cursor must be a non-negative integer.");
        }
        const tailBytes = options?.tailBytes;
        if (tailBytes !== undefined && (!Number.isInteger(tailBytes) || tailBytes < 1 || tailBytes > GUEST_SHELL_OUTPUT_TAIL_MAX)) {
          throw new HostRequestError("HOST_REJECTED", `Shell output tailBytes must be an integer between 1 and ${GUEST_SHELL_OUTPUT_TAIL_MAX}.`);
        }
        const result = await send({ ...envelope, type: "shell-output", id: nextId(ids), payload: { shellId, cursor, tailBytes } });
        const output = result;
        if (!output || typeof output.output !== "string" || !Number.isFinite(output.cursor)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return shell output.");
        }
        return output;
      },
      stopShell: async (shellId) => {
        requireIdentity(shellId, GUEST_SHELL_ID_MAX);
        const result = await send({ ...envelope, type: "shell-stop", id: nextId(ids), payload: { shellId } });
        if (result?.stopped !== true)
          throw new HostRequestError("HOST_REJECTED", "Host did not stop the shell.");
        return { stopped: true };
      },
      openSession: async (sessionId, options) => {
        requireIdentity(sessionId);
        await request({ ...envelope, type: "open-session", id: nextId(ids), payload: { sessionId, messageId: options?.messageId } });
      },
      storage: {
        get: async (key, options) => {
          const scope = deviceStorageScope(options);
          const payload = { op: "get", key };
          if (scope)
            payload.scope = scope;
          const result = await storage(payload);
          return result.op === "get" && result.found ? result.value : undefined;
        },
        set: async (key, value, options) => {
          const scope = deviceStorageScope(options);
          const payload = { op: "set", key, value };
          if (scope)
            payload.scope = scope;
          await storage(payload);
        },
        delete: async (key, options) => {
          const scope = deviceStorageScope(options);
          const payload = { op: "delete", key };
          if (scope)
            payload.scope = scope;
          await storage(payload);
        },
        keys: async (options) => {
          const scope = deviceStorageScope(options);
          const payload = { op: "keys" };
          if (scope)
            payload.scope = scope;
          const result = await storage(payload);
          if (result.op !== "keys")
            throw new HostRequestError("HOST_REJECTED", "Expected storage keys.");
          return result.keys;
        }
      },
      onReady: (listener) => {
        readyListeners.add(listener);
        if (lastReady)
          listener(lastReady);
        return () => {
          readyListeners.delete(listener);
        };
      },
      onDirectory: (listener) => {
        directoryListeners.add(listener);
        if (lastReady)
          listener(lastReady.directory);
        return () => {
          directoryListeners.delete(listener);
        };
      },
      onSession: (listener) => {
        sessionListeners.add(listener);
        if (lastReady)
          listener(lastReady.session);
        return () => {
          sessionListeners.delete(listener);
        };
      },
      onSessionLifecycle: (listener) => {
        lifecycleListeners.add(listener);
        if (lastLifecycle)
          listener(lastLifecycle);
        return () => {
          lifecycleListeners.delete(listener);
        };
      },
      onConnection: (listener) => {
        connectionListeners.add(listener);
        if (lastReady)
          listener(lastReady.connection);
        return () => {
          connectionListeners.delete(listener);
        };
      },
      onSettings: (listener) => {
        settingsListeners.add(listener);
        if (lastReady)
          listener(lastReady.settings);
        return () => {
          settingsListeners.delete(listener);
        };
      },
      onItem: (listener) => {
        itemListeners.add(listener);
        if (lastReady)
          listener(lastReady.item);
        return () => {
          itemListeners.delete(listener);
        };
      },
      onBlock: (listener) => {
        blockListeners.add(listener);
        if (lastReady?.block)
          listener(lastReady.block);
        return () => {
          blockListeners.delete(listener);
        };
      },
      onServiceEvent: (listener) => {
        serviceEventListeners.add(listener);
        return () => {
          serviceEventListeners.delete(listener);
        };
      },
      onStatusControl: (listener) => {
        statusControlListeners.add(listener);
        return () => {
          statusControlListeners.delete(listener);
        };
      },
      onPopoverClosed: (listener) => {
        popoverClosedListeners.add(listener);
        return () => {
          popoverClosedListeners.delete(listener);
        };
      },
      setStatusControls: (controls) => {
        if (lastReady?.features?.statusControls !== true) {
          return Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support status controls."));
        }
        if (!isGuestStatusControls(controls)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", "Status controls must have unique bounded ids and valid selected options."));
        }
        return request({ ...envelope, type: "status-controls", id: nextId(ids), payload: { controls } });
      },
      openPopover: (payload) => {
        if (lastReady?.features?.popovers !== true) {
          return Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support popovers."));
        }
        if (!isGuestPopoverRequest(payload)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", "Popover requests need bounded geometry and JSON data."));
        }
        return request({ ...envelope, type: "popover-open", id: nextId(ids), payload });
      },
      closePopover,
      setPopoverAnchorActive,
      onResolve: (handler) => {
        resolveHandler = handler;
        return () => {
          if (resolveHandler === handler)
            resolveHandler = null;
        };
      },
      toast: (payload) => {
        const message = payload.message.trim();
        if (!message || message.length > GUEST_TOAST_MAX) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `Toast message must contain 1 to ${GUEST_TOAST_MAX} characters.`));
        }
        if (payload.copy && payload.copy !== true && (!payload.copy.text.length || payload.copy.text.length > GUEST_CLIPBOARD_TEXT_MAX)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `Toast copy text must contain 1 to ${GUEST_CLIPBOARD_TEXT_MAX} characters.`));
        }
        return request({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "toast",
          id: nextId(ids),
          payload: { ...payload, message }
        });
      },
      openUrl: (url) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "open-url",
        id: nextId(ids),
        payload: { url }
      }),
      ...guestNavigationCalls(request, () => nextId(ids), (message) => Promise.reject(new HostRequestError("HOST_REJECTED", message))),
      answerBlock: (text) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "block-answer",
        id: nextId(ids),
        payload: { text: text.trim().slice(0, GUEST_BLOCK_ANSWER_MAX) }
      }),
      writeClipboard: (text) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "clipboard-write",
        id: nextId(ids),
        payload: { text }
      }),
      compose: (payload) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "compose",
        id: nextId(ids),
        payload
      }),
      attach: (payload) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "attach",
        id: nextId(ids),
        payload: clampAttachRequest(payload)
      }),
      startSession: async (payload) => {
        if (payload.projectId !== undefined)
          requireIdentity(payload.projectId);
        const worktree = payload.worktree;
        if (worktree && worktree !== true) {
          if (worktree.kind === "existing")
            requireIdentity(worktree.directory);
          else {
            if (worktree.name !== undefined)
              requireIdentity(worktree.name, 200);
            if (worktree.baseBranch !== undefined)
              requireIdentity(worktree.baseBranch, 200);
          }
        }
        const result = await send({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "start-session",
          id: nextId(ids),
          payload: clampStartSessionRequest(payload)
        }, options.requestTimeoutMs ?? 180000);
        if (!isStartSessionResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return a session.");
        }
        return result;
      },
      prompt: (payload) => send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "prompt",
        id: nextId(ids),
        payload: clampPromptRequest(payload)
      }).then((result) => {
        if (!isPromptResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return a prompt result.");
        }
        return result;
      }),
      ...guestSessionLinkCalls(request, () => nextId(ids), (code, message) => Promise.reject(new HostRequestError(code, message)), () => lastReady?.features?.sessionLinks === true),
      close: () => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "close",
        id: nextId(ids)
      }),
      oauthStart: () => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "oauth-start",
        id: nextId(ids)
      }),
      oauthDisconnect: () => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "oauth-disconnect",
        id: nextId(ids)
      }),
      request: (payload) => (isGuestRequestPath(payload.path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "request",
        id: nextId(ids),
        payload
      }) : rejectBadPath()).then((result) => {
        if (!isGuestRequestResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host request result was empty.");
        }
        return result;
      }),
      serviceRequest: (payload) => (isGuestRequestPath(payload.path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "service-request",
        id: nextId(ids),
        payload
      }) : rejectBadPath()).then((result) => {
        if (!isGuestRequestResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host service request result was empty.");
        }
        return result;
      }),
      serviceStatus: () => send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "service-status",
        id: nextId(ids)
      }).then((result) => {
        if (!isServiceStatusResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return service status.");
        }
        return result;
      }),
      readFile: (path) => (isGuestFilePath(path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "file-read",
        id: nextId(ids),
        payload: { path }
      }) : rejectBadFilePath()).then((result) => {
        if (!isFileReadResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return file content.");
        }
        return result;
      }),
      writeFile: (path, content) => {
        if (!isGuestFilePath(path)) {
          return rejectBadFilePath();
        }
        if (content.length > GUEST_FILE_CONTENT_MAX) {
          return Promise.reject(new HostRequestError("FILE_TOO_LARGE", `Content is over ${GUEST_FILE_CONTENT_MAX} characters.`));
        }
        return send({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "file-write",
          id: nextId(ids),
          payload: { path, content }
        }).then((result) => {
          if (!isFileWriteResult(result)) {
            throw new HostRequestError("HOST_REJECTED", "Host did not confirm the write.");
          }
          return result;
        });
      },
      listDir: (path) => (isGuestFilePath(path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "file-list",
        id: nextId(ids),
        payload: { path }
      }) : rejectBadFilePath()).then((result) => {
        if (!isFileListResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return directory entries.");
        }
        return result;
      }),
      stat: (path) => (isGuestFilePath(path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "file-stat",
        id: nextId(ids),
        payload: { path }
      }) : rejectBadFilePath()).then((result) => {
        if (!isFileStatResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return file status.");
        }
        return result;
      }),
      generate: (input) => {
        const prompt = input.prompt.trim();
        const system = input.system?.trim();
        if (prompt.length === 0 || prompt.length > GUEST_GENERATE_PROMPT_MAX) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `Prompt must be 1 to ${GUEST_GENERATE_PROMPT_MAX} characters.`));
        }
        if (system !== undefined && (system.length === 0 || system.length > GUEST_GENERATE_SYSTEM_MAX)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `System prompt must be 1 to ${GUEST_GENERATE_SYSTEM_MAX} characters.`));
        }
        const maxOutputTokens = input.maxOutputTokens === undefined ? undefined : Math.min(GUEST_GENERATE_OUTPUT_TOKENS_MAX, Math.max(1, Math.floor(input.maxOutputTokens)));
        if (maxOutputTokens !== undefined && !Number.isFinite(maxOutputTokens)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", "maxOutputTokens must be a number."));
        }
        const payload = { prompt };
        if (system !== undefined)
          payload.system = system;
        if (maxOutputTokens !== undefined)
          payload.maxOutputTokens = maxOutputTokens;
        return send({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "generate",
          id: nextId(ids),
          payload
        }, options.requestTimeoutMs ?? GUEST_GENERATE_TIMEOUT_MS).then((result) => {
          if (!isGenerateResult(result)) {
            throw new HostRequestError("HOST_REJECTED", "Host did not return generated text.");
          }
          return result;
        });
      },
      onLateGenerateResult: (listener) => {
        lateGenerateListeners.add(listener);
        for (const result of unclaimedLateGenerate.splice(0))
          emit([listener], result);
        listenForLateGenerate();
        return () => {
          lateGenerateListeners.delete(listener);
        };
      },
      openMicrophone,
      setBadge: (count) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "badge",
        id: nextId(ids),
        payload: { count: clampBadgeCount(count) }
      }),
      setHeight: (height) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "resize",
        id: nextId(ids),
        payload: { height: clampFrameHeight(height) }
      }),
      onFileOpen: (listener) => {
        fileOpenListeners.add(listener);
        if (!saveShortcutInstalled) {
          saveShortcutInstalled = true;
          target.addEventListener("keydown", onSaveShortcut, true);
        }
        if (lastFile)
          listener(lastFile);
        return () => {
          fileOpenListeners.delete(listener);
        };
      },
      onFileSnapshot: (handler) => {
        fileSnapshotHandler = handler;
        return () => {
          if (fileSnapshotHandler === handler)
            fileSnapshotHandler = null;
        };
      },
      onFileSaved: (listener) => {
        fileSavedListeners.add(listener);
        return () => {
          fileSavedListeners.delete(listener);
        };
      },
      reportFileChange: (change) => notify({ ...envelope, type: "file-change", payload: { dirty: change.dirty, edited: change.edited } }),
      requestFileSave,
      reportFileUnsupported: () => notify({ ...envelope, type: "file-unsupported" }),
      dispose: () => {
        for (const subscriptionId of workspaceListeners.keys()) {
          post({ ...envelope, type: "workspace-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        }
        workspaceListeners.clear();
        for (const subscriptionId of shellsListeners.keys()) {
          post({ ...envelope, type: "shells-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        }
        shellsListeners.clear();
        if (microphone) {
          postMicrophoneClose();
          microphone.release();
          microphone = null;
        }
        disposed = true;
        resolveHandler = null;
        actionHandler = null;
        fileSnapshotHandler = null;
        fileOpenListeners.clear();
        fileSavedListeners.clear();
        if (saveShortcutInstalled)
          target.removeEventListener("keydown", onSaveShortcut, true);
        target.removeEventListener("message", onMessage);
        target.removeEventListener("keydown", onPopoverEscape, true);
        target.removeEventListener("pointerover", onPopoverPointerOver);
        target.removeEventListener("pointermove", onPopoverPointerOver);
        target.removeEventListener("pointerout", onPopoverPointerOut);
        target.removeEventListener("focus", onPopoverFocus);
        target.removeEventListener("blur", onPopoverBlur);
        for (const waiter of pending.values()) {
          clearTimeout(waiter.timer);
          waiter.reject(new HostRequestError("HOST_UNAVAILABLE", "Host client was disposed."));
        }
        pending.clear();
        readyListeners.clear();
        directoryListeners.clear();
        sessionListeners.clear();
        lifecycleListeners.clear();
        connectionListeners.clear();
        settingsListeners.clear();
        itemListeners.clear();
        blockListeners.clear();
        serviceEventListeners.clear();
        statusControlListeners.clear();
        popoverClosedListeners.clear();
        lateGenerateListeners.clear();
        unclaimedLateGenerate.length = 0;
      }
    };
  };
  // node_modules/@openchamber/sdk/dist/service-providers.js
  var BROWSER_CONTROL_ACTIONS = [
    "browser.open",
    "browser.snapshot",
    "browser.click",
    "browser.type",
    "browser.select",
    "browser.scroll",
    "browser.back",
    "browser.forward",
    "browser.inspect",
    "browser.capture",
    "browser.resize",
    "browser.close"
  ];
  var BROWSER_PROVIDER_IDLE_MS = 10 * 60000;
  var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
  var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 60000;
  var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 60000;
  var TRACKER_PROVIDER_IDLE_MS = 10 * 60000;
  var QUOTA_PROVIDER_IDLE_MS = 10 * 60000;
  // node_modules/@openchamber/sdk/dist/service-surface.js
  var SURFACE_CONTROLLERS = ["none", "agent", "user"];
  var CONTROLLERS = new Set(SURFACE_CONTROLLERS);
  // node_modules/@openchamber/sdk/dist/ui/theme.js
  var TOKEN_VARS = [
    ["--oc-bg", "background"],
    ["--oc-elevated", "elevated"],
    ["--oc-fg", "foreground"],
    ["--oc-muted", "muted"],
    ["--oc-subtle", "subtle"],
    ["--oc-border", "border"],
    ["--oc-hover", "hover"],
    ["--oc-selection", "selection"],
    ["--oc-focus", "focus"],
    ["--oc-primary", "primary"],
    ["--oc-muted-surface", "mutedSurface"],
    ["--oc-elevated-fg", "elevatedForeground"],
    ["--oc-active", "active"],
    ["--oc-selection-fg", "selectionForeground"],
    ["--oc-primary-fg", "primaryForeground"],
    ["--oc-primary-text", "primaryText"],
    ["--oc-success-text", "successText"],
    ["--oc-warning-text", "warningText"],
    ["--oc-error-text", "errorText"],
    ["--oc-info-text", "infoText"],
    ["--oc-success", "success"],
    ["--oc-warning", "warning"],
    ["--oc-error", "error"],
    ["--oc-info", "info"],
    ["--oc-font", "font"],
    ["--oc-mono", "mono"],
    ["--oc-radius", "radius"],
    ["--surface-background", "background"],
    ["--surface-elevated", "elevated"],
    ["--surface-foreground", "foreground"],
    ["--surface-muted-foreground", "muted"],
    ["--surface-subtle", "subtle"],
    ["--interactive-border", "border"],
    ["--interactive-hover", "hover"],
    ["--interactive-selection", "selection"],
    ["--interactive-focus-ring", "focus"],
    ["--primary", "primary"],
    ["--surface-muted", "mutedSurface"],
    ["--surface-elevated-foreground", "elevatedForeground"],
    ["--interactive-active", "active"],
    ["--interactive-selection-foreground", "selectionForeground"],
    ["--primary-foreground", "primaryForeground"],
    ["--primary-text", "primaryText"],
    ["--success-text", "successText"],
    ["--warning-text", "warningText"],
    ["--error-text", "errorText"],
    ["--info-text", "infoText"],
    ["--status-success", "success"],
    ["--status-warning", "warning"],
    ["--status-error", "error"],
    ["--status-info", "info"],
    ["--font-sans", "font"],
    ["--font-mono", "mono"],
    ["--radius", "radius"]
  ];
  var SYNTAX_TOKEN_VARS = [
    ["--oc-syntax-keyword", "--syntax-keyword", "syntaxKeyword"],
    ["--oc-syntax-string", "--syntax-string", "syntaxString"],
    ["--oc-syntax-number", "--syntax-number", "syntaxNumber"],
    ["--oc-syntax-function", "--syntax-function", "syntaxFunction"],
    ["--oc-syntax-type", "--syntax-type", "syntaxType"],
    ["--oc-syntax-comment", "--syntax-comment", "syntaxComment"],
    ["--oc-syntax-variable", "--syntax-variable", "syntaxVariable"],
    ["--oc-syntax-operator", "--syntax-operator", "syntaxOperator"]
  ];
  var applyHostTheme = (theme, root) => {
    root.style.colorScheme = theme.mode;
    for (const [name, key] of TOKEN_VARS) {
      root.style.setProperty(name, theme.tokens[key]);
    }
    for (const [alias, hostName, key] of SYNTAX_TOKEN_VARS) {
      const value = theme.tokens[key] ?? "";
      root.style.setProperty(alias, value);
      root.style.setProperty(hostName, value);
    }
    root.style.setProperty("font-family", theme.tokens.font);
    root.style.setProperty("font-size", theme.tokens.fontSize ?? "0.875rem");
    root.style.setProperty("line-height", "1.45");
    root.style.setProperty("color", theme.tokens.foreground);
  };
  var applyHostReady = (ctx, root) => {
    applyHostTheme(ctx.theme, root);
    if (root.dataset) {
      root.dataset.ocSurface = ctx.surface;
      root.dataset.ocTheme = ctx.theme.mode;
    }
  };
  // node_modules/@openchamber/sdk/dist/ui/style.js
  var OC_ALIAS = {
    "surface-background": "bg",
    "surface-elevated": "elevated",
    "surface-elevated-foreground": "elevated-fg",
    "surface-foreground": "fg",
    "surface-muted-foreground": "muted",
    "surface-muted": "muted-surface",
    "surface-subtle": "subtle",
    "interactive-border": "border",
    "interactive-hover": "hover",
    "interactive-active": "active",
    "interactive-selection": "selection",
    "interactive-selection-foreground": "selection-fg",
    "interactive-focus-ring": "focus",
    primary: "primary",
    "primary-foreground": "primary-fg",
    "primary-text": "primary-text",
    "success-text": "success-text",
    "warning-text": "warning-text",
    "error-text": "error-text",
    "info-text": "info-text",
    "status-success": "success",
    "status-warning": "warning",
    "status-error": "error",
    "status-info": "info",
    "font-sans": "font",
    "font-mono": "mono",
    radius: "radius"
  };
  var v = (name, fallback) => `var(--${name}, var(--oc-${OC_ALIAS[name]}, ${fallback}))`;
  var bg = v("surface-background", "transparent");
  var elevated = v("surface-elevated", "transparent");
  var elevatedFg = v("surface-elevated-foreground", "inherit");
  var fg = v("surface-foreground", "inherit");
  var muted = v("surface-muted-foreground", "gray");
  var secondary = v("surface-muted", "transparent");
  var border = v("interactive-border", "currentColor");
  var hover = v("interactive-hover", "transparent");
  var active = v("interactive-active", "transparent");
  var selection = v("interactive-selection", "transparent");
  var selectionFg = v("interactive-selection-foreground", "inherit");
  var primary = v("primary", "currentColor");
  var primaryText = v("primary-text", "inherit");
  var errorText = v("error-text", "inherit");
  var font = v("font-sans", "inherit");
  var mono = v("font-mono", "monospace");
  var radius = v("radius", "9px");
  var controlRadius = `calc(${radius} - 2px)`;
  var smallRadius = `calc(${radius} - 4px)`;
  var mix = (color, pct, base = "transparent") => `color-mix(in srgb, ${color} ${pct}%, ${base})`;
  var focusFill = `background-image: linear-gradient(${hover}, ${hover});`;
  var field = (edge, width = "0.5px") => `box-shadow: inset 0 0 0 ${width} ${edge}, var(--oc-sdk-field-lift);`;
  var raised = "border-color: var(--oc-sdk-edge); box-shadow: var(--oc-sdk-raised-lift);";
  var litButton = "box-shadow: var(--oc-sdk-lit);";
  var darkLift = `inset 0 0.5px 0 0 ${mix(fg, 8)}, 0 1px 2px 0 rgb(0 0 0 / 0.4)`;
  var THEME_VARS = `
:root {
  --oc-sdk-edge: ${mix(fg, 16)};
  --oc-sdk-field-bg: ${elevated};
  --oc-sdk-raised-bg: ${bg};
  --oc-sdk-field-lift: inset 0 1px 2px 0 rgb(0 0 0 / 0.04);
  --oc-sdk-raised-lift: 0 1px 1.5px 0 rgb(0 0 0 / 0.08);
  --oc-sdk-lit: inset 0 1px 0 0 rgb(255 255 255 / 0.2), 0 1px 1.5px 0 rgb(0 0 0 / 0.1);
  --oc-sdk-float-edge: rgb(0 0 0 / 0.14);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.7), 0 1px 2px -0.5px rgb(0 0 0 / 0.06), 0 4px 8px -2px rgb(0 0 0 / 0.08), 0 12px 20px -4px rgb(0 0 0 / 0.06);
}
:root[data-oc-theme="dark"] {
  --oc-sdk-edge: ${mix(fg, 14)};
  --oc-sdk-field-bg: ${mix(bg, 50, elevated)};
  --oc-sdk-raised-bg: ${elevated};
  --oc-sdk-field-lift: ${darkLift};
  --oc-sdk-raised-lift: ${darkLift};
  --oc-sdk-lit: ${darkLift};
  --oc-sdk-float-edge: rgb(0 0 0 / 0.55);
  --oc-sdk-float: inset 0 1px 0 0 rgb(255 255 255 / 0.04), inset 0 0 0 0.5px rgb(255 255 255 / 0.08), 0 8px 16px 0 rgb(0 0 0 / 0.25), 0 4px 8px 0 rgb(0 0 0 / 0.25);
}`;
  var tone = (name) => {
    const color = v(`status-${name}`, "currentColor");
    return `
.oc-sdk[data-tone="${name}"], .oc-sdk [data-tone="${name}"] { --oc-sdk-tone: ${color}; --oc-sdk-tone-text: ${v(`${name}-text`, "inherit")}; }`;
  };
  var len = (px) => `calc(${px}rem / 14)`;
  var UI_SIZE_CSS = `
.oc-sdk { box-sizing: border-box; font-size: 0.875rem; line-height: 1.45; }
.oc-sdk *, .oc-sdk *::before, .oc-sdk *::after { box-sizing: border-box; }
/* :where() keeps the reset at zero specificity so every primitive class below overrides it. */
:where(.oc-sdk) :where(button, input, textarea), :where(button.oc-sdk, input.oc-sdk, textarea.oc-sdk) { font: inherit; color: inherit; margin: 0; }
:where(.oc-sdk) :where(button), :where(button.oc-sdk) { cursor: pointer; background: none; border: 0; padding: 0; }
.oc-sdk button:disabled, button.oc-sdk:disabled, .oc-sdk[aria-disabled="true"], .oc-sdk [aria-disabled="true"] { opacity: .5; pointer-events: none; }

.oc-sdk-btn { display: inline-flex; align-items: center; justify-content: center; gap: ${len(8)}; height: ${len(32)}; padding: 0 ${len(12)}; border: 1px solid transparent; font-size: 0.875rem; font-weight: 500; line-height: 1; white-space: nowrap; }
.oc-sdk-btn[data-size="sm"] { gap: ${len(6)}; height: ${len(28)}; padding: 0 ${len(10)}; font-size: 0.8125rem; }
.oc-sdk-btn[data-size="xs"] { gap: ${len(4)}; height: ${len(24)}; padding: 0 ${len(8)}; font-size: 0.75rem; }
.oc-sdk-btn[data-loading="true"] { opacity: .5; pointer-events: none; }
.oc-sdk-btn > .oc-sdk-spinner-ring { width: ${len(14)}; height: ${len(14)}; }

.oc-sdk-field { display: flex; flex-direction: column; gap: ${len(4)}; min-width: 0; }
.oc-sdk-field-label { font-size: 0.8125rem; font-weight: 500; }
.oc-sdk-field-note { font-size: 0.75rem; }
.oc-sdk-input { display: block; width: 100%; min-width: 0; height: ${len(32)}; padding: 0 ${len(10)}; border: 0; font-size: 0.875rem; line-height: 1.45; appearance: none; }
textarea.oc-sdk-input { height: auto; padding: ${len(8)} ${len(10)}; resize: vertical; }

.oc-sdk-search { position: relative; min-width: 0; }
.oc-sdk-search .oc-sdk-input { padding-left: ${len(34)}; padding-right: ${len(34)}; }
.oc-sdk-search-icon { position: absolute; left: ${len(11)}; top: 50%; transform: translateY(-50%); pointer-events: none; }
.oc-sdk-search-clear { position: absolute; right: ${len(6)}; top: 50%; transform: translateY(-50%); display: none; align-items: center; justify-content: center; width: ${len(24)}; height: ${len(24)}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-clear { display: inline-flex; }

.oc-sdk-select { position: relative; display: flex; flex-direction: column; gap: ${len(4)}; min-width: 0; }
.oc-sdk-trigger { display: inline-flex; align-items: center; gap: ${len(6)}; align-self: flex-start; width: auto; max-width: 100%; min-width: 0; height: ${len(28)}; padding: 0 ${len(10)}; border: 1px solid transparent; font-size: 0.8125rem; text-align: left; }
.oc-sdk-trigger-value { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-sdk-trigger-chevron { flex: 0 0 auto; }
.oc-sdk-popup { position: fixed; z-index: 50; display: flex; flex-direction: column; gap: ${len(2)}; min-width: ${len(160)}; max-width: calc(100vw - ${len(16)}); max-height: min(${len(320)}, calc(100vh - ${len(16)})); overflow: auto; padding: ${len(4)}; border: 1px solid transparent; }
.oc-sdk-popup-search { flex: 0 0 auto; padding: ${len(2)} ${len(2)} ${len(4)}; }
.oc-sdk-popup-search .oc-sdk-input { height: ${len(28)}; font-size: 0.8125rem; }
.oc-sdk-option { display: flex; align-items: center; gap: ${len(8)}; width: 100%; padding: ${len(6)} ${len(8)}; font-size: 0.8125rem; text-align: left; }
.oc-sdk-option-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-sdk-option-hint { flex: 0 0 auto; font-size: 0.75rem; }
.oc-sdk-option-check { flex: 0 0 auto; display: inline-flex; width: ${len(14)}; visibility: hidden; }
.oc-sdk-option[aria-selected="true"] > .oc-sdk-option-check { visibility: visible; }
.oc-sdk-popup-empty { padding: ${len(8)}; font-size: 0.8125rem; }

.oc-sdk-check { display: inline-flex; align-items: flex-start; gap: ${len(8)}; width: 100%; text-align: left; }
.oc-sdk-check-box { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: ${len(14)}; height: ${len(14)}; margin-top: ${len(3)}; border: 1px solid transparent; }
.oc-sdk-check-box > svg { display: none; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-box > svg { display: block; }
.oc-sdk-check-thumb { flex: 0 0 auto; position: relative; width: ${len(36)}; height: ${len(20)}; --oc-sdk-thumb-travel: ${len(16)}; }
.oc-sdk-check-thumb::after { content: ""; position: absolute; top: ${len(2)}; left: ${len(2)}; width: ${len(16)}; height: ${len(16)}; }
.oc-sdk-check-text { display: flex; flex-direction: column; min-width: 0; }
.oc-sdk-check-label { font-size: 0.875rem; }
.oc-sdk-check-desc { font-size: 0.75rem; }

.oc-sdk-tabs { display: inline-flex; gap: ${len(2)}; padding: ${len(2)}; max-width: 100%; overflow: auto; }
.oc-sdk-tab { display: inline-flex; align-items: center; gap: ${len(6)}; height: ${len(28)}; padding: 0 ${len(10)}; border: 1px solid transparent; font-size: 0.8125rem; font-weight: 500; white-space: nowrap; }
.oc-sdk-tab-count { font-size: 0.75rem; font-variant-numeric: tabular-nums; }

.oc-sdk-badge { display: inline-flex; align-items: center; padding: ${len(1)} ${len(6)}; font-size: ${len(11)}; font-weight: 500; line-height: ${len(16)}; white-space: nowrap; }

.oc-sdk-list { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.oc-sdk-row { display: flex; align-items: center; gap: ${len(8)}; width: 100%; padding: ${len(6)} ${len(8)}; text-align: left; }
.oc-sdk-row-lead { flex: 0 0 auto; width: ${len(64)}; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.75rem; }
.oc-sdk-row-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.oc-sdk-row-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oc-sdk-row-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.75rem; }
.oc-sdk-row-meta { flex: 0 0 auto; font-size: 0.75rem; font-variant-numeric: tabular-nums; }
.oc-sdk-list-empty { padding: ${len(16)} ${len(8)}; text-align: center; font-size: 0.8125rem; }

.oc-sdk-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: ${len(4)}; padding: ${len(40)} ${len(16)}; text-align: center; }
.oc-sdk-empty-title { margin: 0; font-size: 0.8125rem; font-weight: 600; }
.oc-sdk-empty-body { margin: 0; max-width: 32rem; font-size: 0.8125rem; }
.oc-sdk-empty-action { margin-top: ${len(12)}; }

@keyframes oc-sdk-spin { to { transform: rotate(360deg); } }
.oc-sdk-spinner { display: inline-flex; align-items: center; gap: ${len(8)}; font-size: 0.8125rem; }
.oc-sdk-spinner-ring { width: ${len(16)}; height: ${len(16)}; border: 2px solid transparent; animation: oc-sdk-spin .8s linear infinite; }
.oc-sdk-spinner[data-size="sm"] .oc-sdk-spinner-ring { width: ${len(12)}; height: ${len(12)}; }

.oc-sdk-banner { display: flex; align-items: flex-start; gap: ${len(12)}; padding: ${len(8)} ${len(12)}; border: 1px solid transparent; }
.oc-sdk-banner-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: ${len(2)}; }
.oc-sdk-banner-title { font-size: 0.8125rem; font-weight: 500; }
.oc-sdk-banner-body { font-size: 0.8125rem; }
.oc-sdk-banner-action { flex: 0 0 auto; }

.oc-sdk-separator { display: flex; align-items: center; gap: ${len(8)}; width: 100%; margin: ${len(8)} 0; font-size: 0.75rem; }
.oc-sdk-separator::before, .oc-sdk-separator::after { content: ""; flex: 1 1 auto; height: 1px; }
.oc-sdk-separator[data-labeled="false"]::after { display: none; }
.oc-sdk-popup > .oc-sdk-separator { margin: ${len(4)} 0; }

.oc-sdk-progress { display: flex; flex-direction: column; gap: ${len(4)}; min-width: 0; }
.oc-sdk-progress-label { display: flex; justify-content: space-between; font-size: 0.75rem; font-variant-numeric: tabular-nums; }
.oc-sdk-progress-track { height: ${len(6)}; overflow: hidden; }
.oc-sdk-progress-fill { height: 100%; transform-origin: left; transition: transform 200ms ease-out; }
.oc-sdk-progress-value { display: inline-flex; align-items: center; gap: ${len(2)}; }
.oc-sdk-progress[data-done="true"] .oc-sdk-progress-value { font-weight: 600; }

.oc-sdk-menu { position: relative; display: inline-flex; }

.oc-sdk-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.oc-sdk-text img { display: block; max-width: 100%; margin: ${len(8)} 0; }

/* Under a finger the controls reach the app's touch sizes: rows and options 44px like its sheets, every other
   control at least 36px. Inputs keep 16px text, below which iOS zooms the page on focus. */
@media (pointer: coarse) {
  .oc-sdk-btn, .oc-sdk-input { height: ${len(40)}; }
  .oc-sdk-btn[data-size="sm"], .oc-sdk-btn[data-size="xs"], .oc-sdk-trigger, .oc-sdk-tab, .oc-sdk-popup-search .oc-sdk-input { height: ${len(36)}; }
  .oc-sdk-input, .oc-sdk-popup-search .oc-sdk-input { font-size: max(16px, 0.875rem); }
  .oc-sdk-search-clear { width: ${len(36)}; height: ${len(36)}; right: 0; }
  .oc-sdk-row, .oc-sdk-option { min-height: ${len(44)}; }
  .oc-sdk-check { min-height: ${len(36)}; padding: ${len(8)} 0; }
}
`;
  var GUEST_UI_LOOK_CSS = `${THEME_VARS}
.oc-sdk { color: ${fg}; font-family: ${font}; }
.oc-sdk :focus-visible, .oc-sdk:focus-visible { outline: none; }
.oc-sdk :where(button, a[href], [role="button"], [role="tab"], [role="option"]):focus-visible, button.oc-sdk:focus-visible { ${focusFill} }
.oc-sdk-mono { font-family: ${mono}; }
.oc-sdk-muted { color: ${muted}; }
${tone("success")}${tone("warning")}${tone("error")}${tone("info")}
.oc-sdk[data-tone="primary"], .oc-sdk [data-tone="primary"] { --oc-sdk-tone: ${primary}; --oc-sdk-tone-text: ${primaryText}; }

.oc-sdk-btn { border-radius: ${controlRadius}; transition: background 150ms ease-out, color 150ms ease-out; }
.oc-sdk-btn[data-size="xs"] { border-radius: ${smallRadius}; }
.oc-sdk-btn[data-variant="default"] { color: ${primaryText}; background: ${mix(primary, 10, bg)}; border-color: ${mix(primary, 12)}; ${litButton} }
.oc-sdk-btn[data-variant="default"]:hover { background: ${mix(primary, 16, bg)}; }
.oc-sdk-btn[data-variant="default"]:active { background: ${mix(primary, 22, bg)}; box-shadow: none; }
.oc-sdk-btn[data-variant="secondary"] { background: ${secondary}; color: var(--oc-fg); }
.oc-sdk-btn[data-variant="secondary"]:hover { background-image: linear-gradient(${hover}, ${hover}); }
.oc-sdk-btn[data-variant="secondary"]:active { background-image: linear-gradient(${active}, ${active}); }
.oc-sdk-btn[data-variant="outline"] { background: var(--oc-sdk-raised-bg); color: ${elevatedFg}; ${raised} }
.oc-sdk-btn[data-variant="outline"]:hover { background-image: linear-gradient(${hover}, ${hover}); }
.oc-sdk-btn[data-variant="outline"]:active { background-image: linear-gradient(${active}, ${active}); box-shadow: none; }
.oc-sdk-btn[data-variant="ghost"] { background: transparent; }
.oc-sdk-btn[data-variant="ghost"]:hover { background: ${hover}; }
.oc-sdk-btn[data-variant="ghost"]:active { background: ${active}; }
.oc-sdk-btn[data-variant="destructive"] { --oc-sdk-tone: ${v("status-error", "red")}; color: ${errorText}; background: ${mix("var(--oc-sdk-tone)", 7, bg)}; border-color: ${mix("var(--oc-sdk-tone)", 12)}; ${litButton} }
.oc-sdk-btn[data-variant="destructive"]:hover { background: ${mix("var(--oc-sdk-tone)", 9, bg)}; }
.oc-sdk-btn[data-variant="destructive"]:active { background: ${mix("var(--oc-sdk-tone)", 11, bg)}; box-shadow: none; }

.oc-sdk-field-note { color: ${muted}; }
.oc-sdk-field[data-invalid="true"] .oc-sdk-field-note { color: ${errorText}; }
.oc-sdk-input { border-radius: ${controlRadius}; background: var(--oc-sdk-field-bg); color: ${elevatedFg}; ${field("var(--oc-sdk-edge)")} transition: background 150ms ease-out; }
.oc-sdk-input::placeholder { color: ${muted}; }
.oc-sdk-input:hover:not(:focus) { background-image: linear-gradient(${hover}, ${hover}); }
.oc-sdk-input:focus, .oc-sdk-input:focus-visible { ${field(mix(fg, 26), "1px")} }
.oc-sdk-field[data-invalid="true"] .oc-sdk-input, .oc-sdk-field[data-invalid="true"] .oc-sdk-input:focus { ${field(v("status-error", "red"), "1px")} }
.oc-sdk-input[data-mono="true"] { font-family: ${mono}; }

.oc-sdk-search-icon { color: ${muted}; }
.oc-sdk-search[data-active="true"] .oc-sdk-search-icon { color: ${primary}; }
.oc-sdk-search-clear { border-radius: ${smallRadius}; color: ${muted}; }
.oc-sdk-search-clear:hover { background: ${hover}; color: ${fg}; }

.oc-sdk-trigger { border-radius: ${controlRadius}; background: var(--oc-sdk-raised-bg); color: ${elevatedFg}; ${raised} transition: background 150ms ease-out; }
.oc-sdk-trigger:hover { background-image: linear-gradient(${hover}, ${hover}); }
.oc-sdk-trigger[aria-expanded="true"] { background-image: linear-gradient(${active}, ${active}); }
.oc-sdk-trigger-value[data-empty="true"] { color: ${muted}; }
.oc-sdk-trigger-chevron { color: ${muted}; }
/* The app's floating level: the glass edge (a hairline ring and a lit top line, dark outside and light inside in dark themes) over soft shadows. The outer ring is the border, over the page like the app's. */
.oc-sdk-popup { --surface-foreground: ${elevatedFg}; border-color: var(--oc-sdk-float-edge); border-radius: 12px; background: ${elevated}; background-clip: padding-box; color: ${elevatedFg}; box-shadow: var(--oc-sdk-float); }
.oc-sdk-option { border-radius: 8px; }
.oc-sdk-option[data-active="true"] { background: ${hover}; }
/* A selected option shows a check mark in the text colour, like the app's own pickers. Options without the mark come
   from bundles built before it existed and keep the selection fill as their only sign of the choice. */
.oc-sdk-option[aria-selected="true"]:not([data-mark]) { background: ${selection}; color: ${selectionFg}; }
.oc-sdk-option-check { color: ${fg}; }
.oc-sdk-option[data-destructive="true"] { color: ${errorText}; }
.oc-sdk-option[data-destructive="true"][data-active="true"] { background: ${mix(v("status-error", "red"), 10)}; }
.oc-sdk-option-hint { color: ${muted}; }
.oc-sdk-popup-empty { color: ${muted}; }

/* Checked stays neutral: the mark carries the state, and the primary colour stays with primary actions. */
.oc-sdk-check-box { border-color: ${border}; border-radius: 4px; color: ${fg}; transition: border-color 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-box { border-color: ${mix(fg, 60, border)}; }
.oc-sdk-check-thumb { border-radius: 9999px; background: ${border}; transition: background 150ms ease-out; }
.oc-sdk-check-thumb::after { border-radius: 9999px; background: ${bg}; transition: transform 150ms ease-out; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb { background: ${primary}; }
.oc-sdk-check[aria-checked="true"] .oc-sdk-check-thumb::after { transform: translateX(var(--oc-sdk-thumb-travel, 16px)); }
.oc-sdk-check:focus-visible { box-shadow: none; }
.oc-sdk-check:focus-visible .oc-sdk-check-box, .oc-sdk-check:focus-visible .oc-sdk-check-thumb { ${focusFill} }
.oc-sdk-check-desc { color: ${muted}; }

.oc-sdk-tabs { border-radius: 10px; }
.oc-sdk-tabs[data-track="true"] { background: ${mix(fg, 4)}; box-shadow: inset 0 1px 2px 0 rgb(0 0 0 / 0.16); }
.oc-sdk-tab { border-radius: 8px; color: ${muted}; transition: color 150ms ease-out, background 150ms ease-out; }
.oc-sdk-tab:hover { color: ${fg}; }
.oc-sdk-tab[aria-selected="true"] { color: ${selectionFg}; background: ${selection}; border-color: ${border}; }
.oc-sdk-tabs[data-track="true"] .oc-sdk-tab[aria-selected="true"] { color: ${elevatedFg}; background: var(--oc-sdk-raised-bg); ${raised} }
.oc-sdk-tab-count { color: ${muted}; }

/* The app's neutral badge: a step of the text colour, the same in every theme. */
.oc-sdk-badge { border-radius: 9999px; background: ${mix(fg, 6)}; color: ${muted}; }
.oc-sdk-badge[data-tone] { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); background: ${mix("var(--oc-sdk-tone)", 15)}; }

.oc-sdk-row { border-radius: 6px; transition: background 120ms ease-out; }
.oc-sdk-row:hover, .oc-sdk-row[data-active="true"] { background: ${hover}; }
.oc-sdk-row[aria-selected="true"] { background: ${selection}; color: ${selectionFg}; }
.oc-sdk-row-lead { font-family: ${mono}; color: ${muted}; }
.oc-sdk-row-sub { color: ${muted}; }
.oc-sdk-row-meta { color: ${muted}; }
.oc-sdk-row[aria-selected="true"] .oc-sdk-row-lead, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-sub, .oc-sdk-row[aria-selected="true"] .oc-sdk-row-meta { color: inherit; opacity: .75; }
.oc-sdk-list-empty { color: ${muted}; }

.oc-sdk-empty-body { color: ${muted}; }

.oc-sdk-spinner { color: ${muted}; }
.oc-sdk-spinner-ring { border-color: ${border}; border-top-color: ${primary}; border-radius: 9999px; }

/* Set apart by its tint alone, like the app's banners. */
.oc-sdk-banner { border-color: transparent; border-radius: 8px; background: ${mix("var(--oc-sdk-tone)", 10)}; }
.oc-sdk-banner-title { color: var(--oc-sdk-tone-text, var(--oc-sdk-tone)); }
.oc-sdk-banner-body { color: ${muted}; }

.oc-sdk-separator { color: ${muted}; }
.oc-sdk-separator::before, .oc-sdk-separator::after { background: ${mix(border, 40)}; }

.oc-sdk-progress-label { color: ${muted}; }
/* The app's progress: a groove a step of the text colour, green once done. Older bundles mark done only through aria-valuenow. */
.oc-sdk-progress-track { border-radius: 9999px; background: ${mix(fg, 6)}; }
.oc-sdk-progress-fill { border-radius: 9999px; background: var(--oc-sdk-tone, ${primary}); }
.oc-sdk-progress-track[aria-valuenow="100"] > .oc-sdk-progress-fill:not([data-tone]) { background: ${v("status-success", "currentColor")}; }
.oc-sdk-progress[data-done="true"] .oc-sdk-progress-value { color: ${v("success-text", "inherit")}; }

.oc-sdk-text a { color: ${primaryText}; text-decoration: underline; text-underline-offset: 2px; }
.oc-sdk-text img { border-radius: 8px; border: 1px solid ${mix(border, 60)}; }
`;
  var UI_CSS = `
${GUEST_SCROLLBAR_CSS}
${UI_SIZE_CSS}
${GUEST_UI_LOOK_CSS}`;
  // node_modules/@openchamber/sdk/dist/ui/dom.js
  var STYLE_ID = "oc-sdk-ui-style";
  var clearNode = (node) => {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  };
  var ensureStyle = (css) => {
    const existing = document.getElementById(STYLE_ID);
    if (existing instanceof HTMLStyleElement) {
      if (existing.textContent !== css) {
        existing.textContent = css;
      }
      return;
    }
    installGuestScrollbarActivity(document);
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = css;
    document.head.appendChild(style);
  };
  var el = (tag, className) => {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    return node;
  };
  var button = (className) => {
    const node = el("button", className);
    node.type = "button";
    return node;
  };
  var setText = (node, text) => {
    const next = text ?? "";
    if (node.textContent !== next) {
      node.textContent = next;
    }
  };
  var setAttr = (node, name, value) => {
    if (value === undefined || value === null || value === "") {
      node.removeAttribute(name);
    } else if (node.getAttribute(name) !== value) {
      node.setAttribute(name, value);
    }
  };
  var onOutsideClick = (node, handler) => {
    const listener = (event) => {
      if (event.target instanceof Node && node.contains(event.target)) {
        return;
      }
      handler();
    };
    document.addEventListener("pointerdown", listener, true);
    return () => {
      document.removeEventListener("pointerdown", listener, true);
    };
  };

  // node_modules/@openchamber/sdk/dist/ui/button.js
  var ring = () => {
    const spinner = document.createElement("span");
    spinner.className = "oc-sdk-spinner-ring";
    spinner.setAttribute("aria-hidden", "true");
    return spinner;
  };
  var mountButton = (root, initial) => {
    ensureStyle(UI_CSS);
    let props = initial;
    const node = button("oc-sdk oc-sdk-btn");
    const spinner = ring();
    const label = document.createElement("span");
    node.append(label);
    root.append(node);
    const paint = () => {
      node.dataset.variant = props.variant ?? "default";
      node.dataset.size = props.size ?? "default";
      node.disabled = Boolean(props.disabled) || Boolean(props.loading);
      node.dataset.loading = props.loading ? "true" : "false";
      node.setAttribute("aria-busy", props.loading ? "true" : "false");
      if (props.loading && spinner.parentNode !== node) {
        node.prepend(spinner);
      } else if (!props.loading && spinner.parentNode === node) {
        spinner.remove();
      }
      setText(label, props.label);
    };
    const onClick = () => {
      if (props.disabled || props.loading) {
        return;
      }
      props.onClick();
    };
    node.addEventListener("click", onClick);
    paint();
    return {
      update: (next) => {
        props = { ...props, ...next };
        paint();
      },
      dispose: () => {
        node.removeEventListener("click", onClick);
        node.remove();
      }
    };
  };
  // node_modules/@openchamber/sdk/dist/ui/field.js
  var mountTextField = (root, initial) => {
    ensureStyle(UI_CSS);
    let props = initial;
    const field = el("label", "oc-sdk oc-sdk-field");
    const caption = el("span", "oc-sdk-field-label");
    const input = props.multiline ? el("textarea", "oc-sdk-input") : el("input", "oc-sdk-input");
    const note = el("span", "oc-sdk-field-note");
    field.append(caption, input, note);
    root.append(field);
    const paint = () => {
      setText(caption, props.label);
      caption.hidden = !props.label;
      if (input instanceof HTMLInputElement) {
        input.type = props.password ? "password" : "text";
      } else {
        input.rows = props.rows ?? 3;
      }
      if (input.value !== props.value) {
        input.value = props.value;
      }
      input.disabled = Boolean(props.disabled);
      setAttr(input, "placeholder", props.placeholder);
      input.dataset.mono = props.mono ? "true" : "false";
      const invalid = Boolean(props.error);
      field.dataset.invalid = invalid ? "true" : "false";
      input.setAttribute("aria-invalid", invalid ? "true" : "false");
      const text = props.error ?? props.helper ?? "";
      setText(note, text);
      note.hidden = text === "";
    };
    const onInput = () => {
      props.onChange(input.value);
    };
    input.addEventListener("input", onInput);
    paint();
    return {
      update: (next) => {
        props = { ...props, ...next };
        paint();
      },
      dispose: () => {
        input.removeEventListener("input", onInput);
        field.remove();
      }
    };
  };
  // node_modules/@openchamber/sdk/dist/ui/icons.js
  var SVG_NS = "http://www.w3.org/2000/svg";
  var ICON_PATH = {
    search: "M18.031 16.617l4.283 4.282-1.415 1.415-4.282-4.283A8.96 8.96 0 0 1 11 20c-4.968 0-9-4.032-9-9s4.032-9 9-9 9 4.032 9 9a8.96 8.96 0 0 1-1.969 5.617zm-2.006-.742A6.977 6.977 0 0 0 18 11c0-3.868-3.133-7-7-7-3.868 0-7 3.132-7 7 0 3.867 3.132 7 7 7a6.977 6.977 0 0 0 4.875-1.975l.15-.15z",
    chevron: "M12 13.172l4.95-4.95 1.414 1.414L12 16 5.636 9.636 7.05 8.222z",
    check: "M10 15.172l9.192-9.193 1.415 1.414L10 18l-6.364-6.364 1.414-1.414z",
    close: "M12 10.586l4.95-4.95 1.414 1.414-4.95 4.95 4.95 4.95-1.414 1.414-4.95-4.95-4.95 4.95-1.414-1.414 4.95-4.95-4.95-4.95L7.05 5.636z"
  };
  var icon = (name, size, className) => {
    const node = document.createElementNS(SVG_NS, "svg");
    node.setAttribute("viewBox", "0 0 24 24");
    node.setAttribute("width", String(size));
    node.setAttribute("height", String(size));
    node.style.width = len(size);
    node.style.height = len(size);
    node.setAttribute("aria-hidden", "true");
    node.setAttribute("fill", "currentColor");
    if (className) {
      node.setAttribute("class", className);
    }
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", ICON_PATH[name]);
    node.append(path);
    return node;
  };

  // node_modules/@openchamber/sdk/dist/ui/search.js
  var mountSearchField = (root, initial) => {
    ensureStyle(UI_CSS);
    let props = initial;
    const wrap = el("div", "oc-sdk oc-sdk-search");
    const input = el("input", "oc-sdk-input");
    input.type = "text";
    input.spellcheck = false;
    input.autocomplete = "off";
    input.setAttribute("role", "searchbox");
    const clear = button("oc-sdk-search-clear");
    clear.append(icon("close", 14));
    clear.tabIndex = -1;
    wrap.append(icon("search", 16, "oc-sdk-search-icon"), input, clear);
    root.append(wrap);
    const paint = () => {
      const placeholder = props.placeholder ?? "Search";
      setAttr(input, "placeholder", placeholder);
      input.setAttribute("aria-label", props.label ?? placeholder);
      clear.setAttribute("aria-label", "Clear search");
      if (input.value !== props.value) {
        input.value = props.value;
      }
      wrap.dataset.active = props.value.trim() === "" ? "false" : "true";
    };
    const clearValue = () => {
      if (props.value !== "") {
        props.onChange("");
      }
      input.focus();
    };
    const onInput = () => {
      props.onChange(input.value);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape" && input.value !== "") {
        event.preventDefault();
        clearValue();
      }
    };
    input.addEventListener("input", onInput);
    input.addEventListener("keydown", onKeyDown);
    clear.addEventListener("click", clearValue);
    paint();
    if (props.autofocus) {
      input.focus();
    }
    return {
      update: (next) => {
        props = { ...props, ...next };
        paint();
      },
      dispose: () => {
        input.removeEventListener("input", onInput);
        input.removeEventListener("keydown", onKeyDown);
        clear.removeEventListener("click", clearValue);
        wrap.remove();
      }
    };
  };
  // node_modules/@openchamber/sdk/dist/ui/navigation.js
  var navigationKey = (event, axis = "vertical") => {
    const [next, previous] = axis === "vertical" ? ["ArrowDown", "ArrowUp"] : ["ArrowRight", "ArrowLeft"];
    if (event.key === next || event.ctrlKey && event.key.toLowerCase() === "n")
      return "next";
    if (event.key === previous || event.ctrlKey && event.key.toLowerCase() === "p")
      return "previous";
    if (event.key === "Home")
      return "first";
    if (event.key === "End")
      return "last";
    return null;
  };
  var moveListSelection = (items, currentId, key) => {
    const enabled = items.filter((item) => !item.disabled);
    if (enabled.length === 0) {
      return null;
    }
    const first = enabled[0];
    const last = enabled[enabled.length - 1];
    if (key === "first" || !first || !last) {
      return first?.id ?? null;
    }
    if (key === "last") {
      return last.id;
    }
    const index = enabled.findIndex((item) => item.id === currentId);
    if (index === -1) {
      return key === "next" ? first.id : last.id;
    }
    const target = enabled[Math.min(enabled.length - 1, Math.max(0, index + (key === "next" ? 1 : -1)))];
    return target?.id ?? null;
  };

  // node_modules/@openchamber/sdk/dist/ui/option.js
  var optionId = (uid, id) => `${uid}-${id ?? ""}`;
  var createOption = (uid, role, spec, on) => {
    const node = button("oc-sdk-option");
    node.id = optionId(uid, spec.id);
    node.setAttribute("role", role);
    node.tabIndex = -1;
    node.disabled = Boolean(spec.disabled);
    if (role === "option") {
      node.setAttribute("aria-selected", spec.selected ? "true" : "false");
    }
    node.dataset.destructive = spec.destructive ? "true" : "false";
    const label = el("span", "oc-sdk-option-label");
    label.textContent = spec.label;
    node.append(label);
    if (spec.hint) {
      const hint = el("span", "oc-sdk-option-hint");
      hint.textContent = spec.hint;
      node.append(hint);
    }
    if (role === "option") {
      node.dataset.mark = "check";
      const check = el("span", "oc-sdk-option-check");
      check.append(icon("check", 14));
      node.append(check);
    }
    node.addEventListener("pointerenter", on.hover);
    node.addEventListener("click", on.pick);
    return node;
  };
  var highlightOption = (container, focusOwner, uid, id) => {
    const target = optionId(uid, id);
    for (const child of Array.from(container.children)) {
      if (child instanceof HTMLElement && child.classList.contains("oc-sdk-option")) {
        child.dataset.active = child.id === target ? "true" : "false";
      }
    }
    setAttr(focusOwner, "aria-activedescendant", id ? target : null);
    container.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  };

  // node_modules/@openchamber/sdk/dist/ui/popup.js
  var placePopup = (popup, trigger) => {
    const rect = trigger.getBoundingClientRect();
    popup.style.minWidth = `${Math.round(rect.width)}px`;
    popup.style.left = `${Math.round(rect.left)}px`;
    popup.style.top = `${Math.round(rect.bottom + 4)}px`;
    const height = popup.offsetHeight;
    const roomBelow = window.innerHeight - rect.bottom - 8;
    if (height > roomBelow && rect.top - 8 > roomBelow) {
      popup.style.top = `${Math.max(8, Math.round(rect.top - 4 - height))}px`;
    }
    const overflow = rect.left + popup.offsetWidth - window.innerWidth + 8;
    if (overflow > 0) {
      popup.style.left = `${Math.max(8, Math.round(rect.left - overflow))}px`;
    }
  };
  var openPopup = (host, trigger, popup, close) => {
    host.append(popup);
    placePopup(popup, trigger);
    const stopOutside = onOutsideClick(host, close);
    const onResize = () => {
      close();
    };
    const onScroll = (event) => {
      if (event.target instanceof Node && popup.contains(event.target)) {
        return;
      }
      close();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      stopOutside();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
      popup.remove();
    };
  };

  // node_modules/@openchamber/sdk/dist/ui/select.js
  var filterSelectOptions = (options, query) => {
    const needle = query.trim().toLowerCase();
    if (!needle) {
      return [...options];
    }
    return options.filter((option) => option.label.toLowerCase().includes(needle) || option.id.toLowerCase().includes(needle));
  };
  var selectCount = 0;
  var mountSelect = (root, initial) => {
    ensureStyle(UI_CSS);
    let props = initial;
    const uid = `oc-sdk-select-${selectCount += 1}`;
    const wrap = el("div", "oc-sdk oc-sdk-select");
    const caption = el("span", "oc-sdk-field-label");
    caption.id = `${uid}-label`;
    const trigger = button("oc-sdk-trigger");
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-labelledby", caption.id);
    const value = el("span", "oc-sdk-trigger-value");
    trigger.append(value, icon("chevron", 14, "oc-sdk-trigger-chevron"));
    wrap.append(caption, trigger);
    root.append(wrap);
    let query = "";
    let activeId = null;
    let closePopup = null;
    const popup = el("div", "oc-sdk oc-sdk-popup");
    const searchSlot = el("div", "oc-sdk-popup-search");
    const search = el("input", "oc-sdk-input");
    search.type = "text";
    search.autocomplete = "off";
    searchSlot.append(search);
    const listbox = el("div");
    listbox.setAttribute("role", "listbox");
    listbox.tabIndex = -1;
    popup.append(listbox);
    const visible = () => filterSelectOptions(props.options, props.searchable ? query : "");
    const focusOwner = () => props.searchable ? search : listbox;
    const setActive = (id) => {
      activeId = id;
      highlightOption(listbox, focusOwner(), uid, id);
    };
    const paintOptions = () => {
      clearNode(listbox);
      const options = visible();
      if (options.length === 0) {
        const empty = el("div", "oc-sdk-popup-empty");
        empty.textContent = "No matches";
        listbox.append(empty);
      }
      for (const option of options) {
        listbox.append(createOption(uid, "option", { ...option, selected: option.id === props.value }, {
          hover: () => setActive(option.id),
          pick: () => pick(option.id)
        }));
      }
      setActive(options.some((option) => option.id === activeId) ? activeId : options[0]?.id ?? null);
    };
    const close = () => {
      const dispose = closePopup;
      closePopup = null;
      dispose?.();
      query = "";
      search.value = "";
      trigger.setAttribute("aria-expanded", "false");
    };
    const open = () => {
      if (closePopup || props.disabled) {
        return;
      }
      activeId = props.value;
      search.placeholder = props.searchPlaceholder ?? "Search";
      if (props.searchable)
        popup.prepend(searchSlot);
      else
        searchSlot.remove();
      paintOptions();
      closePopup = openPopup(wrap, trigger, popup, close);
      trigger.setAttribute("aria-expanded", "true");
      focusOwner().focus();
    };
    const pick = (id) => {
      close();
      trigger.focus();
      if (id !== props.value)
        props.onChange(id);
    };
    const onTriggerClick = () => {
      if (closePopup)
        close();
      else
        open();
    };
    const onTriggerKey = (event) => {
      if (!closePopup && navigationKey(event)) {
        event.preventDefault();
        open();
      }
    };
    const onPopupKey = (event) => {
      const step = navigationKey(event);
      if (step) {
        event.preventDefault();
        setActive(moveListSelection(visible(), activeId, step));
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (activeId)
          pick(activeId);
      } else if (event.key === "Escape") {
        event.preventDefault();
        close();
        trigger.focus();
      } else if (props.searchable && event.target !== search && event.key.length === 1 && !event.ctrlKey && !event.metaKey) {
        search.focus();
      }
    };
    const onSearchInput = () => {
      query = search.value;
      paintOptions();
    };
    const onFocusOut = (event) => {
      if (closePopup && !(event.relatedTarget instanceof Node && wrap.contains(event.relatedTarget)))
        close();
    };
    const paint = () => {
      setText(caption, props.label);
      caption.hidden = !props.label;
      const current = props.options.find((option) => option.id === props.value);
      setText(value, current?.label ?? props.placeholder ?? "Select");
      value.dataset.empty = current ? "false" : "true";
      trigger.disabled = Boolean(props.disabled);
      if (closePopup)
        paintOptions();
    };
    trigger.addEventListener("click", onTriggerClick);
    trigger.addEventListener("keydown", onTriggerKey);
    popup.addEventListener("keydown", onPopupKey);
    search.addEventListener("input", onSearchInput);
    wrap.addEventListener("focusout", onFocusOut);
    paint();
    return {
      update: (next) => {
        props = { ...props, ...next };
        paint();
      },
      dispose: () => {
        close();
        trigger.removeEventListener("click", onTriggerClick);
        trigger.removeEventListener("keydown", onTriggerKey);
        popup.removeEventListener("keydown", onPopupKey);
        search.removeEventListener("input", onSearchInput);
        wrap.removeEventListener("focusout", onFocusOut);
        wrap.remove();
      }
    };
  };
  // node_modules/@openchamber/sdk/dist/ui/checkbox.js
  var mountToggle = (root, initial, role) => {
    ensureStyle(UI_CSS);
    let props = initial;
    const node = button("oc-sdk oc-sdk-check");
    node.setAttribute("role", role);
    const control = el("span", role === "switch" ? "oc-sdk-check-thumb" : "oc-sdk-check-box");
    if (role === "checkbox") {
      control.append(icon("check", 12));
    }
    const text = el("span", "oc-sdk-check-text");
    const label = el("span", "oc-sdk-check-label");
    const description = el("span", "oc-sdk-check-desc");
    text.append(label, description);
    node.append(control, text);
    root.append(node);
    const paint = () => {
      node.setAttribute("aria-checked", props.checked ? "true" : "false");
      node.disabled = Boolean(props.disabled);
      setText(label, props.label);
      setText(description, props.description);
      description.hidden = !props.description;
    };
    const onClick = () => {
      if (!props.disabled) {
        props.onChange(!props.checked);
      }
    };
    node.addEventListener("click", onClick);
    paint();
    return {
      update: (next) => {
        props = { ...props, ...next };
        paint();
      },
      dispose: () => {
        node.removeEventListener("click", onClick);
        node.remove();
      }
    };
  };
  var mountCheckbox = (root, initial) => mountToggle(root, initial, "checkbox");
  // node_modules/@openchamber/sdk/dist/ui/badge.js
  var applyTone = (node, tone) => {
    setAttr(node, "data-tone", tone && tone !== "neutral" ? tone : null);
  };
  var mountBadge = (root, initial) => {
    ensureStyle(UI_CSS);
    let props = initial;
    const node = el("span", "oc-sdk oc-sdk-badge");
    root.append(node);
    const paint = () => {
      setText(node, props.label);
      applyTone(node, props.tone);
    };
    paint();
    return {
      update: (next) => {
        props = { ...props, ...next };
        paint();
      },
      dispose: () => {
        node.remove();
      }
    };
  };
  // node_modules/@openchamber/sdk/dist/ui/spinner.js
  var mountSpinner = (root, initial = {}) => {
    ensureStyle(UI_CSS);
    let props = initial;
    const node = el("span", "oc-sdk oc-sdk-spinner");
    node.setAttribute("role", "status");
    const ring = el("span", "oc-sdk-spinner-ring");
    ring.setAttribute("aria-hidden", "true");
    const label = el("span");
    node.append(ring, label);
    root.append(node);
    const paint = () => {
      node.dataset.size = props.size ?? "default";
      setText(label, props.label);
      label.hidden = !props.label;
      node.setAttribute("aria-label", props.label ?? "Loading");
    };
    paint();
    return {
      update: (next) => {
        props = { ...props, ...next };
        paint();
      },
      dispose: () => {
        node.remove();
      }
    };
  };
  // node_modules/@openchamber/sdk/dist/ui/banner.js
  var mountBanner = (root, initial) => {
    ensureStyle(UI_CSS);
    let props = initial;
    const node = el("div", "oc-sdk oc-sdk-banner");
    const text = el("div", "oc-sdk-banner-text");
    const title = el("div", "oc-sdk-banner-title");
    const body = el("div", "oc-sdk-banner-body");
    const slot = el("div", "oc-sdk-banner-action");
    text.append(title, body);
    node.append(text, slot);
    root.append(node);
    let action = null;
    const paint = () => {
      node.dataset.tone = props.tone;
      node.setAttribute("role", props.tone === "error" || props.tone === "warning" ? "alert" : "status");
      setText(title, props.title);
      setText(body, props.body);
      body.hidden = !props.body;
      slot.hidden = !props.action;
      if (!props.action) {
        action?.dispose();
        action = null;
        return;
      }
      const next = { label: props.action.label, onClick: props.action.onClick };
      if (action) {
        action.update(next);
      } else {
        action = mountButton(slot, { ...next, variant: "outline", size: "xs" });
      }
    };
    paint();
    return {
      update: (next) => {
        props = { ...props, ...next };
        paint();
      },
      dispose: () => {
        action?.dispose();
        action = null;
        node.remove();
      }
    };
  };
  // src/panel/session-picker.ts
  var normalizeDirectory = (value) => {
    const slashed = value.trim().replace(/\\/g, "/").replace(/\/+$/, "");
    const windowsPath = /^[a-z]:\//i.test(slashed) || slashed.startsWith("//");
    return windowsPath ? slashed.toLowerCase() : slashed;
  };
  var sameDirectory = (a, b) => {
    const left = normalizeDirectory(a);
    return left !== "" && left === normalizeDirectory(b);
  };
  var resolveProjectTarget = (taskProject, currentDirectory, projects) => {
    const wanted = (taskProject ?? "").trim();
    if (wanted) {
      const match = projects.find((project) => sameDirectory(project.directory, wanted));
      return match ? { kind: "ok", projectId: match.id, directory: match.directory } : { kind: "project-not-open", project: wanted };
    }
    const current = (currentDirectory ?? "").trim();
    if (current) {
      const match = projects.find((project) => sameDirectory(project.directory, current));
      if (match)
        return { kind: "ok", projectId: match.id, directory: match.directory };
    }
    return { kind: "no-project" };
  };
  var ACTIVITY_LABELS = {
    unknown: "未知",
    idle: "空闲",
    running: "运行中",
    retrying: "重试中",
    "waiting-permission": "等待授权",
    "waiting-question": "等待回答"
  };
  var sessionTitle = (title) => title.trim() || "未命名会话";
  var FALLBACK_ATTACH_URL = "https://github.com/openchamber/openchamber";
  var httpUrlOrNull = (value) => {
    const trimmed = (value ?? "").trim();
    if (!trimmed)
      return null;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "http:" || parsed.protocol === "https:" ? trimmed : null;
    } catch {
      return null;
    }
  };
  var attachUrlFor = (requirementUrl, requirementDocUrl, _taskKey) => httpUrlOrNull(requirementUrl) ?? httpUrlOrNull(requirementDocUrl) ?? FALLBACK_ATTACH_URL;
  var pickableSessions = (sessions, options) => {
    const query = options.query.trim().toLowerCase();
    return sessions.filter((record) => options.showArchived || record.archivedAt == null).filter((record) => {
      if (!query)
        return true;
      return [record.title, record.directory, record.worktree?.branch, record.worktree?.name].some((value) => (value ?? "").toLowerCase().includes(query));
    }).map((record) => ({ record, linked: options.linkedIds.has(record.id) })).sort((left, right) => right.record.updatedAt - left.record.updatedAt);
  };

  // src/panel/task-paging.ts
  var TASK_PAGE_SIZE = 100;
  var COMPLETED_PREVIEW = 8;
  var DOCK_PAGE_SIZE = 50;
  var COMPLETED_PAGE_SIZE = 100;
  var mergeTaskRows = (existing, incoming) => {
    const byId = new Map(existing.map((row) => [row.id, row]));
    for (const row of incoming)
      byId.set(row.id, row);
    return [...byId.values()];
  };
  var hasMoreTasks = (loaded, total) => loaded < total;
  var statusHeadCount = (status, filtering, filteredCount, total) => status === "completed" && !filtering ? total : filteredCount;
  var rebuildTaskRows = (previous, pages) => {
    const rows = [];
    for (const page of pages) {
      rows.push(...page.rows ?? previous.filter((task) => task.status === page.status));
    }
    return mergeTaskRows([], rows);
  };

  // src/panel/main.ts
  var h = (tag, cls = "") => {
    const node = document.createElement(tag);
    if (cls)
      node.className = cls;
    return node;
  };
  var text = (parent, value, cls = "") => {
    const node = h("span", cls);
    node.textContent = value;
    parent.append(node);
    return node;
  };
  var clearNode2 = (node) => {
    while (node.firstChild)
      node.removeChild(node.firstChild);
  };
  var INLINE_RE = /(\*\*[^*\n]+?\*\*|`[^`\n]+`)/g;
  var appendInline = (parent, value) => {
    let last = 0;
    for (const match of value.matchAll(INLINE_RE)) {
      const index = match.index ?? 0;
      if (index > last)
        parent.append(document.createTextNode(value.slice(last, index)));
      const token = match[0];
      if (token.startsWith("**")) {
        const strong = h("strong");
        strong.textContent = token.slice(2, -2);
        parent.append(strong);
      } else {
        const code = h("code");
        code.textContent = token.slice(1, -1);
        parent.append(code);
      }
      last = index + token.length;
    }
    if (last < value.length)
      parent.append(document.createTextNode(value.slice(last)));
  };
  var renderMarkdown = (container, source) => {
    const lines = source.replace(/\r\n?/g, `
`).split(`
`);
    let list = null;
    let inCode = false;
    let codeLines = [];
    const closeList = () => {
      list = null;
    };
    const flushCode = () => {
      if (codeLines.length === 0)
        return;
      const pre = h("pre");
      const code = h("code");
      code.textContent = codeLines.join(`
`);
      pre.append(code);
      container.append(pre);
      codeLines = [];
    };
    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (line.trim().startsWith("```")) {
        closeList();
        if (inCode) {
          flushCode();
          inCode = false;
        } else {
          inCode = true;
          codeLines = [];
        }
        continue;
      }
      if (inCode) {
        codeLines.push(rawLine);
        continue;
      }
      if (!line.trim()) {
        closeList();
        continue;
      }
      const heading = line.match(/^#{1,6}\s+(.+)$/);
      if (heading) {
        closeList();
        const node = h("div", "wb-md-heading");
        appendInline(node, heading[1]);
        container.append(node);
        continue;
      }
      const bullet = line.match(/^\s*[-*]\s+(.+)$/);
      if (bullet) {
        if (!list) {
          list = h("ul");
          container.append(list);
        }
        const item = h("li");
        appendInline(item, bullet[1]);
        list.append(item);
        continue;
      }
      closeList();
      const paragraph = h("p");
      appendInline(paragraph, line);
      container.append(paragraph);
    }
    closeList();
    if (inCode)
      flushCode();
  };
  var projectLabel = (value) => {
    const trimmed = value.replace(/[\\/]+$/, "");
    return trimmed.split(/[\\/]/).pop() || value;
  };
  var projectKey = (value) => value.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  var bindClickable = (node, label, action) => {
    node.setAttribute("role", "button");
    node.tabIndex = 0;
    node.setAttribute("aria-label", label);
    node.addEventListener("click", action);
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        action();
      }
    });
  };
  var fmtTime = (iso) => {
    if (!iso)
      return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime()))
      return iso;
    return date.toLocaleString(undefined, { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  };
  var fmtCardTime = (iso) => {
    if (!iso)
      return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime()))
      return iso;
    const now = new Date;
    const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
    return date.toLocaleString(undefined, sameDay ? { hour: "2-digit", minute: "2-digit" } : { month: "2-digit", day: "2-digit" });
  };
  var STATUS_LABELS = {
    pending: "待处理",
    in_progress: "进行中",
    pending_review: "待审核",
    completed: "已完成",
    cancelled: "已取消",
    blocked: "受阻"
  };
  var STATUS_TONES = {
    pending: "neutral",
    in_progress: "info",
    pending_review: "warning",
    completed: "success",
    cancelled: "neutral",
    blocked: "error"
  };
  var STATUS_ORDER = ["pending", "in_progress", "blocked", "completed"];
  var PRIORITY_LABELS = { low: "低", normal: "普通", high: "高", urgent: "紧急" };
  var iconSvg = (inner) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  var STATUS_ICONS = {
    pending: iconSvg('<circle cx="12" cy="12" r="9" stroke-dasharray="3.5 3.5"/>'),
    in_progress: iconSvg('<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>'),
    blocked: iconSvg('<circle cx="12" cy="12" r="9"/><path d="M12 8v4.5"/><path d="M12 16h.01"/>'),
    pending_review: iconSvg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>'),
    completed: iconSvg('<circle cx="12" cy="12" r="9"/><path d="m8.3 12.4 2.6 2.6 4.8-5.4"/>')
  };
  var state = {
    health: null,
    serviceError: null,
    overview: null,
    tasks: [],
    detail: null,
    editingDetail: false,
    completingDetail: false,
    focusDetail: false,
    requestPreview: null,
    focusRequest: false,
    trash: [],
    reviews: { requests: [], reports: [] },
    backups: [],
    tagLibrary: [],
    projectFilter: "",
    priorityFilter: "all",
    tagFilter: "",
    query: "",
    dock: "trash",
    directory: null,
    projects: [],
    projectsLoaded: false,
    projectsFailed: false,
    projectsSignature: "",
    sessionPickerOpen: false,
    newProjectPreset: "",
    showNewTask: false,
    focusNewTask: false,
    showReviews: false
  };
  var host = connectHost();
  var svc = async (method, path, options) => {
    const query = {};
    for (const [key, value] of Object.entries(options?.query ?? {})) {
      if (value !== undefined && value !== "")
        query[key] = value;
    }
    const result = await host.serviceRequest({
      method,
      path,
      query: Object.keys(query).length ? query : undefined,
      body: options?.body === undefined ? undefined : JSON.stringify(options.body)
    });
    let parsed = null;
    try {
      parsed = JSON.parse(result.body);
    } catch {
      parsed = null;
    }
    const body = parsed;
    if (result.status >= 400) {
      throw new Error(body?.error?.message ?? `服务返回 HTTP ${result.status}`);
    }
    return parsed ?? {};
  };
  var toast = (kind, message) => {
    host.toast({ kind, message }).catch(() => {
      return;
    });
  };
  var refreshTimer = null;
  var scheduleRefresh = () => {
    if (refreshTimer)
      clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refresh({ silent: true });
    }, 250);
  };
  var fetchTaskPage = async (status, offset, limit) => svc("GET", "/api/tasks", {
    query: { status, limit: String(limit), offset: String(offset) }
  });
  var statusLoaded = (status) => state.tasks.filter((task) => task.status === status).length;
  var statusTotal = (status) => {
    const total = state.overview?.counts?.[status];
    return typeof total === "number" ? total : statusLoaded(status);
  };
  var loadMoreStatus = (status) => {
    run(async () => {
      const loaded = statusLoaded(status);
      if (!hasMoreTasks(loaded, statusTotal(status)))
        return;
      const page = await fetchTaskPage(status, loaded, TASK_PAGE_SIZE);
      state.tasks = mergeTaskRows(state.tasks, page);
      renderBody();
    });
  };
  var loadMoreTrash = () => {
    run(async () => {
      const total = state.overview?.trashed ?? state.trash.length;
      if (!hasMoreTasks(state.trash.length, total))
        return;
      const page = await svc("GET", "/api/tasks", {
        query: { trash: "1", limit: String(DOCK_PAGE_SIZE), offset: String(state.trash.length) }
      });
      state.trash = mergeTaskRows(state.trash, page);
      renderBody();
    });
  };
  var refresh = async (options) => {
    state.serviceError = null;
    try {
      const health = await svc("GET", "/health");
      state.health = health;
      if (health.db !== "sqlite") {
        state.serviceError = "当前宿主运行时缺少 node:sqlite，业务数据不可用。请升级 OpenChamber 后重试。";
      }
    } catch (error) {
      state.serviceError = describeServiceError(error);
      if (!options?.silent)
        toast("error", state.serviceError);
      render();
      return;
    }
    const jobs = [];
    jobs.push(svc("GET", "/api/overview").then((data) => {
      state.overview = data;
    }).catch(() => {
      return;
    }));
    jobs.push((async () => {
      const previousLoaded = new Map;
      for (const task of state.tasks) {
        previousLoaded.set(task.status, (previousLoaded.get(task.status) ?? 0) + 1);
      }
      const statuses = ["pending", "in_progress", "blocked", "pending_review", "completed", "cancelled"];
      const firstLimit = (status) => {
        const base = status === "completed" ? COMPLETED_PREVIEW : status === "cancelled" ? DOCK_PAGE_SIZE : TASK_PAGE_SIZE;
        return Math.min(500, Math.max(base, previousLoaded.get(status) ?? 0));
      };
      const results = await Promise.allSettled(statuses.map((status) => fetchTaskPage(status, 0, firstLimit(status))));
      const pages = results.map((result, index) => ({
        status: statuses[index],
        rows: result.status === "fulfilled" ? result.value : null
      }));
      state.tasks = rebuildTaskRows(state.tasks, pages);
    })().catch(() => {
      return;
    }));
    jobs.push(svc("GET", "/api/reviews").then((data) => {
      state.reviews = data;
    }).catch(() => {
      return;
    }));
    const trashLimit = Math.min(500, Math.max(DOCK_PAGE_SIZE, state.trash.length));
    jobs.push(svc("GET", "/api/tasks", { query: { trash: "1", limit: String(trashLimit), offset: "0" } }).then((data) => {
      state.trash = data;
    }).catch(() => {
      return;
    }));
    jobs.push(svc("GET", "/api/backups").then((data) => {
      state.backups = data;
    }).catch(() => {
      return;
    }));
    jobs.push(svc("GET", "/api/tags").then((data) => {
      state.tagLibrary = data;
    }).catch(() => {
      return;
    }));
    if (state.detail) {
      const id = state.detail.task.id;
      jobs.push(svc("GET", `/api/tasks/${id}`).then((data) => {
        state.detail = data;
      }).catch(() => {
        return;
      }));
    }
    await Promise.all(jobs);
    const pending = (state.overview?.pendingRequests ?? 0) + (state.overview?.pendingReports ?? 0);
    host.setBadge(pending > 0 ? pending : null).catch(() => {
      return;
    });
    render();
  };
  var describeServiceError = (error) => {
    if (error instanceof HostRequestError) {
      if (error.code === "NO_SERVICE")
        return "本地服务未启动或未授权。请在 设置 → 扩展 中允许 Agent WorkBoard 的本地服务后重试。";
      if (error.code === "SERVICE_FAILED")
        return "本地服务进程启动失败。请检查扩展日志或重新安装。";
      if (error.code === "REQUEST_FAILED")
        return "本地服务没有响应，请稍后重试。";
      const detail = error.message && error.message !== error.code ? `：${error.message}` : "";
      return `宿主拒绝请求：${error.code}${detail}`;
    }
    return error instanceof Error ? error.message : String(error);
  };
  var rootEl = document.getElementById("root");
  var shell = h("div", "wb-shell");
  var topbar = h("div", "wb-topbar");
  var topbarStart = h("div", "wb-topbar-start");
  var topbarEnd = h("div", "wb-topbar-end");
  var contentEl = h("div", "wb-content");
  shell.append(topbar, contentEl);
  var modalRoot = h("div", "wb-modal-root");
  var newTaskRoot = h("div", "wb-modal-root");
  var requestRoot = h("div", "wb-modal-root");
  var reviewRoot = h("div", "wb-review-root");
  var sessionPickerRoot = h("div", "wb-modal-root");
  rootEl.append(shell, modalRoot, newTaskRoot, requestRoot, reviewRoot, sessionPickerRoot);
  var WARN_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';
  var REFRESH_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
  var CLOSE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12"/><path d="M18 6 6 18"/></svg>';
  var CHAT_SVG = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.8-.8L3 21l1.9-4.2A8.4 8.4 0 1 1 21 11.5Z"/></svg>';
  var OPEN_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>';
  var CHECK_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8.3 12.4 2.6 2.6 4.8-5.4"/></svg>';
  var pendingReviews = () => ({
    requests: state.reviews.requests.filter((request) => request.status === "pending"),
    reports: state.reviews.reports.filter((report) => report.status === "pending")
  });
  var paintTopbar = () => {
    clearNode2(topbar);
    clearNode2(topbarStart);
    clearNode2(topbarEnd);
    topbar.append(topbarStart, topbarEnd);
    const searchRoot = h("div", "wb-topbar-search");
    topbarStart.append(searchRoot);
    mountSearchField(searchRoot, {
      value: state.query,
      placeholder: "搜索任务…",
      onChange: (value) => {
        state.query = value;
        renderBody();
      }
    });
    const projectGroups = new Map;
    for (const p of state.overview?.projects ?? []) {
      const key = projectKey(p.project);
      const existing = projectGroups.get(key);
      if (existing)
        existing.n += p.n;
      else
        projectGroups.set(key, { project: p.project, n: p.n });
    }
    const projectList = [...projectGroups.values()];
    const labelCount = new Map;
    for (const p of projectList) {
      const label = projectLabel(p.project);
      labelCount.set(label, (labelCount.get(label) ?? 0) + 1);
    }
    const projectOptions = projectList.map((p) => {
      const label = projectLabel(p.project);
      const shown = (labelCount.get(label) ?? 0) > 1 ? p.project : label;
      return { id: p.project, label: shown, hint: `${p.n} 个任务` };
    });
    const selectedProject = state.projectFilter ? projectGroups.get(projectKey(state.projectFilter))?.project ?? "" : "";
    const projectSelect = mountSelect(topbarStart, {
      value: selectedProject,
      options: [
        { id: "", label: "全部项目" },
        ...projectOptions
      ],
      onChange: (id) => {
        state.projectFilter = id;
        projectSelect.update({ value: id });
        renderBody();
      }
    });
    const prioritySelect = mountSelect(topbarStart, {
      value: state.priorityFilter,
      options: [
        { id: "all", label: "全部优先级" },
        ...Object.entries(PRIORITY_LABELS).map(([id, label]) => ({ id, label }))
      ],
      onChange: (id) => {
        state.priorityFilter = id || "all";
        prioritySelect.update({ value: state.priorityFilter });
        renderBody();
      }
    });
    const tagSelect = mountSelect(topbarStart, {
      value: state.tagFilter,
      options: [
        { id: "", label: "全部标签" },
        ...state.tagLibrary.map((tag) => ({ id: tag.name, label: tag.name, hint: `${tag.n} 个任务` }))
      ],
      searchable: true,
      searchPlaceholder: "搜索标签…",
      onChange: (id) => {
        state.tagFilter = id;
        tagSelect.update({ value: id });
        renderBody();
      }
    });
    const { requests, reports } = pendingReviews();
    const reviewCount = requests.length + reports.length;
    const reviewBtn = h("button", `wb-review-btn${state.showReviews ? " is-open" : ""}${reviewCount === 0 ? " is-empty" : ""}`);
    reviewBtn.type = "button";
    reviewBtn.setAttribute("aria-expanded", String(state.showReviews));
    reviewBtn.setAttribute("aria-controls", "wb-review-drawer");
    reviewBtn.title = reviewCount > 0 ? `待审核 ${reviewCount} 项` : "没有待审核的事项";
    reviewBtn.innerHTML = '<span class="wb-review-dot" aria-hidden="true"></span>';
    text(reviewBtn, "待审核", "wb-review-label");
    if (reviewCount > 0)
      text(reviewBtn, reviewCount > 9 ? "9+" : String(reviewCount), "wb-review-count");
    reviewBtn.addEventListener("click", () => {
      if (state.showReviews)
        closeReviews();
      else
        openReviews();
    });
    topbarEnd.append(reviewBtn);
    const bad = state.serviceError !== null || state.health !== null && state.health.db !== "sqlite";
    if (bad) {
      const health = h("span", "wb-health warn");
      health.title = state.serviceError ?? "存储不可用（无 node:sqlite）";
      health.setAttribute("aria-label", "本地服务异常");
      health.innerHTML = WARN_SVG;
      text(health, "服务异常", "wb-health-text");
      topbarEnd.append(health);
    }
    const refreshBtn = h("button", "wb-icon-btn");
    refreshBtn.type = "button";
    refreshBtn.title = "刷新";
    refreshBtn.setAttribute("aria-label", "刷新");
    refreshBtn.innerHTML = REFRESH_SVG;
    refreshBtn.addEventListener("click", () => {
      if (refreshBtn.disabled)
        return;
      refreshBtn.disabled = true;
      refreshBtn.classList.add("is-loading");
      refresh();
    });
    topbarEnd.append(refreshBtn);
    mountButton(topbarEnd, {
      label: "新建任务",
      onClick: openNewTask
    });
  };
  var openReviews = () => {
    state.showReviews = true;
    render();
    requestAnimationFrame(() => {
      document.querySelector(".wb-review-close")?.focus();
    });
  };
  var closeReviews = () => {
    if (!state.showReviews)
      return;
    state.showReviews = false;
    reviewScrollTop = 0;
    render();
    requestAnimationFrame(() => {
      document.querySelector(".wb-review-btn")?.focus();
    });
  };
  var renderBody = () => {
    clearNode2(contentEl);
    if (state.serviceError) {
      mountBanner(contentEl, { tone: "error", title: "无法访问 WorkBoard 服务", body: state.serviceError });
      return;
    }
    renderBoard();
  };
  var syncBarHeight = () => {
    document.documentElement.style.setProperty("--wb-bar-h", `${Math.round(topbar.getBoundingClientRect().height)}px`);
  };
  var render = () => {
    const modalOpen = Boolean(state.detail || state.showNewTask || state.requestPreview);
    document.body.classList.toggle("wb-modal-open", modalOpen);
    shell.toggleAttribute("inert", modalOpen);
    paintTopbar();
    syncBarHeight();
    renderBody();
    renderDetailModal();
    renderNewTaskModal();
    renderRequestPreviewModal();
    renderSessionPicker();
    renderReviewDrawer();
  };
  var card = (parent, title, cls = "") => {
    const node = h("div", `wb-card ${cls}`.trim());
    if (title) {
      const head = h("div", "wb-card-title");
      text(head, title);
      node.append(head);
    }
    parent.append(node);
    return node;
  };
  var row = (parent, cls = "") => {
    const node = h("div", `wb-row ${cls}`.trim());
    parent.append(node);
    return node;
  };
  var statusBadge = (parent, status) => {
    mountBadge(parent, { label: STATUS_LABELS[status] ?? status, tone: STATUS_TONES[status] ?? "neutral" });
  };
  var progressInline = (parent, value, status) => {
    const wrap = h("div", "wb-progress-inline");
    if (status)
      wrap.dataset.status = status;
    const track = h("div", "wb-progress-track");
    const fill = h("div", "wb-progress-fill");
    fill.style.width = `${Math.min(100, Math.max(0, value))}%`;
    track.append(fill);
    wrap.append(track);
    text(wrap, `${Math.min(100, Math.max(0, Math.round(value)))}%`, "wb-progress-num");
    parent.append(wrap);
    return wrap;
  };
  var priorityChip = (priority) => {
    const chip = h("span", `wb-card-prio wb-card-prio-${priority}`);
    chip.title = `优先级：${PRIORITY_LABELS[priority] ?? priority}`;
    const glyph = h("span", `wb-prio wb-prio-${priority}`);
    glyph.setAttribute("role", "img");
    glyph.setAttribute("aria-label", chip.title);
    glyph.append(h("i"), h("i"), h("i"));
    chip.append(glyph);
    text(chip, PRIORITY_LABELS[priority] ?? priority, "wb-card-prio-label");
    return chip;
  };
  var busy = (message) => {
    const wrap = h("div", "wb-busy");
    mountSpinner(wrap, { label: message });
    return wrap;
  };
  var confirmButton = (parent, options) => {
    let armed = false;
    let timer = null;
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
        if (timer)
          clearTimeout(timer);
        armed = false;
        handle.update({ label: options.label, loading: true });
        options.onConfirm().catch((error) => {
          handle.update({ label: options.label, loading: false });
          toast("error", describeServiceError(error));
        });
      }
    });
  };
  var section = (parent, title) => {
    const node = h("div", "wb-section");
    const head = h("div", "wb-section-head");
    text(head, title);
    node.append(head);
    parent.append(node);
    return node;
  };
  var cleanTagName = (value) => value.replace(/\s+/g, " ").trim().slice(0, 40);
  var tagCountOf = (name) => state.tagLibrary.find((tag) => tag.name === name)?.n ?? 0;
  var mountTagEditor = (parent, options) => {
    let selected = options.value.filter(Boolean);
    let pendingRenames = [];
    let menuOpen = false;
    let query = "";
    let editingIndex = null;
    let editingValue = "";
    let confirmDelete = false;
    let deleting = false;
    const wrap = h("div", "wb-tag-field");
    const label = h("div", "wb-tag-label");
    label.textContent = "标签";
    const combo = h("div", "wb-tag-combo");
    const box = h("div", "wb-tag-box");
    const input = h("input", "wb-tag-input");
    input.type = "text";
    input.placeholder = "添加标签…";
    input.setAttribute("aria-label", "添加标签");
    input.setAttribute("aria-expanded", "false");
    const menu = h("div", "wb-tag-menu wb-hidden");
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", "标签列表");
    const hint = h("div", "wb-tag-hint wb-hidden");
    box.append(input);
    combo.append(box, menu);
    wrap.append(label, combo, hint);
    parent.append(wrap);
    const change = () => {
      options.onChange([...selected]);
    };
    const exists = (name) => state.tagLibrary.some((tag) => tag.name === name);
    const cancelPending = (name) => {
      pendingRenames = pendingRenames.filter((rename) => rename.to !== name);
    };
    const renderHint = () => {
      clearNode2(hint);
      if (editingIndex === null) {
        hint.classList.add("wb-hidden");
        confirmDelete = false;
        return;
      }
      const name = selected[editingIndex];
      const source = pendingRenames.find((rename) => rename.to === name)?.from ?? name;
      const count = tagCountOf(source);
      hint.classList.remove("wb-hidden");
      const message = count === 0 ? "新标签，保存任务时创建。" : count > 1 ? `保存后会同步到 ${count} 个任务。` : "仅当前任务使用。";
      text(hint, message, "wb-tag-hint-text");
      if (count > 0) {
        const remove = h("button", "wb-tag-delete");
        remove.type = "button";
        remove.textContent = confirmDelete ? `确认删除（影响 ${count} 个任务）` : "删除此标签";
        remove.disabled = deleting;
        remove.addEventListener("click", () => {
          if (!confirmDelete) {
            confirmDelete = true;
            renderHint();
            return;
          }
          performDelete(source);
        });
        hint.append(remove);
      }
    };
    const performDelete = async (source) => {
      if (deleting)
        return;
      const currentName = editingIndex === null ? "" : selected[editingIndex];
      deleting = true;
      try {
        const result = await svc("POST", "/api/tags/delete", { body: { name: source } });
        state.tagLibrary = state.tagLibrary.filter((tag) => tag.name !== source);
        selected = selected.filter((tag) => tag !== source && tag !== currentName);
        pendingRenames = pendingRenames.filter((rename) => rename.from !== source && rename.to !== source && rename.to !== currentName);
        editingIndex = null;
        confirmDelete = false;
        toast("success", `已删除标签「${source}」（${result.removed} 个任务）`);
        change();
        renderChips();
        if (menuOpen)
          renderMenu();
      } catch (error) {
        toast("error", describeServiceError(error));
      } finally {
        deleting = false;
      }
    };
    const removeTag = (index) => {
      if (index < 0 || index >= selected.length)
        return;
      const [name] = selected.splice(index, 1);
      cancelPending(name);
      if (editingIndex === index)
        editingIndex = null;
      else if (editingIndex !== null && editingIndex > index)
        editingIndex -= 1;
      change();
      renderChips();
      if (menuOpen)
        renderMenu();
    };
    const commitEdit = (index, raw) => {
      const oldName = selected[index];
      const name = cleanTagName(raw);
      editingIndex = null;
      if (!name || name === oldName) {
        renderChips();
        return;
      }
      if (/[,，]/.test(name)) {
        toast("error", "标签名不能包含逗号");
        renderChips();
        return;
      }
      const pending = pendingRenames.find((rename) => rename.to === oldName);
      if (pending) {
        if (pending.from === name)
          pendingRenames = pendingRenames.filter((rename) => rename !== pending);
        else
          pending.to = name;
      } else if (exists(oldName)) {
        pendingRenames.push({ from: oldName, to: name });
      }
      const next = [...selected];
      next[index] = name;
      selected = next.filter((tag, tagIndex) => next.indexOf(tag) === tagIndex);
      change();
      renderChips();
      if (menuOpen)
        renderMenu();
    };
    const renderChips = () => {
      for (const child of Array.from(box.children)) {
        if (child !== input)
          child.remove();
      }
      selected.forEach((name, index) => {
        if (editingIndex === index) {
          const chip = h("span", "wb-tag-chip wb-tag-chip-edit");
          const editor = h("input", "wb-tag-chip-input");
          editor.type = "text";
          editor.value = editingValue;
          editor.setAttribute("aria-label", "编辑标签");
          let finished = false;
          const finish = (commit) => {
            if (finished)
              return;
            finished = true;
            if (commit)
              commitEdit(index, editor.value);
            else {
              editingIndex = null;
              renderChips();
            }
          };
          editor.addEventListener("input", () => {
            editingValue = editor.value;
          });
          editor.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              finish(true);
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              finish(false);
            }
          });
          editor.addEventListener("blur", () => finish(true));
          chip.append(editor);
          box.insertBefore(chip, input);
          requestAnimationFrame(() => {
            editor.focus();
            editor.select();
          });
          return;
        }
        const chip = h("span", "wb-tag-chip");
        const nameButton = h("button", "wb-tag-chip-name");
        nameButton.type = "button";
        nameButton.textContent = name;
        nameButton.title = tagCountOf(name) > 0 ? `已被 ${tagCountOf(name)} 个任务使用，点击改名` : "点击改名";
        nameButton.addEventListener("click", (event) => {
          event.stopPropagation();
          closeMenu();
          query = "";
          input.value = "";
          editingIndex = index;
          editingValue = name;
          confirmDelete = false;
          renderChips();
        });
        const remove = h("button", "wb-tag-chip-x");
        remove.type = "button";
        remove.textContent = "×";
        remove.setAttribute("aria-label", `移除标签 ${name}`);
        remove.addEventListener("click", (event) => {
          event.stopPropagation();
          removeTag(index);
        });
        chip.append(nameButton, remove);
        box.insertBefore(chip, input);
      });
      renderHint();
    };
    const addTag = (raw) => {
      const name = cleanTagName(raw);
      if (!name)
        return;
      if (/[,，]/.test(name)) {
        toast("error", "标签名不能包含逗号");
        return;
      }
      if (!selected.includes(name)) {
        selected = [...selected, name];
        change();
        renderChips();
      }
      query = "";
      input.value = "";
      if (menuOpen)
        renderMenu();
      input.focus();
    };
    const toggleTag = (name) => {
      const index = selected.indexOf(name);
      if (index >= 0)
        removeTag(index);
      else
        addTag(name);
    };
    const renderMenu = () => {
      clearNode2(menu);
      const keyword = query.trim();
      const normalized = keyword.toLowerCase();
      const options = state.tagLibrary.filter((tag) => tag.n > 0 && tag.name.toLowerCase().includes(normalized)).slice(0, 8);
      const help = h("div", "wb-tag-menu-hint");
      help.textContent = "选择已有标签，或输入新名称后按 Enter 创建";
      menu.append(help);
      if (options.length === 0 && !keyword) {
        text(menu, "还没有标签，输入名称即可创建。", "wb-tag-empty");
      }
      for (const option of options) {
        const on = selected.includes(option.name);
        const item = h("button", `wb-tag-option${on ? " is-selected" : ""}`);
        item.type = "button";
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(on));
        const mark = h("span", "wb-tag-mark");
        mark.textContent = on ? "✓" : "";
        item.append(mark);
        text(item, option.name, "wb-tag-name");
        text(item, `${option.n} 个任务`, "wb-tag-count");
        item.addEventListener("click", (event) => {
          event.preventDefault();
          toggleTag(option.name);
        });
        menu.append(item);
      }
      if (keyword && !state.tagLibrary.some((tag) => tag.name.toLowerCase() === normalized)) {
        const create = h("button", "wb-tag-create");
        create.type = "button";
        text(create, "＋");
        text(create, `创建「${keyword}」`, "wb-tag-create-label");
        text(create, "回车添加", "wb-tag-count");
        create.addEventListener("click", (event) => {
          event.preventDefault();
          addTag(keyword);
        });
        menu.append(create);
      }
    };
    const onOutside = (event) => {
      if (!wrap.contains(event.target))
        closeMenu();
    };
    const openMenu = () => {
      if (menuOpen)
        return;
      menuOpen = true;
      menu.classList.remove("wb-hidden");
      box.classList.add("is-open");
      input.setAttribute("aria-expanded", "true");
      const rect = box.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      menu.classList.toggle("wb-tag-menu-up", spaceBelow < 260 && rect.top > 260);
      document.addEventListener("mousedown", onOutside, true);
      renderMenu();
    };
    const closeMenu = () => {
      if (!menuOpen)
        return;
      menuOpen = false;
      menu.classList.add("wb-hidden");
      box.classList.remove("is-open");
      input.setAttribute("aria-expanded", "false");
      document.removeEventListener("mousedown", onOutside, true);
    };
    menu.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        input.focus();
      }
    });
    box.addEventListener("click", (event) => {
      if (event.target === box)
        input.focus();
    });
    input.addEventListener("focus", openMenu);
    input.addEventListener("input", () => {
      query = input.value;
      openMenu();
      renderMenu();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (query.trim())
          addTag(query);
        else
          closeMenu();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        input.blur();
      } else if (event.key === "Backspace" && !input.value && selected.length > 0) {
        event.preventDefault();
        removeTag(selected.length - 1);
      }
    });
    renderChips();
    return {
      getTags: () => [...selected],
      applyGlobalRenames: async () => {
        for (const rename of [...pendingRenames]) {
          try {
            await svc("POST", "/api/tags/rename", { body: { from: rename.from, to: rename.to } });
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (/标签不存在/.test(message))
              continue;
            throw error;
          }
        }
        pendingRenames = [];
      }
    };
  };
  var loadBackups = async () => {
    state.backups = await svc("GET", "/api/backups");
    render();
  };
  var paintBackupList = (list) => {
    clearNode2(list);
    if (state.backups.length === 0) {
      text(list, "暂无备份。", "wb-muted");
      return;
    }
    for (const backup of state.backups.slice(0, 14)) {
      const item = h("div", "wb-backup-item");
      text(item, `${backup.name}（${Math.max(1, Math.round(backup.size / 1024))} KB）`, "wb-backup-name");
      const ops = row(item, "wb-backup-ops");
      mountButton(ops, {
        label: "恢复",
        variant: "outline",
        size: "sm",
        onClick: () => {
          run(async () => {
            await svc("POST", "/api/backups/restore", { body: { name: backup.name } });
            toast("success", "备份已恢复，数据已回滚到该时间点");
            await refresh();
          });
        }
      });
      confirmButton(ops, {
        label: "删除",
        confirmLabel: "再次点击确认",
        size: "sm",
        onConfirm: async () => {
          await svc("DELETE", `/api/backups/${encodeURIComponent(backup.name)}`);
          toast("info", "备份已删除");
          await loadBackups();
        }
      });
      list.append(item);
    }
  };
  var openTask = async (id) => {
    try {
      state.showNewTask = false;
      state.requestPreview = null;
      state.detail = await svc("GET", `/api/tasks/${encodeURIComponent(id)}`);
      state.editingDetail = false;
      state.completingDetail = false;
      state.focusDetail = true;
      render();
    } catch (error) {
      toast("error", describeServiceError(error));
    }
  };
  var createSessionForTask = async (task, target) => {
    const result = await host.startSession({
      providerId: "agent-workboard",
      id: task.task_key,
      title: task.title,
      url: attachUrlFor(task.requirement_url, task.requirement_doc_url, task.task_key),
      projectId: target.projectId,
      navigation: "preserve"
    });
    if (!result.sessionId) {
      throw new Error(result.failure === "bootstrap-failed" ? "创建会话失败：工作区初始化失败" : "创建会话失败：OpenChamber 未能建立会话");
    }
    const sessionId = result.sessionId;
    try {
      await svc("POST", `/api/tasks/${encodeURIComponent(task.id)}/sessions`, {
        body: { sessionId, title: null, directory: result.directory ?? target.directory }
      });
    } catch (error) {
      throw new Error(`会话 ${sessionId} 已创建，但关联失败：${describeServiceError(error)}`);
    }
    return sessionId;
  };
  var renderNewTaskForm = (parent) => {
    const form = h("div", "wb-new-task-form");
    parent.append(form);
    let title = "";
    let description = "";
    let project = state.newProjectPreset || state.directory || "";
    let tags = [];
    let priority = "normal";
    let requirementUrl = "";
    let requirementDocUrl = "";
    let blocker = "";
    let todo = "";
    const fields = row(form, "wb-form-grid wb-new-task-grid");
    const titleRoot = h("div", "wb-grow");
    fields.append(titleRoot);
    mountTextField(titleRoot, {
      label: "标题",
      value: "",
      placeholder: "要做什么？",
      onChange: (value) => {
        title = value;
      }
    });
    const priorityRoot = h("div");
    fields.append(priorityRoot);
    const prioritySelect = mountSelect(priorityRoot, {
      label: "优先级",
      value: "normal",
      options: Object.entries(PRIORITY_LABELS).map(([id, label]) => ({ id, label })),
      onChange: (id) => {
        priority = id;
        prioritySelect.update({ value: id });
      }
    });
    const descRoot = h("div", "wb-form-wide");
    fields.append(descRoot);
    mountTextField(descRoot, {
      label: "描述 / 验收标准",
      value: "",
      multiline: true,
      rows: 3,
      placeholder: "背景、要求、完成标准…",
      onChange: (value) => {
        description = value;
      }
    });
    const projectRoot = h("div");
    fields.append(projectRoot);
    mountTextField(projectRoot, {
      label: "项目（目录）",
      value: project,
      placeholder: "D:/Project/…",
      onChange: (value) => {
        project = value;
      }
    });
    const tagsRoot = h("div");
    fields.append(tagsRoot);
    const tagEditor = mountTagEditor(tagsRoot, { value: [], onChange: (value) => {
      tags = value;
    } });
    const refPair = h("div", "wb-ref-pair");
    fields.append(refPair);
    const requirementRoot = h("div");
    refPair.append(requirementRoot);
    mountTextField(requirementRoot, {
      label: "需求地址",
      value: "",
      placeholder: "https://… 或 REQ-123",
      onChange: (value) => {
        requirementUrl = value;
      }
    });
    const requirementDocRoot = h("div");
    refPair.append(requirementDocRoot);
    mountTextField(requirementDocRoot, {
      label: "需求文档地址",
      value: "",
      placeholder: "https://… 或 D:/docs/…",
      onChange: (value) => {
        requirementDocUrl = value;
      }
    });
    const blockerRoot = h("div", "wb-form-wide");
    fields.append(blockerRoot);
    mountTextField(blockerRoot, {
      label: "阻塞点",
      value: "",
      multiline: true,
      rows: 2,
      placeholder: "当前卡在哪里？需要谁提供什么？",
      onChange: (value) => {
        blocker = value;
      }
    });
    const todoRoot = h("div", "wb-form-wide");
    fields.append(todoRoot);
    mountTextField(todoRoot, {
      label: "待办",
      value: "",
      multiline: true,
      rows: 2,
      placeholder: "接下来要做什么？可一行一条。",
      onChange: (value) => {
        todo = value;
      }
    });
    const actions = h("div", "wb-form-actions");
    fields.append(actions);
    mountButton(actions, {
      label: "创建任务",
      onClick: () => {
        run(async () => {
          if (!title.trim())
            throw new Error("请填写任务标题");
          await tagEditor.applyGlobalRenames();
          await svc("POST", "/api/tasks", {
            body: {
              title,
              description,
              project: project || null,
              priority,
              tags,
              requirement_url: requirementUrl || undefined,
              requirement_doc_url: requirementDocUrl || undefined,
              blocker: blocker || undefined,
              todo: todo || undefined
            }
          });
          title = "";
          description = "";
          tags = [];
          requirementUrl = "";
          requirementDocUrl = "";
          blocker = "";
          todo = "";
          state.showNewTask = false;
          toast("success", "任务已创建");
          await refresh();
        });
      }
    });
    mountButton(actions, {
      label: "取消",
      variant: "outline",
      onClick: closeNewTask
    });
  };
  var openNewTask = () => {
    state.showNewTask = true;
    state.focusNewTask = true;
    render();
  };
  var closeNewTask = () => {
    if (!state.showNewTask)
      return;
    state.showNewTask = false;
    render();
    requestAnimationFrame(() => {
      document.querySelector(".wb-topbar-end .oc-sdk-btn")?.focus();
    });
  };
  var renderNewTaskModal = () => {
    if (!state.showNewTask) {
      clearNode2(newTaskRoot);
      return;
    }
    if (newTaskRoot.childElementCount > 0)
      return;
    const backdrop = h("div", "wb-modal-backdrop");
    const modal = h("div", "wb-modal");
    modal.tabIndex = -1;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "新建任务");
    const head = h("div", "wb-modal-head");
    text(head, "新建任务", "wb-modal-title");
    const close = h("button", "wb-icon-btn wb-modal-close");
    close.type = "button";
    close.title = "关闭";
    close.setAttribute("aria-label", "关闭新建任务");
    close.innerHTML = CLOSE_SVG;
    close.addEventListener("click", closeNewTask);
    head.append(close);
    const body = h("div", "wb-modal-body");
    modal.append(head, body);
    backdrop.append(modal);
    backdrop.addEventListener("mousedown", (event) => {
      if (event.target === backdrop)
        closeNewTask();
    });
    newTaskRoot.append(backdrop);
    renderNewTaskForm(body);
    if (state.focusNewTask) {
      state.focusNewTask = false;
      requestAnimationFrame(() => {
        modal.querySelector("input")?.focus();
      });
    }
  };
  var renderTaskDetail = (container) => {
    const detail = state.detail;
    if (!detail) {
      renderBoard();
      return;
    }
    const task = detail.task;
    const layout = h("div", `wb-detail-layout${state.editingDetail ? " is-editing" : ""}`);
    container.append(layout);
    if (state.editingDetail) {
      renderTaskEdit(layout, detail);
      return;
    }
    const main = h("div", "wb-detail-main");
    const aside = h("aside", "wb-detail-aside");
    layout.append(main, aside);
    text(main, task.title, "wb-detail-title");
    if (task.description) {
      const desc = h("div", "wb-detail-desc wb-md");
      renderMarkdown(desc, task.description);
      main.append(desc);
    } else {
      text(main, "暂无描述", "wb-muted wb-detail-empty");
    }
    if (state.completingDetail) {
      const completeCard = card(main, "提交完成报告", "wb-complete-card");
      text(completeCard, "提交后任务进入「待审核」，在顶栏「待审核」中批准后才会标记为已完成。", "wb-muted wb-complete-hint");
      let summary = "";
      const summaryRoot = h("div", "wb-complete-form");
      completeCard.append(summaryRoot);
      mountTextField(summaryRoot, {
        label: "完成摘要",
        value: "",
        multiline: true,
        rows: 3,
        placeholder: "做了什么、结果如何、有什么遗留…",
        onChange: (value) => {
          summary = value;
        }
      });
      const ops = row(completeCard, "wb-form-actions");
      mountButton(ops, {
        label: "提交",
        onClick: () => {
          run(async () => {
            if (!summary.trim())
              throw new Error("请填写完成摘要");
            await svc("POST", `/api/tasks/${encodeURIComponent(task.id)}/completion`, {
              body: { summary, expected_version: task.version }
            });
            state.completingDetail = false;
            toast("success", "已提交，等待你在「待审核」中批准");
            await refresh({ silent: true });
          });
        }
      });
      mountButton(ops, {
        label: "取消",
        variant: "outline",
        onClick: () => {
          state.completingDetail = false;
          render();
        }
      });
    }
    const linkRow = h("div", "wb-detail-links");
    const addLink = (label, raw) => {
      const value = (raw ?? "").trim();
      if (!value)
        return;
      const item = h("span", "wb-detail-link-item");
      text(item, label, "wb-detail-link-label");
      if (/^https?:\/\//i.test(value)) {
        const anchor = h("a", "wb-detail-link");
        anchor.textContent = value.length > 64 ? `${value.slice(0, 64)}…` : value;
        anchor.href = value;
        anchor.title = value;
        anchor.target = "_blank";
        anchor.rel = "noreferrer";
        anchor.addEventListener("click", (event) => {
          event.preventDefault();
          host.openUrl(value).catch((error) => toast("error", describeServiceError(error)));
        });
        item.append(anchor);
      } else {
        const span = text(item, value, "wb-detail-link-path");
        span.title = value;
      }
      linkRow.append(item);
    };
    addLink("需求", task.requirement_url);
    addLink("文档", task.requirement_doc_url);
    if (linkRow.childElementCount > 0)
      main.append(linkRow);
    if (task.blocker) {
      const callout = h("div", "wb-detail-blocker");
      const labelEl = h("b");
      labelEl.textContent = "阻塞点";
      callout.append(labelEl, document.createTextNode(task.blocker));
      main.append(callout);
    }
    if (task.todo) {
      const callout = h("div", "wb-detail-todo");
      const labelEl = h("b");
      labelEl.textContent = "待办";
      callout.append(labelEl, document.createTextNode(task.todo));
      main.append(callout);
    }
    const sessionCount = detail.sessions.length;
    const sessionsCard = section(main, `关联会话（${sessionCount}）`);
    const sessionHead = sessionsCard.querySelector(".wb-section-head");
    const sessionAction = h("div", "wb-section-action");
    const createTarget = state.projectsLoaded ? resolveProjectTarget(task.project, state.directory, state.projects) : null;
    const createWrap = h("div");
    createWrap.title = createTarget?.kind === "ok" ? "在任务所属项目新建空白会话" : createTarget?.kind === "project-not-open" ? `任务所属项目未在 OpenChamber 中打开：${createTarget.project}` : "需要先在 OpenChamber 打开项目，才能新建会话";
    sessionAction.append(createWrap);
    let creatingSession = false;
    const createButton = mountButton(createWrap, {
      label: "新建会话",
      variant: "outline",
      size: "xs",
      disabled: state.projectsLoaded && createTarget?.kind !== "ok",
      onClick: () => {
        if (creatingSession)
          return;
        if (!state.projectsLoaded || createTarget?.kind !== "ok") {
          toast("error", createWrap.title || "无法新建会话");
          return;
        }
        const target = createTarget;
        creatingSession = true;
        createButton.update({ loading: true, disabled: true });
        (async () => {
          try {
            const sessionId = await createSessionForTask(task, target);
            toast("success", "会话已创建并关联");
            await openTask(task.id);
            try {
              await host.openSession(sessionId);
            } catch (error) {
              toast("error", `会话已关联，但打开失败：${describeServiceError(error)}`);
            }
          } catch (error) {
            toast("error", describeServiceError(error));
          } finally {
            creatingSession = false;
            createButton.update({ loading: false, disabled: createTarget?.kind !== "ok" });
          }
        })();
      }
    });
    mountButton(sessionAction, {
      label: "关联会话",
      variant: "outline",
      size: "xs",
      onClick: openSessionPicker
    });
    sessionHead?.append(sessionAction);
    if (sessionCount === 0) {
      text(sessionsCard, "暂无关联会话。Agent 处理任务时自动关联，也可手动添加。", "wb-muted");
    } else {
      const list = h("div", "wb-session-list");
      for (const s of detail.sessions) {
        const item = h("div", "wb-session-item");
        const line = h("div", "wb-session-line");
        const titleEl = text(line, s.session_title ?? "未命名会话", "wb-session-title");
        titleEl.title = s.session_id;
        const state = h("span", `wb-session-state wb-session-state-${s.state}`);
        state.append(h("i", "wb-session-dot"));
        state.append(document.createTextNode(s.state === "active" ? "活跃" : s.state === "unlinked" ? "已解除" : "已失效"));
        line.append(state);
        if (s.last_seen_at) {
          const timeEl = text(line, `· ${fmtTime(s.last_seen_at)}`, "wb-time");
          timeEl.title = `最近活跃 ${fmtTime(s.last_seen_at)}`;
        }
        const ops = h("div", "wb-session-ops");
        if (s.session_id.startsWith("ses_")) {
          mountButton(ops, { label: "打开会话", variant: "outline", size: "xs", onClick: () => {
            host.openSession(s.session_id).catch((error) => toast("error", describeServiceError(error)));
          } });
        }
        mountButton(ops, {
          label: "解除关联",
          variant: "outline",
          size: "xs",
          onClick: () => {
            run(async () => {
              await svc("DELETE", `/api/tasks/${encodeURIComponent(task.id)}/sessions/${encodeURIComponent(s.session_id)}`);
              toast("info", "已解除关联（记录保留）");
              await openTask(task.id);
            });
          }
        });
        line.append(ops);
        item.append(line);
        list.append(item);
      }
      sessionsCard.append(list);
    }
    if (detail.reports.length > 0) {
      const reportsCard = section(main, "完成报告");
      for (const report of detail.reports.slice(0, 5)) {
        const item = h("div", "wb-report-item");
        const line = h("div", "wb-session-line");
        text(line, report.status === "pending" ? "待审核" : report.status === "approved" ? "已批准" : "已拒绝", `wb-chip wb-chip-${report.status === "pending" ? "pending_review" : report.status === "approved" ? "completed" : "cancelled"}`);
        text(line, `提交于 ${fmtTime(report.created_at)}（当时状态：${STATUS_LABELS[report.status_before] ?? report.status_before}）`, "wb-time");
        const bodyEl = h("div", "wb-report-body wb-md");
        renderMarkdown(bodyEl, report.summary);
        item.append(line, bodyEl);
        if (report.decided_note)
          text(item, `审核备注：${report.decided_note}`, "wb-muted");
        reportsCard.append(item);
      }
    }
    const creator = task.created_by === "user" ? "用户" : task.created_by.startsWith("agent:") || task.created_by.startsWith("session:") ? "Agent" : task.created_by;
    const props = h("div", "wb-detail-props");
    const addProp = (label, build) => {
      const rowEl = h("div", "wb-detail-prop");
      text(rowEl, label, "wb-detail-prop-label");
      const value = h("div", "wb-detail-prop-value");
      build(value);
      rowEl.append(value);
      props.append(rowEl);
    };
    addProp("状态", (value) => statusBadge(value, task.status));
    const projectPath = task.project;
    if (projectPath) {
      addProp("项目", (value) => {
        const el = text(value, projectLabel(projectPath));
        el.title = projectPath;
      });
    }
    addProp("优先级", (value) => {
      value.append(priorityChip(task.priority));
    });
    addProp("进度", (value) => {
      progressInline(value, task.progress, task.status);
    });
    addProp("标签", (value) => {
      if (detail.tags.length === 0)
        text(value, "—", "wb-muted");
      else {
        for (const name of detail.tags) {
          const tagEl = text(value, name, "wb-board-tag");
          tagEl.title = name;
        }
      }
    });
    addProp("更新", (value) => {
      text(value, fmtTime(task.updated_at));
    });
    addProp("创建", (value) => {
      text(value, `${fmtTime(task.created_at)} · ${creator}`);
    });
    addProp("版本", (value) => {
      text(value, `v${task.version}`);
    });
    aside.append(props);
    const revBlock = h("div", "wb-detail-rail-section");
    const revHead = h("div", "wb-detail-rail-head");
    text(revHead, "版本历史", "wb-detail-rail-title");
    text(revHead, String(detail.revisions.length), "wb-detail-rail-count");
    revBlock.append(revHead);
    const revList = h("div", "wb-rev-list");
    const revisions = detail.revisions.slice(0, 20);
    for (const [index, rev] of revisions.entries()) {
      const item = h("div", `wb-rev-item${index >= 5 ? " wb-hidden" : ""}`);
      const actor = rev.created_by === "user" ? "" : rev.created_by.startsWith("agent:") || rev.created_by.startsWith("session:") ? "Agent" : rev.created_by;
      const reason = rev.reason === "用户修改任务" ? "编辑任务" : rev.reason ?? "";
      text(item, `v${rev.version}`, "wb-rev-version");
      text(item, reason, "wb-rev-reason");
      const timeEl = text(item, `${actor ? `${actor} · ` : ""}${fmtTime(rev.created_at)}`, "wb-time");
      timeEl.title = rev.created_by;
      revList.append(item);
    }
    revBlock.append(revList);
    if (revisions.length > 5) {
      const more = h("button", "wb-rev-more");
      more.type = "button";
      more.textContent = `查看全部 ${revisions.length} 条`;
      more.addEventListener("click", () => {
        for (const item of Array.from(revList.children))
          item.classList.remove("wb-hidden");
        more.remove();
      });
      revBlock.append(more);
    }
    aside.append(revBlock);
  };
  var renderTaskEdit = (parent, detail) => {
    const task = detail.task;
    const edit = card(parent, "编辑（保存需基于当前版本，并发冲突会提示）");
    let title = task.title;
    let description = task.description;
    let project = task.project ?? "";
    let tags = [...detail.tags];
    let priority = task.priority;
    let status = task.status;
    let progress = String(task.progress);
    let requirementUrl = task.requirement_url ?? "";
    let requirementDocUrl = task.requirement_doc_url ?? "";
    let blocker = task.blocker ?? "";
    let todo = task.todo ?? "";
    const fields = row(edit, "wb-form-grid wb-edit-grid");
    const titleRoot = h("div", "wb-grow");
    fields.append(titleRoot);
    mountTextField(titleRoot, { label: "标题", value: title, onChange: (value) => {
      title = value;
    } });
    const projectRoot = h("div");
    fields.append(projectRoot);
    mountTextField(projectRoot, { label: "项目", value: project, onChange: (value) => {
      project = value;
    } });
    const priorityRoot = h("div");
    fields.append(priorityRoot);
    const prioritySelect = mountSelect(priorityRoot, {
      label: "优先级",
      value: priority,
      options: Object.entries(PRIORITY_LABELS).map(([id, label]) => ({ id, label })),
      onChange: (id) => {
        priority = id;
        prioritySelect.update({ value: id });
      }
    });
    const descRoot = h("div", "wb-form-wide");
    fields.append(descRoot);
    mountTextField(descRoot, { label: "描述", value: description, multiline: true, rows: 3, onChange: (value) => {
      description = value;
    } });
    const statusRoot = h("div");
    fields.append(statusRoot);
    const statusSelect = mountSelect(statusRoot, {
      label: "状态",
      value: status,
      options: Object.entries(STATUS_LABELS).map(([id, label]) => ({
        id,
        label,
        hint: id === "completed" ? "只能通过完成报告审核进入" : id === "pending_review" ? "由完成报告自动进入" : undefined
      })),
      onChange: (id) => {
        status = id;
        statusSelect.update({ value: id });
      }
    });
    const progressRoot = h("div");
    fields.append(progressRoot);
    mountTextField(progressRoot, { label: "进度 %", value: progress, mono: true, onChange: (value) => {
      progress = value;
    } });
    const tagsRoot = h("div", "wb-form-span2");
    fields.append(tagsRoot);
    const tagEditor = mountTagEditor(tagsRoot, { value: tags, onChange: (value) => {
      tags = value;
    } });
    const refPair = h("div", "wb-ref-pair");
    fields.append(refPair);
    const requirementRoot = h("div");
    refPair.append(requirementRoot);
    mountTextField(requirementRoot, {
      label: "需求地址",
      value: requirementUrl,
      placeholder: "https://… 或 REQ-123",
      onChange: (value) => {
        requirementUrl = value;
      }
    });
    const requirementDocRoot = h("div");
    refPair.append(requirementDocRoot);
    mountTextField(requirementDocRoot, {
      label: "需求文档地址",
      value: requirementDocUrl,
      placeholder: "https://… 或 D:/docs/…",
      onChange: (value) => {
        requirementDocUrl = value;
      }
    });
    const blockerRoot = h("div", "wb-form-wide");
    fields.append(blockerRoot);
    mountTextField(blockerRoot, {
      label: "阻塞点",
      value: blocker,
      multiline: true,
      rows: 2,
      placeholder: "当前卡在哪里？需要谁提供什么？",
      onChange: (value) => {
        blocker = value;
      }
    });
    const todoRoot = h("div", "wb-form-wide");
    fields.append(todoRoot);
    mountTextField(todoRoot, {
      label: "待办",
      value: todo,
      multiline: true,
      rows: 2,
      placeholder: "接下来要做什么？可一行一条。",
      onChange: (value) => {
        todo = value;
      }
    });
    const actions = row(edit, "wb-form-actions");
    mountButton(actions, {
      label: "取消",
      variant: "outline",
      onClick: () => {
        state.editingDetail = false;
        render();
      }
    });
    mountButton(actions, {
      label: "保存",
      onClick: () => {
        run(async () => {
          const statusChanged = status !== task.status;
          if (statusChanged && (status === "completed" || status === "pending_review")) {
            throw new Error(status === "completed" ? "已完成状态只能通过批准完成报告设置" : "待审核状态由完成报告自动进入");
          }
          await svc("PATCH", `/api/tasks/${encodeURIComponent(task.id)}`, {
            body: {
              expected_version: task.version,
              title,
              description,
              project: project || null,
              priority,
              status: statusChanged ? status : undefined,
              progress: Number(progress) || 0,
              tags,
              requirement_url: requirementUrl.trim() || null,
              requirement_doc_url: requirementDocUrl.trim() || null,
              blocker: blocker.trim() || null,
              todo: todo.trim() || null
            }
          });
          await tagEditor.applyGlobalRenames();
          toast("success", "已保存（新版本已记录）");
          await openTask(task.id);
          await svc("GET", "/api/tags").then((data) => {
            state.tagLibrary = data;
          }).catch(() => {
            return;
          });
          await svc("GET", "/api/overview").then((data) => {
            state.overview = data;
          }).catch(() => {
            return;
          });
        });
      }
    });
    const danger = h("span", "wb-form-danger");
    actions.append(danger);
    mountButton(danger, {
      label: "删除",
      variant: "outline",
      onClick: () => {
        run(async () => {
          await svc("DELETE", `/api/tasks/${encodeURIComponent(task.id)}`);
          toast("info", "任务已移入回收站");
          state.detail = null;
          await refresh();
        });
      }
    });
  };
  var pickerView = { query: "", showArchived: false };
  var sessionSub = null;
  var pickerGen = 0;
  var pickerBusy = false;
  var resetSessionPickerSub = () => {
    if (!sessionSub)
      return;
    sessionSub();
    sessionSub = null;
  };
  var closeSessionPicker = () => {
    if (!state.sessionPickerOpen)
      return;
    state.sessionPickerOpen = false;
    pickerGen += 1;
    pickerBusy = false;
    resetSessionPickerSub();
    clearNode2(sessionPickerRoot);
    modalRoot.removeAttribute("inert");
    render();
    modalRoot.querySelector(".wb-section-action button")?.focus();
  };
  var openSessionPicker = () => {
    if (!state.detail)
      return;
    pickerView = { query: "", showArchived: false };
    state.sessionPickerOpen = true;
    pickerGen += 1;
    pickerBusy = false;
    render();
  };
  var fmtSessionUpdated = (ms) => {
    if (!Number.isFinite(ms))
      return "—";
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? "—" : fmtCardTime(date.toISOString());
  };
  var renderSessionPicker = () => {
    if (!state.sessionPickerOpen) {
      modalRoot.removeAttribute("inert");
      if (sessionPickerRoot.childElementCount > 0)
        clearNode2(sessionPickerRoot);
      return;
    }
    if (sessionPickerRoot.childElementCount > 0)
      return;
    const detail = state.detail;
    if (!detail) {
      state.sessionPickerOpen = false;
      resetSessionPickerSub();
      clearNode2(sessionPickerRoot);
      modalRoot.removeAttribute("inert");
      return;
    }
    const gen = pickerGen;
    const task = detail.task;
    const linkedIds = new Set(detail.sessions.filter((s) => s.state === "active").map((s) => s.session_id));
    const target = state.projectsLoaded ? resolveProjectTarget(task.project, state.directory, state.projects) : null;
    const backdrop = h("div", "wb-modal-backdrop");
    const modal = h("div", "wb-modal wb-session-picker");
    modal.tabIndex = -1;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "关联会话");
    const head = h("div", "wb-modal-head");
    text(head, "关联会话", "wb-modal-title");
    const close = h("button", "wb-icon-btn wb-modal-close");
    close.type = "button";
    close.title = "关闭";
    close.setAttribute("aria-label", "关闭关联会话");
    close.innerHTML = CLOSE_SVG;
    close.addEventListener("click", closeSessionPicker);
    head.append(close);
    const body = h("div", "wb-modal-body wb-session-picker-body");
    modal.append(head, body);
    backdrop.append(modal);
    backdrop.addEventListener("mousedown", (event) => {
      if (event.target === backdrop)
        closeSessionPicker();
    });
    sessionPickerRoot.append(backdrop);
    modalRoot.setAttribute("inert", "");
    const searchRoot = h("div", "wb-pick-search");
    body.append(searchRoot);
    mountSearchField(searchRoot, {
      value: pickerView.query,
      placeholder: "搜索会话…",
      autofocus: true,
      onChange: (value) => {
        pickerView.query = value;
        paint();
      }
    });
    const list = h("div", "wb-pick-list");
    body.append(list);
    const archivedRoot = h("div", "wb-pick-archived");
    body.append(archivedRoot);
    mountCheckbox(archivedRoot, {
      label: "显示已归档",
      checked: pickerView.showArchived,
      onChange: (checked) => {
        pickerView.showArchived = checked;
        paint();
      }
    });
    const actions = row(body, "wb-pick-actions");
    const hint = text(actions, "", "wb-muted wb-grow");
    const setPickerBusy = (value) => {
      list.toggleAttribute("inert", value);
      list.setAttribute("aria-busy", value ? "true" : "false");
    };
    const manual = h("details", "wb-pick-manual");
    const manualSummary = h("summary");
    manualSummary.textContent = "手动填写 Session ID";
    manual.append(manualSummary);
    const manualBody = row(manual, "wb-pick-manual-body");
    let manualId = "";
    const manualField = h("div", "wb-grow");
    manualBody.append(manualField);
    mountTextField(manualField, {
      label: "Session ID",
      value: "",
      placeholder: "ses_…",
      mono: true,
      onChange: (value) => {
        manualId = value;
      }
    });
    mountButton(manualBody, {
      label: "关联会话",
      variant: "outline",
      size: "sm",
      onClick: () => {
        run(async () => {
          if (pickerBusy)
            return;
          const sessionId = manualId.trim();
          if (!sessionId)
            throw new Error("请填写 Session ID");
          pickerBusy = true;
          setPickerBusy(true);
          try {
            await svc("POST", `/api/tasks/${encodeURIComponent(task.id)}/sessions`, { body: { sessionId } });
          } finally {
            if (gen === pickerGen) {
              pickerBusy = false;
              setPickerBusy(false);
            }
          }
          toast("success", "会话已关联");
          closeSessionPicker();
          await openTask(task.id);
        });
      }
    });
    body.append(manual);
    let snapshotSessions = null;
    const linkSession = async (record) => {
      if (pickerBusy)
        return;
      pickerBusy = true;
      setPickerBusy(true);
      try {
        await svc("POST", `/api/tasks/${encodeURIComponent(task.id)}/sessions`, {
          body: {
            sessionId: record.id,
            title: record.title || null,
            directory: record.directory
          }
        });
        toast("success", "会话已关联");
        closeSessionPicker();
        await openTask(task.id);
      } catch (error) {
        toast("error", describeServiceError(error));
      } finally {
        if (gen === pickerGen) {
          pickerBusy = false;
          setPickerBusy(false);
        }
      }
    };
    const paintEmpty = (message) => {
      clearNode2(list);
      text(list, message, "wb-pick-empty");
    };
    const paint = () => {
      if (gen !== pickerGen || !state.sessionPickerOpen)
        return;
      clearNode2(list);
      if (!state.projectsLoaded || !target) {
        paintEmpty("正在加载项目…");
        return;
      }
      if (state.projectsFailed) {
        paintEmpty("无法读取项目列表，请检查 OpenChamber 连接后重试。");
        return;
      }
      if (target.kind === "project-not-open") {
        paintEmpty(`任务所属项目未在 OpenChamber 中打开。请先打开 ${target.project}，再关联会话。`);
        return;
      }
      if (target.kind === "no-project") {
        paintEmpty("任务未设置项目，且当前没有打开的项目，无法列出会话。可在下方手动填写 Session ID。");
        return;
      }
      if (!snapshotSessions) {
        paintEmpty("正在加载会话…");
        return;
      }
      const rows = pickableSessions(snapshotSessions, {
        query: pickerView.query,
        showArchived: pickerView.showArchived,
        linkedIds
      });
      if (rows.length === 0) {
        paintEmpty(pickerView.query.trim() ? "没有匹配的会话。" : "没有可关联的会话。");
        return;
      }
      for (const { record, linked } of rows) {
        const item = h("button", "wb-pick-item");
        item.type = "button";
        if (linked) {
          item.disabled = true;
        } else {
          item.addEventListener("click", () => {
            linkSession(record);
          });
        }
        const line = h("div", "wb-pick-line");
        const titleEl = text(line, sessionTitle(record.title), "wb-pick-title");
        titleEl.title = record.title.trim() ? `${record.title}（${record.id}）` : record.id;
        const busyActivity = record.activity === "running" || record.activity === "retrying" || record.activity === "waiting-permission" || record.activity === "waiting-question";
        text(line, ACTIVITY_LABELS[record.activity] ?? record.activity, `wb-chip ${busyActivity ? "wb-chip-active" : "wb-chip-unlinked"}`);
        if (linked)
          text(line, "已关联", "wb-chip wb-chip-unlinked");
        text(line, fmtSessionUpdated(record.updatedAt), "wb-time");
        item.append(line);
        const meta = h("div", "wb-pick-meta");
        if (record.worktree?.branch)
          text(meta, record.worktree.branch, "wb-pick-branch");
        if (record.directory) {
          const dirEl = text(meta, projectLabel(record.directory), "wb-muted");
          dirEl.title = record.directory;
        }
        if (meta.childElementCount > 0)
          item.append(meta);
        list.append(item);
      }
    };
    hint.textContent = target?.kind === "ok" ? `项目：${projectLabel(target.directory)}` : "";
    paint();
    if (target?.kind === "ok") {
      host.onSessions(target.projectId, (snapshot) => {
        if (gen !== pickerGen || !state.sessionPickerOpen)
          return;
        if (snapshot.state === "ready") {
          snapshotSessions = snapshot.sessions;
          paint();
        } else if (snapshot.state === "error") {
          paintEmpty("无法读取会话列表，请检查 OpenChamber 连接后重试。");
        }
      }).then((unsubscribe) => {
        if (gen !== pickerGen || !state.sessionPickerOpen) {
          unsubscribe();
          return;
        }
        sessionSub?.();
        sessionSub = unsubscribe;
      }).catch((error) => {
        if (gen === pickerGen && state.sessionPickerOpen)
          paintEmpty(describeServiceError(error));
      });
    }
  };
  var closeDetail = () => {
    if (!state.detail)
      return;
    state.sessionPickerOpen = false;
    pickerGen += 1;
    pickerBusy = false;
    resetSessionPickerSub();
    clearNode2(sessionPickerRoot);
    modalRoot.removeAttribute("inert");
    state.detail = null;
    state.editingDetail = false;
    state.completingDetail = false;
    render();
    refresh({ silent: true });
  };
  var renderDetailModal = () => {
    clearNode2(modalRoot);
    if (!state.detail)
      return;
    const backdrop = h("div", "wb-modal-backdrop");
    const modal = h("div", "wb-modal");
    modal.tabIndex = -1;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "任务详情");
    const head = h("div", "wb-modal-head");
    text(head, state.editingDetail ? "编辑任务" : "任务详情", "wb-modal-title");
    const headActions = h("div", "wb-modal-head-actions");
    if (!state.editingDetail && !state.completingDetail && state.detail.task.status !== "completed" && state.detail.task.status !== "pending_review") {
      mountButton(headActions, {
        label: "提交完成",
        variant: "outline",
        size: "sm",
        onClick: () => {
          state.completingDetail = true;
          render();
        }
      });
    }
    if (!state.editingDetail && !state.completingDetail) {
      mountButton(headActions, {
        label: "编辑",
        variant: "outline",
        size: "sm",
        onClick: () => {
          state.editingDetail = true;
          render();
        }
      });
    }
    const close = h("button", "wb-icon-btn wb-modal-close");
    close.type = "button";
    close.title = "关闭";
    close.setAttribute("aria-label", "关闭任务详情");
    close.innerHTML = CLOSE_SVG;
    close.addEventListener("click", closeDetail);
    headActions.append(close);
    head.append(headActions);
    const body = h("div", "wb-modal-body wb-modal-body-detail");
    modal.append(head, body);
    backdrop.append(modal);
    backdrop.addEventListener("mousedown", (event) => {
      if (event.target === backdrop)
        closeDetail();
    });
    modalRoot.append(backdrop);
    renderTaskDetail(body);
    if (state.focusDetail) {
      state.focusDetail = false;
      requestAnimationFrame(() => modal.focus());
    }
  };
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.key !== "Escape")
      return;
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
  window.addEventListener("resize", syncBarHeight);
  var REQUEST_FIELD_LABELS = {
    title: "标题",
    description: "描述",
    project: "项目",
    priority: "优先级",
    status: "状态",
    tags: "标签",
    requirement_url: "需求地址",
    requirement_doc_url: "需求文档地址",
    blocker: "阻塞点",
    todo: "待办"
  };
  var matchesQuery = (...values) => {
    if (!state.query)
      return true;
    const q = state.query.toLowerCase();
    return values.some((value) => String(value ?? "").toLowerCase().includes(q));
  };
  var taskMatchesFilters = (task) => {
    if (state.projectFilter && projectKey(task.project ?? "") !== projectKey(state.projectFilter))
      return false;
    if (state.priorityFilter !== "all" && task.priority !== state.priorityFilter)
      return false;
    if (state.tagFilter && !(task.tags ?? []).includes(state.tagFilter))
      return false;
    return matchesQuery(task.task_key, task.title, task.description, task.project, task.requirement_url, task.requirement_doc_url, task.blocker, task.todo, ...task.tags ?? []);
  };
  var requestPayloadOf = (request) => {
    try {
      return JSON.parse(request.payload);
    } catch {
      return {};
    }
  };
  var requestChangesOf = (payload) => payload.changes && typeof payload.changes === "object" ? payload.changes : {};
  var taskCard = (task) => {
    const cardEl = h("div", "wb-board-card");
    cardEl.draggable = true;
    cardEl.dataset.taskId = task.id;
    cardEl.dataset.version = String(task.version);
    cardEl.dataset.status = task.status;
    cardEl.title = task.title;
    const titleEl = h("div", "wb-board-title");
    titleEl.textContent = task.title;
    cardEl.append(titleEl);
    const meta = h("div", "wb-card-meta");
    meta.append(priorityChip(task.priority));
    if (task.progress > 0 && task.progress < 100)
      progressInline(meta, task.progress, task.status);
    const tags = task.tags ?? [];
    for (const name of tags.slice(0, 2)) {
      const tagEl = text(meta, name, "wb-board-tag");
      tagEl.title = name;
    }
    if (tags.length > 2)
      text(meta, `+${tags.length - 2}`, "wb-board-tag wb-board-tag-more");
    const sessionCount = task.session_count ?? 0;
    if (sessionCount > 0) {
      const sessions = h("span", "wb-card-sessions");
      sessions.title = `${sessionCount} 个活跃会话`;
      sessions.innerHTML = CHAT_SVG;
      text(sessions, String(sessionCount));
      meta.append(sessions);
    }
    if (meta.childElementCount > 0)
      cardEl.append(meta);
    if (task.status === "blocked" && task.blocker) {
      const blockerEl = text(cardEl, task.blocker, "wb-board-blocker");
      blockerEl.title = task.blocker;
    }
    bindClickable(cardEl, `打开任务 ${task.task_key} ${task.title}`, () => {
      openTask(task.id);
    });
    cardEl.addEventListener("dragstart", (event) => {
      const drag = event;
      drag.dataTransfer?.setData("text/workboard-task", task.id);
      drag.dataTransfer?.setData("text/workboard-version", String(task.version));
    });
    cardEl.addEventListener("dragend", () => {
      document.querySelectorAll(".wb-lane.drop-target").forEach((el) => el.classList.remove("drop-target"));
    });
    return cardEl;
  };
  var reviewCardHead = (kind, createdAt) => {
    const cardEl = h("div", "wb-review-card");
    const top = h("div", "wb-review-top");
    text(top, kind, "wb-review-tag");
    text(top, fmtCardTime(createdAt), "wb-review-time");
    cardEl.append(top);
    const titleRow = h("div", "wb-review-title-row");
    cardEl.append(titleRow);
    return { cardEl, titleRow };
  };
  var decideRequest = (request, decision) => {
    run(async () => {
      await svc("POST", `/api/requests/${encodeURIComponent(request.id)}/decision`, { body: { decision } });
      toast(decision === "approved" ? "success" : "info", decision === "approved" ? "已批准并应用" : "已拒绝");
      await refresh({ silent: true });
    });
  };
  var requestCard = (request) => {
    const payload = requestPayloadOf(request);
    const changes = requestChangesOf(payload);
    const kind = request.kind === "create" ? "Agent 申请 · 创建" : "Agent 申请 · 修改";
    const { cardEl, titleRow } = reviewCardHead(kind, request.created_at);
    const title = request.kind === "create" ? String(payload.title ?? "未命名任务") : request.task_title ?? `修改 ${request.task_key ?? ""}`;
    const taskId = request.task_id;
    const openDetail = taskId ? () => {
      openTask(taskId);
    } : () => {
      openRequestPreview(request);
    };
    const openLabel = taskId ? `打开任务 ${request.task_key ?? ""} ${request.task_title ?? title}` : `查看申请 ${title}`;
    const titleEl = text(titleRow, title, "wb-review-title wb-review-link");
    bindClickable(titleEl, openLabel, openDetail);
    const open = h("button", "wb-review-open");
    open.type = "button";
    open.title = taskId ? "打开任务详情" : "查看申请详情";
    open.setAttribute("aria-label", openLabel);
    open.innerHTML = OPEN_SVG;
    open.addEventListener("click", openDetail);
    titleRow.append(open);
    const copyParts = [];
    if (request.kind === "create") {
      if (payload.description)
        copyParts.push(String(payload.description));
      if (payload.project)
        copyParts.push(`项目：${projectLabel(String(payload.project))}`);
      if (payload.requirement_url)
        copyParts.push(`需求：${String(payload.requirement_url)}`);
      if (payload.requirement_doc_url)
        copyParts.push(`需求文档：${String(payload.requirement_doc_url)}`);
      if (payload.blocker)
        copyParts.push(`阻塞点：${String(payload.blocker)}`);
      if (payload.todo)
        copyParts.push(`待办：${String(payload.todo)}`);
    } else {
      for (const [key, value] of Object.entries(changes)) {
        const label = REQUEST_FIELD_LABELS[key] ?? key;
        const labels = key === "status" ? STATUS_LABELS : PRIORITY_LABELS;
        const shown = key === "tags" ? Array.isArray(value) ? value.join("、") : String(value) : typeof value === "string" ? labels[value] ?? value : JSON.stringify(value);
        copyParts.push(`${label} → ${shown}`);
      }
    }
    if (request.reason)
      copyParts.push(`理由：${request.reason}`);
    if (copyParts.length > 0) {
      const copy = h("div", "wb-review-copy");
      copy.textContent = copyParts.join(" · ");
      cardEl.append(copy);
    }
    const ops = h("div", "wb-review-ops");
    mountButton(ops, {
      label: "批准",
      variant: "outline",
      size: "sm",
      onClick: () => decideRequest(request, "approved")
    });
    mountButton(ops, {
      label: "拒绝",
      variant: "outline",
      size: "sm",
      onClick: () => decideRequest(request, "rejected")
    });
    cardEl.append(ops);
    return cardEl;
  };
  var reportCard = (report) => {
    const task = state.tasks.find((row) => row.id === report.task_id);
    const title = task?.title ?? report.task_title ?? "任务不可用";
    const { cardEl, titleRow } = reviewCardHead("完成报告", report.created_at);
    if (task) {
      const titleEl = text(titleRow, title, "wb-review-title wb-review-link");
      bindClickable(titleEl, `打开任务 ${report.task_key ?? ""} ${title}`, () => {
        openTask(report.task_id);
      });
      const open = h("button", "wb-review-open");
      open.type = "button";
      open.title = "打开任务详情";
      open.setAttribute("aria-label", `打开任务 ${report.task_key ?? ""} ${title}`);
      open.innerHTML = OPEN_SVG;
      open.addEventListener("click", () => {
        openTask(report.task_id);
      });
      titleRow.append(open);
    } else {
      text(titleRow, title, "wb-review-title");
    }
    const copy = h("div", "wb-review-copy");
    copy.textContent = report.summary.length > 160 ? `${report.summary.slice(0, 160)}…` : report.summary;
    cardEl.append(copy);
    const ops = h("div", "wb-review-ops");
    confirmButton(ops, {
      label: "批准",
      confirmLabel: "再次点击确认",
      variant: "outline",
      size: "sm",
      onConfirm: async () => {
        await svc("POST", `/api/reports/${encodeURIComponent(report.id)}/decision`, { body: { decision: "approved" } });
        toast("success", "已批准：任务标记为已完成");
        await refresh({ silent: true });
      }
    });
    mountButton(ops, {
      label: "拒绝",
      variant: "outline",
      size: "sm",
      onClick: () => {
        run(async () => {
          await svc("POST", `/api/reports/${encodeURIComponent(report.id)}/decision`, { body: { decision: "rejected" } });
          toast("info", "已拒绝：任务回到原状态");
          await refresh({ silent: true });
        });
      }
    });
    cardEl.append(ops);
    return cardEl;
  };
  var openRequestPreview = (request) => {
    state.detail = null;
    state.editingDetail = false;
    state.showNewTask = false;
    state.requestPreview = request;
    state.focusRequest = true;
    render();
  };
  var closeRequestPreview = () => {
    if (!state.requestPreview)
      return;
    state.requestPreview = null;
    render();
    requestAnimationFrame(() => {
      document.querySelector(".wb-review-open")?.focus();
    });
  };
  var requestPreviewId = "";
  var renderRequestPreviewModal = () => {
    if (!state.requestPreview) {
      clearNode2(requestRoot);
      requestPreviewId = "";
      return;
    }
    const request = state.requestPreview;
    if (!pendingReviews().requests.some((item) => item.id === request.id)) {
      state.requestPreview = null;
      clearNode2(requestRoot);
      requestPreviewId = "";
      return;
    }
    if (requestPreviewId === request.id && requestRoot.childElementCount > 0)
      return;
    requestPreviewId = request.id;
    const payload = requestPayloadOf(request);
    const isCreate = request.kind === "create";
    const title = isCreate ? String(payload.title ?? "未命名任务") : request.task_title ?? `修改 ${request.task_key ?? ""}`;
    const backdrop = h("div", "wb-modal-backdrop");
    const modal = h("div", "wb-modal");
    modal.tabIndex = -1;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", "申请详情");
    const head = h("div", "wb-modal-head");
    text(head, isCreate ? "申请详情 · 创建任务" : "申请详情 · 修改任务", "wb-modal-title");
    const close = h("button", "wb-icon-btn wb-modal-close");
    close.type = "button";
    close.title = "关闭";
    close.setAttribute("aria-label", "关闭申请详情");
    close.innerHTML = CLOSE_SVG;
    close.addEventListener("click", closeRequestPreview);
    head.append(close);
    const body = h("div", "wb-modal-body");
    modal.append(head, body);
    backdrop.append(modal);
    backdrop.addEventListener("mousedown", (event) => {
      if (event.target === backdrop)
        closeRequestPreview();
    });
    requestRoot.append(backdrop);
    const headCard = card(body);
    const headRow = row(headCard, "wb-detail-head");
    text(headRow, title, "wb-task-title");
    mountBadge(headRow, { label: "待审核", tone: "warning" });
    const facts = row(headCard, "wb-detail-facts");
    const addFact = (label, value) => {
      if (facts.childElementCount > 0)
        text(facts, "·", "wb-detail-sep");
      text(facts, `${label}：${value}`, "wb-detail-fact");
    };
    addFact("提交人", request.requested_by);
    addFact("提交于", fmtTime(request.created_at));
    if (payload.project)
      addFact("项目", projectLabel(String(payload.project)));
    if (payload.priority)
      addFact("优先级", PRIORITY_LABELS[String(payload.priority)] ?? String(payload.priority));
    const descCard = section(body, "需求描述");
    const description = String(payload.description ?? "").trim();
    if (description) {
      const desc = h("div", "wb-detail-desc");
      renderMarkdown(desc, description);
      descCard.append(desc);
    } else {
      text(descCard, "未填写", "wb-muted");
    }
    const infoCard = section(body, "申请信息");
    const info = h("div", "wb-request-body");
    const addLine = (label, value, mono = false) => {
      const line = h("div", "wb-detail-link-item");
      text(line, label, "wb-detail-link-label");
      const shown = text(line, value, mono ? "wb-detail-link-path" : "");
      shown.title = value;
      info.append(line);
    };
    if (Array.isArray(payload.tags) && payload.tags.length > 0)
      addLine("标签", payload.tags.map(String).join("、"));
    if (payload.requirement_url)
      addLine("需求地址", String(payload.requirement_url), true);
    if (payload.requirement_doc_url)
      addLine("需求文档地址", String(payload.requirement_doc_url), true);
    if (payload.blocker)
      addLine("阻塞点", String(payload.blocker));
    if (payload.todo)
      addLine("待办", String(payload.todo));
    if (!isCreate) {
      for (const [key, value] of Object.entries(requestChangesOf(payload))) {
        const label = REQUEST_FIELD_LABELS[key] ?? key;
        const shown = Array.isArray(value) ? value.join("、") : typeof value === "string" ? value : JSON.stringify(value);
        addLine(label, shown);
      }
    }
    if (info.childElementCount > 0)
      infoCard.append(info);
    else
      infoCard.remove();
    const reasonCard = section(body, "申请理由");
    if (request.reason)
      text(reasonCard, request.reason, "wb-detail-desc");
    else
      text(reasonCard, "未填写", "wb-muted");
    const ops = row(body, "wb-form-actions");
    mountButton(ops, {
      label: "批准",
      variant: "outline",
      size: "sm",
      onClick: () => decideRequest(request, "approved")
    });
    mountButton(ops, {
      label: "拒绝",
      variant: "outline",
      size: "sm",
      onClick: () => decideRequest(request, "rejected")
    });
    if (state.focusRequest) {
      state.focusRequest = false;
      requestAnimationFrame(() => modal.focus());
    }
  };
  var reviewSignature = "";
  var reviewScrollTop = 0;
  var renderReviewDrawer = () => {
    if (!state.showReviews) {
      clearNode2(reviewRoot);
      reviewSignature = "";
      return;
    }
    const { requests, reports } = pendingReviews();
    const total = requests.length + reports.length;
    const signature = `${requests.map((item) => item.id).join(",")}#${reports.map((item) => item.id).join(",")}`;
    if (signature === reviewSignature && reviewRoot.childElementCount > 0)
      return;
    const prevList = reviewRoot.querySelector(".wb-review-list");
    if (prevList)
      reviewScrollTop = prevList.scrollTop;
    reviewSignature = signature;
    clearNode2(reviewRoot);
    const drawer = h("aside", "wb-review-drawer");
    drawer.id = "wb-review-drawer";
    drawer.setAttribute("aria-label", "待审核队列");
    const head = h("div", "wb-review-head");
    const headTitle = h("div", "wb-review-head-title");
    text(headTitle, "待审核", "wb-review-heading");
    if (total > 0)
      text(headTitle, String(total), "wb-review-head-count");
    head.append(headTitle);
    const close = h("button", "wb-icon-btn wb-review-close");
    close.type = "button";
    close.title = "关闭";
    close.setAttribute("aria-label", "关闭待审核");
    close.innerHTML = CLOSE_SVG;
    close.addEventListener("click", closeReviews);
    head.append(close);
    drawer.append(head);
    const list = h("div", "wb-review-list");
    if (total === 0) {
      const empty = h("div", "wb-review-empty");
      const icon = h("span", "wb-review-empty-icon");
      icon.innerHTML = CHECK_SVG;
      empty.append(icon);
      text(empty, "没有待审核的事项", "wb-review-empty-text");
      list.append(empty);
    } else {
      const items = [];
      for (const request of requests)
        items.push({ at: request.created_at, node: () => requestCard(request) });
      for (const report of reports)
        items.push({ at: report.created_at, node: () => reportCard(report) });
      items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      for (const item of items)
        list.append(item.node());
    }
    drawer.append(list);
    const foot = h("div", "wb-review-foot");
    text(foot, "批准后才进入「已完成」；拒绝后退回原状态。", "wb-review-foot-text");
    drawer.append(foot);
    reviewRoot.append(drawer);
    list.scrollTop = reviewScrollTop;
  };
  var renderDock = () => {
    const cancelled = state.tasks.filter((task) => task.status === "cancelled");
    const completed = state.tasks.filter((task) => task.status === "completed");
    const dock = h("div", "wb-dock");
    dock.id = "wb-dock";
    const head = h("div", "wb-dock-head");
    text(head, "归档与维护", "wb-dock-title");
    const tab = (id, label, count) => {
      const button = h("button", `wb-dock-tab${state.dock === id ? " active" : ""}`);
      button.type = "button";
      button.setAttribute("aria-pressed", String(state.dock === id));
      text(button, label);
      if (count > 0)
        text(button, String(count), "wb-dock-count");
      button.addEventListener("click", () => {
        state.dock = id;
        renderBody();
      });
      head.append(button);
    };
    tab("trash", "回收站", state.overview?.trashed ?? state.trash.length);
    tab("cancelled", "已取消", statusTotal("cancelled"));
    tab("completed", "已完成", statusTotal("completed"));
    tab("backups", "备份", state.backups.length);
    dock.append(head);
    const body = h("div", "wb-dock-body");
    body.id = "wb-dock-body";
    if (state.dock === "trash") {
      if (state.trash.length === 0) {
        text(body, "回收站是空的。", "wb-muted");
      } else {
        for (const task of state.trash) {
          const item = h("div", "wb-dock-row");
          const main = h("div", "wb-dock-row-main");
          text(main, task.title, "wb-dock-row-title");
          text(main, `删除于 ${fmtTime(task.deleted_at)}${task.project ? ` · ${projectLabel(task.project)}` : ""}`, "wb-dock-row-meta");
          const ops = h("div", "wb-dock-ops");
          mountButton(ops, {
            label: "恢复",
            variant: "outline",
            size: "sm",
            onClick: () => {
              run(async () => {
                await svc("POST", `/api/tasks/${encodeURIComponent(task.id)}/restore`);
                toast("success", "已恢复");
                await refresh({ silent: true });
              });
            }
          });
          confirmButton(ops, {
            label: "彻底删除",
            confirmLabel: "再次点击确认",
            size: "sm",
            onConfirm: async () => {
              await svc("DELETE", `/api/tasks/${encodeURIComponent(task.id)}/purge`);
              toast("info", "已彻底删除任务（版本历史一并删除，审计保留）");
              await refresh({ silent: true });
            }
          });
          item.append(main, ops);
          body.append(item);
        }
      }
      const trashTotal = state.overview?.trashed ?? state.trash.length;
      if (hasMoreTasks(state.trash.length, trashTotal)) {
        const more = h("button", "wb-dock-more");
        more.type = "button";
        text(more, `加载更多（还有 ${trashTotal - state.trash.length} 条）`);
        more.addEventListener("click", loadMoreTrash);
        body.append(more);
      }
    } else if (state.dock === "cancelled") {
      if (cancelled.length === 0) {
        text(body, "没有已取消的任务。", "wb-muted");
      } else {
        for (const task of cancelled) {
          const item = h("div", "wb-dock-row");
          const main = h("div", "wb-dock-row-main");
          text(main, task.title, "wb-dock-row-title");
          text(main, `更新于 ${fmtTime(task.updated_at)}${task.project ? ` · ${projectLabel(task.project)}` : ""}`, "wb-dock-row-meta");
          const ops = h("div", "wb-dock-ops");
          mountButton(ops, {
            label: "打开",
            variant: "outline",
            size: "sm",
            onClick: () => {
              openTask(task.id);
            }
          });
          mountButton(ops, {
            label: "恢复",
            size: "sm",
            onClick: () => {
              run(async () => {
                await svc("PATCH", `/api/tasks/${encodeURIComponent(task.id)}`, {
                  body: { expected_version: task.version, status: "pending" }
                });
                toast("success", "已恢复为待处理");
                await refresh({ silent: true });
              });
            }
          });
          item.append(main, ops);
          body.append(item);
        }
      }
      const cancelledTotal = statusTotal("cancelled");
      if (hasMoreTasks(statusLoaded("cancelled"), cancelledTotal)) {
        const more = h("button", "wb-dock-more");
        more.type = "button";
        text(more, `加载更多（还有 ${cancelledTotal - statusLoaded("cancelled")} 条）`);
        more.addEventListener("click", () => loadMoreStatus("cancelled"));
        body.append(more);
      }
    } else if (state.dock === "completed") {
      if (completed.length === 0) {
        text(body, "还没有已完成的任务。", "wb-muted");
      } else {
        for (const task of completed) {
          const item = h("div", "wb-dock-row");
          const main = h("div", "wb-dock-row-main");
          text(main, task.title, "wb-dock-row-title");
          text(main, `完成于 ${fmtTime(task.updated_at)}${task.project ? ` · ${projectLabel(task.project)}` : ""}`, "wb-dock-row-meta");
          const ops = h("div", "wb-dock-ops");
          mountButton(ops, {
            label: "打开",
            variant: "outline",
            size: "sm",
            onClick: () => {
              openTask(task.id);
            }
          });
          item.append(main, ops);
          body.append(item);
        }
      }
      const completedTotal = statusTotal("completed");
      if (hasMoreTasks(completed.length, completedTotal)) {
        const more = h("button", "wb-dock-more");
        more.type = "button";
        text(more, `加载更多（还有 ${completedTotal - completed.length} 条）`);
        more.addEventListener("click", () => loadMoreStatus("completed"));
        body.append(more);
      }
    } else if (state.dock === "backups") {
      const head = h("div", "wb-dock-backup-head");
      const info = h("div", "wb-dock-backup-info");
      const title = h("div", "wb-dock-backup-title");
      text(title, "自动备份", "wb-dock-backup-name");
      text(title, "每日 10:00 · 保留最近 14 份", "wb-dock-backup-meta");
      info.append(title);
      text(info, "扩展卸载会删除其数据目录，重要数据请及时导出。", "wb-dock-backup-note");
      head.append(info);
      mountButton(head, {
        label: "导出备份",
        size: "sm",
        onClick: () => {
          run(async () => {
            const result = await svc("POST", "/api/backups");
            toast("success", `已导出备份：${result.name}`);
            await loadBackups();
          });
        }
      });
      body.append(head);
      const list = h("div", "wb-backup-list");
      body.append(list);
      paintBackupList(list);
    }
    dock.append(body);
    contentEl.append(dock);
  };
  var hasActiveFilters = () => Boolean(state.projectFilter || state.tagFilter || state.query || state.priorityFilter !== "all");
  var openCompletedDock = () => {
    run(async () => {
      state.dock = "completed";
      const loaded = statusLoaded("completed");
      if (hasMoreTasks(loaded, statusTotal("completed"))) {
        const page = await fetchTaskPage("completed", loaded, COMPLETED_PAGE_SIZE);
        state.tasks = mergeTaskRows(state.tasks, page);
      }
      renderBody();
      requestAnimationFrame(() => {
        document.getElementById("wb-dock")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
    });
  };
  var renderBoard = () => {
    if (state.tasks.length === 0 && !state.overview) {
      contentEl.append(busy("加载中…"));
      return;
    }
    const visibleTasks = state.tasks.filter(taskMatchesFilters);
    const lanes = h("div", "wb-lanes");
    for (const status of STATUS_ORDER) {
      const filtered = visibleTasks.filter((task) => task.status === status);
      const items = status === "completed" ? filtered.slice(0, COMPLETED_PREVIEW) : filtered;
      const lane = h("div", "wb-lane");
      lane.dataset.status = status;
      const head = h("div", "wb-lane-head");
      const ico = h("span", "wb-status-ico");
      ico.dataset.status = status;
      ico.innerHTML = STATUS_ICONS[status] ?? STATUS_ICONS.pending;
      head.append(ico);
      head.append(document.createTextNode(STATUS_LABELS[status]));
      const count = h("span", "wb-tab-count");
      count.textContent = String(statusHeadCount(status, hasActiveFilters(), filtered.length, statusTotal("completed")));
      head.append(count);
      lane.append(head);
      const body = h("div", "wb-lane-body");
      for (const task of items)
        body.append(taskCard(task));
      if (items.length === 0) {
        if (status === "pending") {
          const add = h("button", "wb-lane-add");
          add.type = "button";
          text(add, "+ 新建任务");
          add.addEventListener("click", openNewTask);
          body.append(add);
        } else {
          const empty = h("div", "wb-lane-empty");
          empty.textContent = "暂无任务";
          body.append(empty);
        }
      }
      if (status === "completed") {
        const total = statusTotal("completed");
        if (total > items.length) {
          const more = h("button", "wb-lane-more");
          more.type = "button";
          text(more, hasActiveFilters() ? "查看全部已完成 ›" : `查看全部 ${total} 项已完成 ›`);
          more.addEventListener("click", openCompletedDock);
          body.append(more);
        }
      } else {
        const loaded = statusLoaded(status);
        const total = statusTotal(status);
        if (hasMoreTasks(loaded, total)) {
          const more = h("button", "wb-lane-more");
          more.type = "button";
          text(more, `加载更多（还有 ${total - loaded} 条）`);
          more.addEventListener("click", () => loadMoreStatus(status));
          body.append(more);
        }
      }
      lane.append(body);
      lane.addEventListener("dragenter", (event) => {
        if (lane.dataset.status === "completed")
          return;
        event.preventDefault();
        lane.classList.add("drop-target");
      });
      lane.addEventListener("dragleave", (event) => {
        if (event.relatedTarget instanceof Node && lane.contains(event.relatedTarget))
          return;
        lane.classList.remove("drop-target");
      });
      lane.addEventListener("dragover", (event) => {
        event.preventDefault();
      });
      lane.addEventListener("drop", (event) => {
        const drag = event;
        event.preventDefault();
        lane.classList.remove("drop-target");
        const id = drag.dataTransfer?.getData("text/workboard-task");
        const version = drag.dataTransfer?.getData("text/workboard-version");
        if (!id || lane.dataset.status === undefined)
          return;
        const target = state.tasks.find((task) => task.id === id);
        if (!target || target.status === lane.dataset.status)
          return;
        if (lane.dataset.status === "completed") {
          toast("error", "该状态不能手动设置：完成须由 Agent 提交报告并经你审核。");
          return;
        }
        run(async () => {
          await svc("PATCH", `/api/tasks/${encodeURIComponent(id)}`, {
            body: { expected_version: Number(version), status: lane.dataset.status }
          });
          toast("success", `已移动到「${STATUS_LABELS[lane.dataset.status]}」`);
          await refresh({ silent: true });
        });
      });
      lanes.append(lane);
    }
    contentEl.append(lanes);
    const hint = h("div", "wb-muted wb-board-hint");
    text(hint, "拖动卡片切换状态；完成报告在顶栏「待审核」中确认。");
    contentEl.append(hint);
    renderDock();
  };
  var run = async (fn) => {
    try {
      await fn();
    } catch (error) {
      toast("error", describeServiceError(error));
    }
  };
  var projectsSubscribed = false;
  var repaintIfPickerOpen = () => {
    if (!state.sessionPickerOpen || sessionPickerRoot.childElementCount === 0)
      return;
    pickerGen += 1;
    pickerBusy = false;
    resetSessionPickerSub();
    clearNode2(sessionPickerRoot);
    renderSessionPicker();
  };
  host.onReady((ctx) => {
    applyHostReady(ctx, document.documentElement);
    state.directory = ctx.directory;
    if (ctx.directory && !state.newProjectPreset)
      state.newProjectPreset = ctx.directory;
    if (!projectsSubscribed) {
      projectsSubscribed = true;
      host.onProjects((snapshot) => {
        if (snapshot.state === "ready") {
          const signature = snapshot.projects.map((project) => `${project.id}\x00${project.directory}`).join(`
`);
          const changed = signature !== state.projectsSignature;
          state.projects = snapshot.projects;
          state.projectsSignature = signature;
          state.projectsFailed = false;
          state.projectsLoaded = true;
          if (changed) {
            if (state.sessionPickerOpen)
              repaintIfPickerOpen();
            else if (state.detail && !state.editingDetail)
              render();
          }
        } else if (snapshot.state === "error") {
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
    refresh();
  });
  host.onDirectory((directory) => {
    state.directory = directory;
    if (directory && !state.newProjectPreset)
      state.newProjectPreset = directory;
  });
  host.onServiceEvent((payload) => {
    if (payload.topic === "change")
      scheduleRefresh();
  });
  render();
})();
