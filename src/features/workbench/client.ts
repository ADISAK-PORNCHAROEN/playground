import {
  asRecord,
  conversationToHistoryItem,
  formatWorkbenchResult,
  parseConversation,
  parseConversationDetails,
  parseConversationList,
  parseConversationMessage,
  parseHistoryItems,
  parseWorkbenchTask,
  taskToHistoryItem,
  type TaskService,
  type WorkbenchChatMessage,
  type WorkbenchClient,
  type WorkbenchConversation,
  type WorkbenchConversationDetails,
  type WorkbenchOperation,
  type WorkbenchOperationResult,
  type WorkbenchTaskHistoryFilter,
  type WorkbenchTaskHistoryPage,
  type WorkbenchTask,
} from "./model";

export type WorkbenchClientFailure =
  | { kind: "unexpected-response" | "service-failed" | "submission-unknown" | "message-too-large" | "upload-in-progress" }
  | { kind: "duplicate-upload"; work: WorkbenchTask };

type WorkbenchClientFailureKind = Exclude<WorkbenchClientFailure, { kind: "duplicate-upload" }> ["kind"];

export class WorkbenchClientError extends Error {
  readonly failure: WorkbenchClientFailure;

  constructor(failure: WorkbenchClientFailureKind | Extract<WorkbenchClientFailure, { kind: "duplicate-upload" }>) {
    super(typeof failure === "string" ? failure : failure.kind);
    this.failure = typeof failure === "string" ? { kind: failure } : failure;
    this.name = "WorkbenchClientError";
  }
}

async function readResponse(response: Response): Promise<Record<string, unknown>> {
  let body: unknown;

  try {
    body = await response.json();
  } catch {
    throw new WorkbenchClientError("unexpected-response");
  }

  const data = asRecord(body);
  if (!data) throw new WorkbenchClientError("unexpected-response");
  return data;
}

function errorFrom(data: Record<string, unknown>): Error {
  if (typeof data.detail === "string") return new Error(data.detail);
  if (typeof data.error === "string") return new Error(data.error);
  return new WorkbenchClientError("service-failed");
}

function chatRequest(operation: Extract<WorkbenchOperation, { kind: "submit-chat" }>): FormData {
  const form = new FormData();
  form.set("service", "chat");
  form.set("action", "submit");
  form.set("message", operation.message);
  if (operation.file) form.set("file", operation.file);
  return form;
}

function demoTaskRequest(operation: Exclude<WorkbenchOperation, { kind: "submit-chat" }>): FormData {
  const form = new FormData();
  form.set("service", operation.service);
  if (operation.kind === "submit-task") {
    form.set("action", "submit");
    form.set("file", operation.file);
  } else if (operation.kind === "refresh-status" || operation.kind === "load-result") {
    form.set("action", operation.kind === "refresh-status" ? "status" : "result");
    form.set("id", operation.jobId);
  }
  return form;
}

function demoStatus(value: unknown): WorkbenchTask["status"] {
  if (typeof value !== "string") return "unknown";
  if (value === "processing") return "running";
  if (value === "partially_completed" || value === "partially-completed") return "partially-completed";
  if (value === "completed" || value === "failed" || value === "queued" || value === "submitting" || value === "submission-unknown" || value === "running" || value === "capturing") {
    return value;
  }
  return "unknown";
}

function demoTaskResult(data: Record<string, unknown>, includeBody: boolean): string | null {
  if ("result" in data) return formatWorkbenchResult(data.result);
  if (includeBody) return formatWorkbenchResult(data);
  return null;
}

