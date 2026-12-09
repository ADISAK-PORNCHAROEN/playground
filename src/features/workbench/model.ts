export const WORKBENCH_SERVICES = ["chat", "ocr", "stt"] as const;

export const TASK_STATUSES = [
  "queued",
  "submitting",
  "submission-unknown",
  "running",
  "capturing",
  "completed",
  "partially-completed",
  "failed",
  "unknown",
] as const;

export type WorkbenchService = (typeof WORKBENCH_SERVICES)[number];
export type TaskService = Exclude<WorkbenchService, "chat">;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export type WorkbenchChatRole = "user" | "assistant";

export type WorkbenchChatAttachment = {
  filename: string;
  mediaType: "application/pdf" | "image/png" | "image/jpeg";
  size: number;
  previewFile?: File;
};

export type WorkbenchChatMessage = {
  id: string;
  role: WorkbenchChatRole;
  content: string;
  createdAt: string;
  attachment: WorkbenchChatAttachment | null;
};

export type WorkbenchConversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type WorkbenchConversationDetails = {
  conversation: WorkbenchConversation;
  messages: WorkbenchChatMessage[];
};

export type WorkbenchHistoryItem = {
  id: string;
  service: WorkbenchService;
  title: string;
  upstreamId: string | null;
  status: string;
  result: string | null;
  prompt: string | null;
  createdAt: string;
  retryable?: boolean;
};

export type WorkbenchHistoryFilter = {
  query: string;
  status: string | "all";
};

export function filterWorkbenchHistory(
  history: WorkbenchHistoryItem[],
  filter: WorkbenchHistoryFilter,
): WorkbenchHistoryItem[] {
  const query = filter.query.trim().toLocaleLowerCase();
  return history.filter((item) =>
    (!query || item.title.toLocaleLowerCase().includes(query)) &&
    (filter.status === "all" || item.status === filter.status),
  );
}

export type WorkbenchTask = {
  id: string;
  jobId: string | null;
  service: TaskService;
  title: string;
  status: TaskStatus;
  result: string | null;
  retryable: boolean;
  createdAt: string;
  updatedAt: string;
};

export type DuplicateUpload = {
  service: TaskService;
  file: File;
  existing: WorkbenchTask;
};

export type WorkbenchTaskHistoryFilter = {
  query: string;
  status: string;
};

export type WorkbenchTaskHistoryPage = {
  items: WorkbenchHistoryItem[];
  nextCursor: string | null;
};

export type ActiveWorkbenchItem =
  | {
      kind: "chat";
      id: string;
      title: string;
      messages: WorkbenchChatMessage[];
    }
  | {
      kind: "task";
      service: TaskService;
      id: string;
      title: string;
      jobId: string | null;
      status: TaskStatus;
      result: string;
      retryable: boolean;
    };

export type WorkbenchOperation =
  | { kind: "submit-chat"; message: string; file: File | null }
  | { kind: "submit-task"; service: TaskService; file: File; allowDuplicate?: boolean }
  | { kind: "refresh-status"; service: TaskService; jobId: string }
  | { kind: "load-result"; service: TaskService; jobId: string }
  | { kind: "retry-task"; service: TaskService; jobId: string }
  | { kind: "delete-task"; service: TaskService; jobId: string };

export type WorkbenchOperationResult =
  | { kind: "chat-response"; text: string }
  | { kind: "task-work"; work: WorkbenchTask }
  | { kind: "task-deleted"; jobId: string };

export type SaveHistoryInput = {
  id: string;
  service: WorkbenchService;
  title: string;
  upstreamId: string | null;
  status: string;
  result: string | null;
  prompt: string | null;
};

export type WorkbenchClient = {
  taskBackend?: "demo" | "jobs";
  chatBackend?: "demo" | "conversations";
  loadHistory: (signal?: AbortSignal) => Promise<WorkbenchHistoryItem[]>;
  searchTaskHistory?: (
    service: TaskService,
    filter: WorkbenchTaskHistoryFilter,
    cursor?: string,
    signal?: AbortSignal,
  ) => Promise<WorkbenchTaskHistoryPage>;
  saveHistory: (item: SaveHistoryInput) => Promise<void>;
  run: (operation: WorkbenchOperation) => Promise<WorkbenchOperationResult>;
  listConversations?: (signal?: AbortSignal) => Promise<WorkbenchConversation[]>;
  createConversation?: () => Promise<WorkbenchConversation>;
  loadConversation?: (id: string) => Promise<WorkbenchConversationDetails>;
  sendConversationMessage?: (
    id: string,
    idempotencyKey: string,
    message: string,
    file: File | null,
  ) => Promise<WorkbenchChatMessage[]>;
  deleteConversation?: (id: string) => Promise<void>;
};

export function isWorkbenchService(value: unknown): value is WorkbenchService {
  return typeof value === "string" && WORKBENCH_SERVICES.some((service) => service === value);
}

export function isTaskService(value: unknown): value is TaskService {
  return value === "ocr" || value === "stt";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nullableString(value: unknown, field: string): string | null {
  if (value === null || typeof value === "string") return value;
  throw new Error(`Invalid history field: ${field}`);
}

function taskStatus(value: string): TaskStatus {
  return TASK_STATUSES.find((status) => status === value) ?? "unknown";
}

export function parseHistoryItems(value: unknown): WorkbenchHistoryItem[] {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Invalid history response");
  }

  return value.items.map((item): WorkbenchHistoryItem => {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      !isWorkbenchService(item.service) ||
      typeof item.title !== "string" ||
      typeof item.status !== "string" ||
      typeof item.created_at !== "string"
    ) {
      throw new Error("Invalid history item");
    }

    return {
      id: item.id,
      service: item.service,
      title: item.title,
      upstreamId: nullableString(item.upstream_id, "upstream_id"),
      status: item.status,
      result: nullableString(item.result, "result"),
      prompt: nullableString(item.prompt, "prompt"),
      createdAt: item.created_at,
    };
  });
}

