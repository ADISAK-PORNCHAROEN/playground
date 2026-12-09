import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { WorkbenchClientError, demoWorkbenchClient } from "./client";
import { englishWorkbenchMessages, type WorkbenchMessages } from "./messages";
import {
  historyItemToActive,
  type ActiveWorkbenchItem,
  type DuplicateUpload,
  type WorkbenchChatAttachment,
  type WorkbenchClient,
  type WorkbenchHistoryItem,
  type WorkbenchOperationResult,
  type WorkbenchService,
  type WorkbenchTaskHistoryFilter,
} from "./model";

function errorMessage(error: unknown, messages: WorkbenchMessages): string {
  if (error instanceof WorkbenchClientError) {
    switch (error.failure.kind) {
      case "unexpected-response":
        return messages.errors.unexpectedResponse;
      case "service-failed":
        return messages.errors.serviceFailed;
      case "submission-unknown":
        return messages.errors.submissionUnknown;
      case "message-too-large":
        return messages.errors.messageTooLarge;
      case "duplicate-upload":
        return messages.task.duplicateFoundDescription;
      case "upload-in-progress":
        return messages.task.duplicateUploadInProgress;
      default: {
        const exhaustive: never = error.failure;
        return exhaustive;
      }
    }
  }

  return error instanceof Error ? error.message : messages.errors.serviceFailed;
}

function localChatAttachment(file: File): WorkbenchChatAttachment {
  const extension = file.name.split(".").pop()?.toLowerCase();
  const mediaType = extension === "png"
    ? "image/png"
    : extension === "jpg" || extension === "jpeg"
      ? "image/jpeg"
      : "application/pdf";
  return { filename: file.name, mediaType, size: file.size, previewFile: file };
}