async function demoTaskRun(
  operation: Exclude<WorkbenchOperation, { kind: "submit-chat" }>,
): Promise<WorkbenchOperationResult> {
  if (operation.kind === "retry-task" || operation.kind === "delete-task") {
    throw new WorkbenchClientError("service-failed");
  }

  const response = await fetch("/api/demo", {
    method: "POST",
    body: demoTaskRequest(operation),
  });
  const data = await readResponse(response);
  if (!response.ok) throw errorFrom(data);

  const isSubmit = operation.kind === "submit-task";
  const candidateJobId = data.job_id ?? data.id;
  const jobId = isSubmit
    ? typeof candidateJobId === "string" && candidateJobId.length > 0
      ? candidateJobId
      : null
    : operation.jobId;
  if (!jobId) throw new WorkbenchClientError("unexpected-response");

  const work: WorkbenchTask = {
    id: isSubmit ? crypto.randomUUID() : operation.jobId,
    jobId,
    service: operation.service,
    title: isSubmit ? (operation.file.name || "Untitled file").slice(0, 200) : "",
    status: demoStatus(data.status),
    result: demoTaskResult(data, operation.kind === "load-result"),
    retryable: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  return { kind: "task-work", work };
}

async function chatRun(
  operation: Extract<WorkbenchOperation, { kind: "submit-chat" }>,
): Promise<WorkbenchOperationResult> {
  const response = await fetch("/api/demo", {
    method: "POST",
    body: chatRequest(operation),
  });
  const data = await readResponse(response);
  if (!response.ok) throw errorFrom(data);

  return {
    kind: "chat-response",
    text: formatWorkbenchResult(data) ?? "",
  };
}

async function taskFromResponse(response: Response, service: TaskService): Promise<WorkbenchTask> {
  const data = await readResponse(response);
  if (!response.ok) throw errorFrom(data);
  try {
    return parseWorkbenchTask(data.work, service);
  } catch {
    throw new WorkbenchClientError("unexpected-response");
  }
}

async function jobsRun(operation: Exclude<WorkbenchOperation, { kind: "submit-chat" }>): Promise<WorkbenchOperationResult> {
  if (operation.kind === "submit-task") {
    const form = new FormData();
    form.set("service", operation.service);
    form.set("file", operation.file);
    if (operation.allowDuplicate) form.set("allowDuplicate", "true");

    let response: Response;
    try {
      response = await fetch("/api/jobs", { method: "POST", body: form });
    } catch {
      throw new WorkbenchClientError("submission-unknown");
    }

    if (!response.ok) {
      const data = await readResponse(response);
      if (response.status === 409 && data.error === "duplicate-upload") {
        let duplicate: WorkbenchTask;
        try {
          duplicate = parseWorkbenchTask(data.duplicate, operation.service);
        } catch {
          throw new WorkbenchClientError("unexpected-response");
        }
        throw new WorkbenchClientError({ kind: "duplicate-upload", work: duplicate });
      }
      if (response.status === 409 && data.error === "duplicate-upload-in-progress") {
        throw new WorkbenchClientError("upload-in-progress");
      }
      throw errorFrom(data);
    }

    try {
      return { kind: "task-work", work: await taskFromResponse(response, operation.service) };
    } catch {
      // A successful HTTP response with an unreadable body may follow a committed upload.
      throw new WorkbenchClientError("submission-unknown");
    }
  }

  const path = `/api/jobs/${encodeURIComponent(operation.jobId)}`;

  if (operation.kind === "delete-task") {
    const response = await fetch(path, { method: "DELETE" });
    const data = await readResponse(response);
    if (!response.ok) throw errorFrom(data);
    if (data.status !== "deleting" && data.status !== "deleted") {
      throw new WorkbenchClientError("unexpected-response");
    }
    return { kind: "task-deleted", jobId: operation.jobId };
  }

  if (operation.kind === "retry-task") {
    const response = await fetch(`${path}/retry`, { method: "POST" });
    return { kind: "task-work", work: await taskFromResponse(response, operation.service) };
  }

  const response = await fetch(path, { cache: "no-store" });
  return { kind: "task-work", work: await taskFromResponse(response, operation.service) };
}

async function loadTaskHistory(
  service: TaskService,
  filter: WorkbenchTaskHistoryFilter,
  cursor?: string,
  signal?: AbortSignal,
): Promise<WorkbenchTaskHistoryPage> {
  const params = new URLSearchParams({ service, limit: "50" });
  if (filter.query.trim()) params.set("q", filter.query.trim());
  if (filter.status && filter.status !== "all") params.set("status", filter.status);
  if (cursor) params.set("cursor", cursor);
  const response = await fetch(`/api/jobs?${params.toString()}`, {
    cache: "no-store",
    signal,
  });
  const data = await readResponse(response);
  if (!response.ok) throw errorFrom(data);
  if (!Array.isArray(data.items) || (data.nextCursor !== null && typeof data.nextCursor !== "string")) {
    throw new WorkbenchClientError("unexpected-response");
  }
  return {
    items: data.items.map((item) => taskToHistoryItem(parseWorkbenchTask(item, service))),
    nextCursor: data.nextCursor as string | null,
  };
}

async function listConversations(signal?: AbortSignal): Promise<WorkbenchConversation[]> {
  const response = await fetch("/api/conversations", { cache: "no-store", signal });
  const data = await readResponse(response);
  if (!response.ok) throw errorFrom(data);
  try {
    return parseConversationList(data);
  } catch {
    throw new WorkbenchClientError("unexpected-response");
  }
}

async function createConversation(): Promise<WorkbenchConversation> {
  let response: Response;
  try {
    response = await fetch("/api/conversations", { method: "POST" });
  } catch {
    throw new WorkbenchClientError("service-failed");
  }
  const data = await readResponse(response);
  if (!response.ok) throw errorFrom(data);
  try {
    return parseConversation(data.conversation);
  } catch {
    throw new WorkbenchClientError("unexpected-response");
  }
}

async function loadConversation(id: string): Promise<WorkbenchConversationDetails> {
  const response = await fetch(`/api/conversations/${encodeURIComponent(id)}`, {
    cache: "no-store",
  });
  const data = await readResponse(response);
  if (!response.ok) throw errorFrom(data);
  try {
    return parseConversationDetails(data);
  } catch {
    throw new WorkbenchClientError("unexpected-response");
  }
}

async function sendConversationMessage(
  id: string,
  idempotencyKey: string,
  message: string,
  file: File | null,
): Promise<WorkbenchChatMessage[]> {
  if (new TextEncoder().encode(message).byteLength > 10 * 1024) {
    throw new WorkbenchClientError("message-too-large");
  }

  const body = new FormData();
  body.set("idempotencyKey", idempotencyKey);
  body.set("message", message);
  if (file) body.set("file", file);

  let response: Response;
  try {
    response = await fetch(`/api/conversations/${encodeURIComponent(id)}/messages`, {
      method: "POST",
      body,
    });
  } catch {
    throw new WorkbenchClientError("service-failed");
  }
  const data = await readResponse(response);
  if (!response.ok) throw errorFrom(data);
  if (!Array.isArray(data.messages)) throw new WorkbenchClientError("unexpected-response");
  try {
    return data.messages.map(parseConversationMessage);
  } catch {
    throw new WorkbenchClientError("unexpected-response");
  }
}

async function deleteConversation(id: string): Promise<void> {
  const response = await fetch(`/api/conversations/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (response.status === 204) return;
  const data = await readResponse(response);
  if (!response.ok) throw errorFrom(data);
  throw new WorkbenchClientError("unexpected-response");
}

export const demoWorkbenchClient: WorkbenchClient = {
  taskBackend: "demo",
  chatBackend: "demo",
  async loadHistory(signal) {
    const response = await fetch("/api/demo/history", {
      cache: "no-store",
      signal,
    });
    if (!response.ok) throw new Error("History request failed");
    return parseHistoryItems(await response.json());
  },

  async saveHistory(item) {
    const response = await fetch("/api/demo/history", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(item),
    });
    if (!response.ok) throw new Error("History save failed");
  },

  run(operation) {
    if (operation.kind === "submit-chat") return chatRun(operation);
    return demoTaskRun(operation);
  },
};

export const playgroundWorkbenchClient: WorkbenchClient = {
  taskBackend: "jobs",
  chatBackend: "conversations",
  async loadHistory(signal) {
    const conversations = await listConversations(signal);
    return conversations.map(conversationToHistoryItem).sort(
      (left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt),
    );
  },

  searchTaskHistory: loadTaskHistory,

  async saveHistory() {},

  listConversations,
  createConversation,
  loadConversation,
  sendConversationMessage,
  deleteConversation,

  run(operation) {
    if (operation.kind === "submit-chat") return chatRun(operation);
    return jobsRun(operation);
  },
};

export const demoOnlyWorkbenchClient = demoWorkbenchClient;