export function parseWorkbenchTask(value: unknown, expectedService?: TaskService): WorkbenchTask {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !isTaskService(value.service) ||
    (expectedService !== undefined && value.service !== expectedService) ||
    typeof value.title !== "string" ||
    typeof value.status !== "string" ||
    typeof value.createdAt !== "string" ||
    typeof value.updatedAt !== "string" ||
    !("result" in value)
  ) {
    throw new Error("Invalid task response");
  }

  return {
    id: value.id,
    jobId: value.id,
    service: value.service,
    title: value.title,
    status: taskStatus(value.status),
    result: formatWorkbenchResult(value.result),
    retryable: value.retryable === true,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

export function parseConversation(value: unknown): WorkbenchConversation {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.createdAt !== "string" ||
    typeof value.updatedAt !== "string"
  ) {
    throw new Error("Invalid conversation response");
  }

  return {
    id: value.id,
    title: value.title,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  };
}

export function parseConversationList(value: unknown): WorkbenchConversation[] {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Invalid conversation list response");
  }
  return value.items.map(parseConversation);
}

export function parseConversationMessage(value: unknown): WorkbenchChatMessage {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    (value.role !== "user" && value.role !== "assistant") ||
    typeof value.content !== "string" ||
    typeof value.createdAt !== "string"
  ) {
    throw new Error("Invalid conversation message");
  }
  let attachment: WorkbenchChatAttachment | null = null;
  if (value.attachment !== null) {
    if (
      !isRecord(value.attachment) ||
      typeof value.attachment.filename !== "string" ||
      !value.attachment.filename ||
      (value.attachment.mediaType !== "application/pdf" &&
        value.attachment.mediaType !== "image/png" &&
        value.attachment.mediaType !== "image/jpeg") ||
      typeof value.attachment.size !== "number" ||
      !Number.isInteger(value.attachment.size) ||
      value.attachment.size < 1 ||
      value.attachment.size > 20 * 1024 * 1024
    ) {
      throw new Error("Invalid conversation attachment");
    }
    attachment = {
      filename: value.attachment.filename,
      mediaType: value.attachment.mediaType,
      size: value.attachment.size,
    };
  }
  return {
    id: value.id,
    role: value.role,
    content: value.content,
    createdAt: value.createdAt,
    attachment,
  };
}

export function parseConversationDetails(value: unknown): WorkbenchConversationDetails {
  if (!isRecord(value) || !Array.isArray(value.messages)) {
    throw new Error("Invalid conversation detail response");
  }
  return {
    conversation: parseConversation(value.conversation),
    messages: value.messages.map(parseConversationMessage),
  };
}

export function conversationToHistoryItem(conversation: WorkbenchConversation): WorkbenchHistoryItem {
  return {
    id: conversation.id,
    service: "chat",
    title: conversation.title,
    upstreamId: null,
    status: "active",
    result: null,
    prompt: null,
    createdAt: conversation.updatedAt,
  };
}

export function taskToHistoryItem(task: WorkbenchTask): WorkbenchHistoryItem {
  return {
    id: task.id,
    service: task.service,
    title: task.title,
    upstreamId: task.jobId,
    status: task.status,
    result: task.result,
    prompt: null,
    createdAt: task.createdAt,
    retryable: task.retryable,
  };
}

export function historyItemToActive(item: WorkbenchHistoryItem): ActiveWorkbenchItem {
  if (item.service === "chat") {
    const messages: WorkbenchChatMessage[] = [];
    if (item.prompt) {
      messages.push({
        id: `${item.id}:user`,
        role: "user",
        content: item.prompt,
        createdAt: item.createdAt,
        attachment: null,
      });
    }
    if (item.result) {
      messages.push({
        id: `${item.id}:assistant`,
        role: "assistant",
        content: item.result,
        createdAt: item.createdAt,
        attachment: null,
      });
    }
    return {
      kind: "chat",
      id: item.id,
      title: item.title,
      messages,
    };
  }

  return {
    kind: "task",
    service: item.service,
    id: item.id,
    title: item.title,
    jobId: item.upstreamId,
    status: taskStatus(item.status),
    result: item.result ?? "",
    retryable: item.retryable === true,
  };
}

function describe(value: unknown): string {
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2) ?? "";
}

export function formatWorkbenchResult(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  const record = asRecord(value);
  if (!record) return describe(value);

  if (typeof record.answer === "string") return record.answer;

  if (Array.isArray(record.pages)) {
    return record.pages
      .map((page, index) => {
        if (!isRecord(page)) return `Page ${index + 1}`;

        return `Page ${describe(page.page_number ?? index + 1)} · ${describe(page.status ?? "")}\n\n${
          typeof page.original_text === "string" ? page.original_text : "No text available for this page."
        }`;
      })
      .join("\n\n────────────\n\n");
  }

  if (typeof record.text === "string") return record.text;
  if (typeof record.transcript === "string") return record.transcript;

  if (Array.isArray(record.segments)) {
    return record.segments
      .map((segment) => (isRecord(segment) && "text" in segment ? describe(segment.text) : ""))
      .join(" ");
  }

  return describe(record);
}

export function resultText(data: Record<string, unknown>): string {
  return formatWorkbenchResult(data) ?? "";
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}