export function useWorkbench(
  client: WorkbenchClient = demoWorkbenchClient,
  messages: WorkbenchMessages = englishWorkbenchMessages,
  initialService: WorkbenchService = "chat",
) {
  const [service, setService] = useState<WorkbenchService>(initialService);
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [activeItem, setActiveItem] = useState<ActiveWorkbenchItem | null>(null);
  const [history, setHistory] = useState<WorkbenchHistoryItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [historyHasMore, setHistoryHasMore] = useState<Record<"ocr" | "stt", boolean>>({ ocr: false, stt: false });
  const [duplicateUpload, setDuplicateUpload] = useState<DuplicateUpload | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);
  const messagesRef = useRef(messages);
  const pendingChatMessage = useRef<{
    conversationId: string | null;
    message: string;
    idempotencyKey: string;
  } | null>(null);
  const historyFilters = useRef<Record<"ocr" | "stt", WorkbenchTaskHistoryFilter>>({
    ocr: { query: "", status: "all" },
    stt: { query: "", status: "all" },
  });
  const historyCursors = useRef<Record<"ocr" | "stt", string | null>>({ ocr: null, stt: null });
  const historyRequestIds = useRef<Record<"ocr" | "stt", number>>({ ocr: 0, stt: 0 });

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const loadHistory = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const items = await client.loadHistory(signal);
        if (signal?.aborted) return;
        if (!client.searchTaskHistory) {
          setHistory(items);
          setHistoryError("");
          return;
        }

        const taskPages = await Promise.all(((["ocr", "stt"] as const).map(async (service) => {
          const requestId = ++historyRequestIds.current[service];
          const page = await client.searchTaskHistory!(service, historyFilters.current[service], undefined, signal);
          return { service, requestId, page };
        })));
        if (signal?.aborted) return;
        const currentPages = taskPages.filter(({ service, requestId }) => historyRequestIds.current[service] === requestId);
        const refreshedServices = new Set(currentPages.map(({ service }) => service));
        setHistory((current) => [
          ...items,
          ...current.filter((item) => item.service !== "chat" && !refreshedServices.has(item.service)),
          ...currentPages.flatMap(({ page }) => page.items),
        ]);
        for (const { service, page } of currentPages) {
          historyCursors.current[service] = page.nextCursor;
          setHistoryHasMore((current) => ({ ...current, [service]: Boolean(page.nextCursor) }));
        }
        setHistoryError("");
      } catch {
        if (!signal?.aborted) setHistoryError(messagesRef.current.errors.historyUnavailable);
      }
    },
    [client],
  );

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => void loadHistory(controller.signal));

    return () => {
      controller.abort();
    };
  }, [loadHistory]);

  const reset = useCallback((nextService: WorkbenchService) => {
    setService(nextService);
    setFile(null);
    setMessage("");
    setActiveItem(null);
    setError("");
    setDuplicateUpload(null);
    setFileInputKey((key) => key + 1);
    setSidebarOpen(false);
    pendingChatMessage.current = null;
  }, []);

  const openHistory = useCallback(
    async (item: WorkbenchHistoryItem) => {
      reset(item.service);
      if (item.service !== "chat" || client.chatBackend !== "conversations" || !client.loadConversation) {
        setActiveItem(historyItemToActive(item));
        return;
      }

      setBusy(true);
      try {
        const details = await client.loadConversation(item.id);
        setActiveItem({
          kind: "chat",
          id: details.conversation.id,
          title: details.conversation.title,
          messages: details.messages,
        });
      } catch (requestError) {
        setError(errorMessage(requestError, messagesRef.current));
      } finally {
        setBusy(false);
      }
    },
    [client, reset],
  );

  const saveHistory = useCallback(
    async (item: Parameters<WorkbenchClient["saveHistory"]>[0]) => {
      if (item.service !== "chat" && client.taskBackend === "jobs") return;
      try {
        await client.saveHistory(item);
        await loadHistory();
      } catch {
        setHistoryError(messagesRef.current.errors.historySaveFailed);
      }
    },
    [client, loadHistory],
  );

  const activeTask = useCallback((
    work: Extract<WorkbenchOperationResult, { kind: "task-work" }>["work"],
    previous?: Extract<ActiveWorkbenchItem, { kind: "task" }>,
  ): Extract<ActiveWorkbenchItem, { kind: "task" }> => ({
    kind: "task",
    service: work.service,
    id: previous?.id ?? work.id,
    title: work.title || previous?.title || work.service,
    jobId: work.jobId ?? previous?.jobId ?? null,
    status: work.status,
    result: work.result ?? previous?.result ?? "",
    retryable: work.retryable,
  }), []);

  const updateTaskHistoryFilter = useCallback((service: "ocr" | "stt", filter: WorkbenchTaskHistoryFilter) => {
    historyFilters.current = { ...historyFilters.current, [service]: filter };
    historyCursors.current[service] = null;
    const requestId = ++historyRequestIds.current[service];
    setHistory((current) => current.filter((item) => item.service !== service));
    setHistoryHasMore((current) => ({ ...current, [service]: false }));
    if (!client.searchTaskHistory) return;

    void client.searchTaskHistory(service, filter).then((page) => {
      if (historyRequestIds.current[service] !== requestId) return;
      setHistory((current) => [...current.filter((item) => item.service !== service), ...page.items]);
      historyCursors.current[service] = page.nextCursor;
      setHistoryHasMore((current) => ({ ...current, [service]: Boolean(page.nextCursor) }));
      setHistoryError("");
    }).catch(() => {
      if (historyRequestIds.current[service] === requestId) setHistoryError(messagesRef.current.errors.historyUnavailable);
    });
  }, [client]);

  const loadMoreTaskHistory = useCallback(async (service: "ocr" | "stt") => {
    const cursor = historyCursors.current[service];
    if (!cursor || !client.searchTaskHistory) return;
    const requestId = ++historyRequestIds.current[service];
    try {
      const page = await client.searchTaskHistory(service, historyFilters.current[service], cursor);
      if (historyRequestIds.current[service] !== requestId) return;
      setHistory((current) => {
        const existingIds = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !existingIds.has(item.id))];
      });
      historyCursors.current[service] = page.nextCursor;
      setHistoryHasMore((current) => ({ ...current, [service]: Boolean(page.nextCursor) }));
      setHistoryError("");
    } catch {
      if (historyRequestIds.current[service] === requestId) setHistoryError(messagesRef.current.errors.historyUnavailable);
    }
  }, [client]);

  const polledTask = activeItem?.kind === "task" ? activeItem : null;
  const polledTaskId = polledTask?.jobId ?? null;
  const polledTaskService = polledTask?.service ?? null;
  const polledTaskStatus = polledTask?.status ?? null;
  useEffect(() => {
    if (
      client.taskBackend !== "jobs" ||
      !polledTaskId ||
      !polledTaskService ||
      !polledTaskStatus ||
      polledTaskStatus === "completed" ||
      polledTaskStatus === "partially-completed" ||
      polledTaskStatus === "failed" ||
      polledTaskStatus === "submission-unknown" ||
      polledTaskStatus === "unknown"
    ) return;

    let stopped = false;
    let requestInFlight = false;
    const jobId = polledTaskId;
    const service = polledTaskService;
    const pollStatus = async () => {
      if (stopped || requestInFlight) return;
      requestInFlight = true;
      try {
        const response = await client.run({ kind: "refresh-status", service, jobId });
        if (response.kind !== "task-work") throw new Error(messagesRef.current.errors.unexpectedResponse);
        if (stopped) return;

        setError("");
        setActiveItem((current) => {
          if (current?.kind !== "task" || current.jobId !== jobId) return current;
          const updated = activeTask(response.work, current);
          return updated.status === current.status && updated.result === current.result
            ? current
            : updated;
        });
        if (
          response.work.status === "completed" ||
          response.work.status === "partially-completed" ||
          response.work.status === "failed"
        ) void loadHistory();
      } catch {
        if (!stopped) setError(messagesRef.current.errors.statusRefreshFailed);
      } finally {
        requestInFlight = false;
      }
    };

    const interval = window.setInterval(() => void pollStatus(), 2500);
    return () => {
      stopped = true;
      window.clearInterval(interval);
    };
  }, [activeTask, client, loadHistory, polledTaskId, polledTaskService, polledTaskStatus]);

  const submit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setError("");

      if (service === "chat") {
        const submittedMessage = message.trim();
        if (!submittedMessage) return;
        const submittedFile = file;
        const persistedContent = submittedMessage;
        const requestFingerprint = JSON.stringify([
          submittedMessage,
          submittedFile?.name ?? null,
          submittedFile?.type ?? null,
          submittedFile?.size ?? null,
          submittedFile?.lastModified ?? null,
        ]);

        if (
          client.chatBackend === "conversations" &&
          client.createConversation &&
          client.sendConversationMessage
        ) {
          const currentConversation = activeItem?.kind === "chat" ? activeItem : null;
          const previousRequest = pendingChatMessage.current;
          const idempotencyKey =
            previousRequest?.conversationId === (currentConversation?.id ?? null) &&
            previousRequest.message === requestFingerprint
              ? previousRequest.idempotencyKey
              : crypto.randomUUID();
          pendingChatMessage.current = {
            conversationId: currentConversation?.id ?? null,
            message: requestFingerprint,
            idempotencyKey,
          };
          setBusy(true);

          try {
            let conversation = currentConversation;
            if (!conversation) {
              const created = await client.createConversation();
              conversation = {
                kind: "chat",
                id: created.id,
                title: created.title,
                messages: [],
              };
              setActiveItem(conversation);
              pendingChatMessage.current = {
                conversationId: created.id,
                message: requestFingerprint,
                idempotencyKey,
              };
            }

            const nextMessages = await client.sendConversationMessage(
              conversation.id,
              idempotencyKey,
              submittedMessage,
              submittedFile,
            );
            const title =
              conversation.title === "New conversation"
                ? submittedMessage.slice(0, 120)
                : conversation.title;
            setActiveItem({ ...conversation, title, messages: nextMessages });
            setMessage((current) => current === submittedMessage ? "" : current);
            setFile((current) => current === submittedFile ? null : current);
            if (submittedFile) setFileInputKey((key) => key + 1);
            pendingChatMessage.current = null;
            await loadHistory();
          } catch (requestError) {
            setError(errorMessage(requestError, messagesRef.current));
            await loadHistory();
          } finally {
            setBusy(false);
          }
          return;
        }

        setBusy(true);

        try {
          const response = await client.run({
            kind: "submit-chat",
            message: submittedMessage,
            file: submittedFile,
          });
          if (response.kind !== "chat-response") throw new Error(messages.errors.unexpectedResponse);

          const item: ActiveWorkbenchItem = {
            kind: "chat",
            id: crypto.randomUUID(),
            title: submittedMessage.slice(0, 200),
            messages: [
              {
                id: crypto.randomUUID(),
                role: "user",
                content: persistedContent,
                createdAt: new Date().toISOString(),
                attachment: submittedFile ? localChatAttachment(submittedFile) : null,
              },
              {
                id: crypto.randomUUID(),
                role: "assistant",
                content: response.text,
                createdAt: new Date().toISOString(),
                attachment: null,
              },
            ],
          };
          setActiveItem(item);
          await saveHistory({
            id: item.id,
            service: "chat",
            title: item.title,
            upstreamId: null,
            status: "completed",
            result: response.text,
            prompt: persistedContent,
          });
          setMessage((current) => current === submittedMessage ? "" : current);
          setFile((current) => current === submittedFile ? null : current);
          if (submittedFile) setFileInputKey((key) => key + 1);
        } catch (requestError) {
          setError(errorMessage(requestError, messagesRef.current));
        } finally {
          setBusy(false);
        }

        return;
      }

      if (!file) return;
      const taskService = service;
      const uploadedFile = file;
      const title = (uploadedFile.name || "Untitled file").slice(0, 200);
      setBusy(true);

      try {
        const response = await client.run({
          kind: "submit-task",
          service: taskService,
          file: uploadedFile,
        });
        if (response.kind !== "task-work") throw new Error(messages.errors.unexpectedResponse);
        const item = activeTask(response.work);
        setActiveItem(item);
        await saveHistory({
          id: item.id,
          service: item.service,
          title: item.title,
          upstreamId: item.jobId,
          status: item.status,
          result: item.result || null,
          prompt: null,
        });
        if (client.taskBackend === "jobs") await loadHistory();
      } catch (requestError) {
        if (
          requestError instanceof WorkbenchClientError &&
          requestError.failure.kind === "duplicate-upload"
        ) {
          setDuplicateUpload({ service: taskService, file: uploadedFile, existing: requestError.failure.work });
        } else {
          setError(errorMessage(requestError, messagesRef.current));
        }
        if (
          requestError instanceof WorkbenchClientError &&
          requestError.failure.kind === "submission-unknown"
        ) {
          const unknownTask: ActiveWorkbenchItem = {
            kind: "task",
            service: taskService,
            id: crypto.randomUUID(),
            title,
            jobId: null,
            status: "submission-unknown",
            result: "",
            retryable: false,
          };
          setActiveItem(unknownTask);
          await loadHistory();
        }
      } finally {
        setBusy(false);
      }
    },
    [activeItem, activeTask, client, file, loadHistory, message, messages, saveHistory, service],
  );

  const runTaskAction = useCallback(
    async (kind: "refresh-status" | "load-result" | "retry-task" | "delete-task") => {
      if (activeItem?.kind !== "task" || !activeItem.jobId) return;

      if (
        kind === "retry-task" &&
        !activeItem.retryable
      ) return;

      setError("");
      setBusy(true);
      try {
        const response = await client.run({
          kind,
          service: activeItem.service,
          jobId: activeItem.jobId,
        });

        if (kind === "delete-task") {
          if (response.kind !== "task-deleted") throw new Error(messages.errors.unexpectedResponse);
          setActiveItem(null);
          await loadHistory();
          return;
        }

        if (response.kind !== "task-work") throw new Error(messages.errors.unexpectedResponse);
        const item = activeTask(response.work, activeItem);
        setActiveItem(item);
        await saveHistory({
          id: item.id,
          service: item.service,
          title: item.title,
          upstreamId: item.jobId,
          status: item.status,
          result: item.result || null,
          prompt: null,
        });
        if (client.taskBackend === "jobs") await loadHistory();
      } catch (requestError) {
        setError(errorMessage(requestError, messagesRef.current));
      } finally {
        setBusy(false);
      }
    },
    [activeItem, activeTask, client, loadHistory, messages, saveHistory],
  );

  const resolveDuplicateUpload = useCallback(async (choice: "open-existing" | "create-new" | "cancel") => {
    const pending = duplicateUpload;
    if (!pending) return;
    setDuplicateUpload(null);
    setError("");

    if (choice === "cancel") return;
    if (choice === "open-existing") {
      setActiveItem(activeTask(pending.existing));
      setFile(null);
      setFileInputKey((key) => key + 1);
      setSidebarOpen(false);
      return;
    }

    setBusy(true);
    try {
      const response = await client.run({
        kind: "submit-task",
        service: pending.service,
        file: pending.file,
        allowDuplicate: true,
      });
      if (response.kind !== "task-work") throw new Error(messagesRef.current.errors.unexpectedResponse);
      setActiveItem(activeTask(response.work));
      await saveHistory({
        id: response.work.id,
        service: response.work.service,
        title: response.work.title,
        upstreamId: response.work.jobId,
        status: response.work.status,
        result: response.work.result || null,
        prompt: null,
      });
      if (client.taskBackend === "jobs") await loadHistory();
    } catch (requestError) {
      setError(errorMessage(requestError, messagesRef.current));
    } finally {
      setBusy(false);
    }
  }, [activeTask, client, duplicateUpload, loadHistory, saveHistory]);

  const refreshRecentTasks = useCallback(() => {
    void loadHistory();
  }, [loadHistory]);

  const deleteConversation = useCallback(async () => {
    if (activeItem?.kind !== "chat" || !client.deleteConversation) return;
    setError("");
    setBusy(true);
    try {
      await client.deleteConversation(activeItem.id);
      setActiveItem(null);
      setMessage("");
      pendingChatMessage.current = null;
      await loadHistory();
    } catch (requestError) {
      setError(errorMessage(requestError, messagesRef.current));
    } finally {
      setBusy(false);
    }
  }, [activeItem, client, loadHistory]);

  const removeFile = useCallback(() => {
    setFile(null);
    setFileInputKey((key) => key + 1);
  }, []);

  return {
    service,
    setService: reset,
    file,
    setFile,
    removeFile,
    message,
    setMessage,
    activeItem,
    history,
    visibleHistory: history.filter((item) => item.service === service),
    historyHasMore: service !== "chat" && historyHasMore[service],
    busy,
    error,
    historyError,
    duplicateUpload,
    sidebarOpen,
    setSidebarOpen,
    fileInputKey,
    submit,
    runTaskAction,
    resolveDuplicateUpload,
    refreshRecentTasks,
    updateTaskHistoryFilter,
    loadMoreTaskHistory,
    deleteConversation,
    openHistory,
    reset,
  };
}
