import Link from "next/link";
import { SttReview } from "./stt-review";
import { useEffect, useRef, type FormEventHandler } from "react";
import { UiIcon } from "@/components/ui/icon";
import { signOutFromWorkbench } from "./sign-out-action";
import { englishWorkbenchMessages, type WorkbenchLocale, type WorkbenchMessages } from "./messages";
import type { ActiveWorkbenchItem, WorkbenchHistoryItem, WorkbenchService } from "./model";
import { OcrReview } from "./ocr-review";
import { TaskProgress } from "./task-progress";

type SidebarProps = {
  service: WorkbenchService;
  history: WorkbenchHistoryItem[];
  activeItem: ActiveWorkbenchItem | null;
  busy: boolean;
  showSignOut: boolean;
  open: boolean;
  locale: WorkbenchLocale;
  messages?: WorkbenchMessages;
  onNew: () => void;
  onLocaleChange: (locale: WorkbenchLocale) => void;
  onSelectService: (service: WorkbenchService) => void;
  onOpenHistory: (item: WorkbenchHistoryItem) => void;
  onClose: () => void;
};

const toolIcons = {
  chat: "chat",
  ocr: "ocr",
  stt: "stt",
} as const;

function ChatImagePreview({ file, message = false }: { file: File; message?: boolean }) {
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const preview = URL.createObjectURL(file);
    const element = previewRef.current;
    if (element) element.style.backgroundImage = `url("${preview}")`;
    return () => {
      URL.revokeObjectURL(preview);
      if (element) element.style.backgroundImage = "";
    };
  }, [file]);

  return <div ref={previewRef} className={"attached-image-preview " + (message ? "message-image-preview" : "")} role="img" aria-label={"Preview of " + file.name} />;
}

export function WorkbenchSidebar({
  service,
  history,
  activeItem,
  busy,
  showSignOut,
  open,
  locale,
  messages = englishWorkbenchMessages,
  onNew,
  onLocaleChange,
  onSelectService,
  onOpenHistory,
  onClose,
}: SidebarProps) {
  const navigationLabel = service === "chat" ? messages.navigation.recentChats : messages.navigation.recentTasks;
  const recentHistoryLabel = service === "chat" ? messages.navigation.recentChatsEmpty : messages.navigation.recentTasksEmpty;

  return (
    <>
      <aside className={`app-sidebar ${open ? "is-open" : ""}`} aria-label={messages.navigation.sidebarLabel}>
        <div className="sidebar-brand">
          <Link className="app-brand" href="/">
            <span className="app-logo">✳</span>
            <span>
              playground<small>{messages.navigation.brandTagline}</small>
            </span>
          </Link>
          <button className="icon-button sidebar-close" type="button" onClick={onClose} aria-label={messages.navigation.closeSidebar}>
            ×
          </button>
        </div>
        <button type="button" className="new-work" disabled={busy} onClick={onNew}>
          <UiIcon name="plus" />
          {service === "chat" ? messages.navigation.newChat : messages.navigation.newTask}
          <span>⌘ N</span>
        </button>
        <div className="sidebar-label">{messages.navigation.workspaceSection}</div>
        <nav className="app-nav" aria-label={messages.navigation.toolsAriaLabel}>
          {(["chat", "ocr", "stt"] as const).map((item) => (
            <button
              type="button"
              key={item}
              className={service === item ? "selected" : ""}
              aria-pressed={service === item}
              disabled={busy}
              onClick={() => onSelectService(item)}
            >
              <UiIcon name={toolIcons[item]} />
              <span>{messages.tools[item].title}</span>
              {service === item && <span className="selected-mark" />}
            </button>
          ))}
        </nav>
        <div className="history-head">
          <span>{navigationLabel}</span>
          <span>{history.length}</span>
        </div>
        <div className="history-list">
          {history.length ? (
            history.map((item) => (
              <button
                key={item.id}
                className={`history-item ${activeItem?.id === item.id ? "current" : ""}`}
                type="button"
                disabled={busy}
                onClick={() => onOpenHistory(item)}
              >
                <UiIcon name={toolIcons[item.service]} />
                <span>{item.title}</span>
              </button>
            ))
          ) : (
            <p className="history-empty">
              {messages.navigation.noHistoryYet}<br />{recentHistoryLabel}
            </p>
          )}
        </div>
        <div className="sidebar-label">{messages.navigation.language}</div>
        <nav className="app-nav" aria-label={messages.navigation.language}>
          <button
            type="button"
            className={locale === "en" ? "selected" : ""}
            aria-pressed={locale === "en"}
            onClick={() => onLocaleChange("en")}
          >
            <span>{messages.navigation.english}</span>
            {locale === "en" && <span className="selected-mark" />}
          </button>
          <button
            type="button"
            className={locale === "th" ? "selected" : ""}
            aria-pressed={locale === "th"}
            onClick={() => onLocaleChange("th")}
          >
            <span>{messages.navigation.thai}</span>
            {locale === "th" && <span className="selected-mark" />}
          </button>
        </nav>
        <div className="sidebar-bottom">
          <div className="avatar">P</div>
          <div>
            <strong>{messages.navigation.personalWorkspace}</strong>
            {showSignOut && (
              <form action={signOutFromWorkbench}>
                <button className="text-action" type="submit">
                  {messages.navigation.signOut}
                </button>
              </form>
            )}
          </div>
          <Link href="/" aria-label={messages.navigation.backToOverview}>
            ↗
          </Link>
        </div>
      </aside>
      {open && <button className="sidebar-backdrop" aria-label={messages.navigation.closeSidebar} onClick={onClose} />}
    </>
  );
}

type ChatPanelProps = {
  persistentChat: boolean;
  activeItem: ActiveWorkbenchItem | null;
  message: string;
  file: File | null;
  fileInputKey: number;
  busy: boolean;
  error: string;
  messages: WorkbenchMessages;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onMessageChange: (value: string) => void;
  onFileChange: (file: File | null) => void;
  onRemoveFile: () => void;
  onDeleteConversation: () => void;
};

export function ChatPanel({
  persistentChat,
  activeItem,
  message,
  file,
  fileInputKey,
  busy,
  error,
  messages,
  onSubmit,
  onMessageChange,
  onFileChange,
  onRemoveFile,
  onDeleteConversation,
}: ChatPanelProps) {
  const currentConversation = activeItem?.kind === "chat" ? activeItem : null;
  const conversationMessages = currentConversation?.messages ?? [];

  return (
    <>
      <div className="chat-stage" aria-live="polite">
        {(!currentConversation || conversationMessages.length === 0) && !busy && (
          <div className="chat-welcome">
            <div className="chat-welcome-icon">
              <UiIcon name="chat" />
            </div>
            <h1>{messages.chat.welcomeTitle}</h1>
            <p>{persistentChat ? messages.chat.persistentWelcomeDescription : messages.chat.welcomeDescription}</p>
          </div>
        )}
        {persistentChat && currentConversation && (
          <button className="text-action" type="button" disabled={busy} onClick={onDeleteConversation}>
            {messages.chat.deleteConversation}
          </button>
        )}
        {currentConversation && conversationMessages.length > 0 && (
          <div className="conversation">
            {conversationMessages.map((message) => message.role === "user" ? (
              <div className="user-turn" key={message.id}>
                <span className="turn-label">{messages.chat.userLabel}</span>
                <div className="user-message">
                  {message.attachment && (
                    <div className="user-attachment-preview">
                      {message.attachment.mediaType.startsWith("image/") ? (
                        message.attachment.previewFile ? (
                          <ChatImagePreview file={message.attachment.previewFile} message />
                        ) : (
                          // The owner-authorized route is private and cannot use a public image optimizer URL.
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={"/api/conversations/" + encodeURIComponent(currentConversation.id) + "/messages/" + encodeURIComponent(message.id) + "/attachment"}
                            alt={message.attachment.filename}
                            loading="lazy"
                          />
                        )
                      ) : (
                        <div className="user-attachment-document">
                          <UiIcon name="ocr" />
                          <span>{message.attachment.filename}</span>
                        </div>
                      )}
                    </div>
                  )}
                  {message.content}
                </div>
              </div>
            ) : (
              <div className="assistant-turn" key={message.id}>
                <div className="assistant-avatar">
                  <UiIcon name="chat" />
                </div>
                <div>
                  <span className="turn-label">{messages.chat.assistantLabel}</span>
                  <p>{message.content}</p>
                  <button className="text-action" type="button" onClick={() => void navigator.clipboard.writeText(message.content)}>
                    {messages.chat.copyResponse}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {busy && <div className="chat-pending" role="status">{messages.chat.pending}</div>}
        {error && <p className="inline-error" role="alert">{error}</p>}
      </div>
      <form className="chat-composer-wrap" onSubmit={onSubmit}>
        <div className="chat-composer">
          <textarea
            id="message"
            aria-label={messages.chat.messageLabel}
            value={message}
            disabled={busy}
            onChange={(event) => onMessageChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={messages.chat.messagePlaceholder}
            required
            maxLength={10000}
          />
          {file && (
            <div className="attached-file">
              {file.type.startsWith("image/") ? <ChatImagePreview file={file} /> : <div className="attached-image-placeholder" aria-hidden="true"><UiIcon name="ocr" /></div>}
              <div className="attached-file-details">
                <span>{file.name}</span>
                <small>{file.type || "Document"}</small>
              </div>
              <button type="button" disabled={busy} onClick={onRemoveFile} aria-label={messages.chat.removeAttachment}>×</button>
            </div>
          )}
          <div className="composer-actions">
            <label className="attach-button" htmlFor="chat-file" title={messages.chat.attachFile}>
              <UiIcon name="plus" />
              <span>{messages.chat.attachLabel}</span>
            </label>
            <input
              key={fileInputKey}
              className="visually-hidden"
              id="chat-file"
              type="file"
              disabled={busy}
              accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
              onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
            />
            <button className="send-button" type="submit" disabled={busy || !message.trim()} aria-label={messages.tools.chat.actionLabel}>
              <UiIcon name="arrow" />
            </button>
          </div>
        </div>
        <p className="composer-note">
          {persistentChat ? messages.chat.persistentMemoryNotice : messages.chat.memoryNotice}
          {" "}{persistentChat ? messages.chat.attachmentHint : messages.chat.demoAttachmentHint}
        </p>
      </form>
    </>
  );
}

type TaskPanelProps = {
  locale: string;
  service: Exclude<WorkbenchService, "chat">;
  taskBackend: "demo" | "jobs";
  activeItem: ActiveWorkbenchItem | null;
  file: File | null;
  fileInputKey: number;
  busy: boolean;
  error: string;
  messages: WorkbenchMessages;
  onSubmit: ChatPanelProps["onSubmit"];
  onFileChange: ChatPanelProps["onFileChange"];
  onRunTaskAction: (
    kind: "refresh-status" | "load-result" | "retry-task" | "delete-task",
  ) => void;
  onRefreshRecentTasks: () => void;
};

export function TaskPanel({
  locale,
  service,
  taskBackend,
  activeItem,
  file,
  fileInputKey,
  busy,
  error,
  messages,
  onSubmit,
  onFileChange,
  onRunTaskAction,
  onRefreshRecentTasks,
}: TaskPanelProps) {
  const currentTask = activeItem?.kind === "task" && activeItem.service === service ? activeItem : null;
  const copy = messages.tools[service];
  const result = currentTask?.result ?? "";
  const partial = currentTask?.status === "partially-completed";
  const showResultActions =
    taskBackend === "demo" || currentTask?.status === "completed" || partial;

  return (
    <>
      <div className="file-page-heading">
        <div className={`file-heading-icon ${service}`}>
          <UiIcon name={service} />
        </div>
        <div>
          <h1>{copy.title}</h1>
          <p>{copy.subtitle}</p>
        </div>
      </div>
      <div className="file-layout">
        <section className="file-work-area">
          <div className="file-section-heading">
            <div>
              <h2>{currentTask ? messages.task.currentTask : messages.task.uploadFile}</h2>
              <p>{currentTask ? currentTask.title : messages.task.chooseFileDescription}</p>
            </div>
            <span className="format-badge">{copy.badge}</span>
          </div>
          <form onSubmit={onSubmit}>
            <label className="drop-area" htmlFor="file">
              <span className="drop-icon"><UiIcon name="upload" /></span>
              <strong>{file ? file.name : messages.task.chooseFile}</strong>
              <span>{copy.fileHint}</span>
              <span className="browse-button">{messages.task.browseFiles}</span>
            </label>
            <input
              key={fileInputKey}
              className="visually-hidden"
              id="file"
              type="file"
              accept={service === "ocr" ? ".pdf,.png,.jpg,.jpeg" : "audio/*,.mp4,video/mp4"}
              onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
              required
            />
            <div className="file-action-row">
              <span>{messages.task.filesSentNotice}</span>
              <button className="app-submit" disabled={busy}>
                {busy ? messages.task.working : copy.actionLabel}
                <UiIcon name="arrow" />
              </button>
            </div>
          </form>
          {error && <p className="inline-error" role="alert">{error}</p>}
          {currentTask && (
            <div className="task-status">
              <div>
                <span className="app-label">{messages.task.status}</span>
                <strong>{messages.task.statusLabels[currentTask.status]}</strong>
                {currentTask.status === "submission-unknown" && (
                  <small>{messages.task.submissionUnknownDescription}</small>
                )}
                {currentTask.jobId && <small>{currentTask.jobId}</small>}
              </div>
              <div className="app-actions">
                {currentTask.jobId ? (
                  <>
                    <button type="button" onClick={() => onRunTaskAction("refresh-status")} disabled={busy}>
                      {messages.task.refreshStatus}
                    </button>
                    {showResultActions && (
                      <button type="button" onClick={() => onRunTaskAction("load-result")} disabled={busy}>
                        {messages.task.viewResult}
                      </button>
                    )}
                    {taskBackend === "jobs" && currentTask.status === "failed" && (
                      <button type="button" onClick={() => onRunTaskAction("retry-task")} disabled={busy}>
                        {messages.task.retryTask}
                      </button>
                    )}
                    {taskBackend === "jobs" && (
                      <button type="button" onClick={() => onRunTaskAction("delete-task")} disabled={busy}>
                        {messages.task.deleteTask}
                      </button>
                    )}
                  </>
                ) : currentTask.status === "submission-unknown" ? (
                  <button type="button" onClick={onRefreshRecentTasks} disabled={busy}>
                    {messages.task.refreshRecentTasks}
                  </button>
                ) : null}
              </div>
            </div>
          )}
          {taskBackend === "jobs" && currentTask && (
            <TaskProgress service={service} status={currentTask.status} copy={messages.task.progress} />
          )}
        </section>
        <section className="result-pane">
          {service === "stt" && taskBackend === "jobs" && currentTask?.status === "completed" && <SttReview key={currentTask.id} id={currentTask.id} thai={messages.navigation.language === "ภาษา"} video={currentTask.title.toLowerCase().endsWith(".mp4")} />}
          <div className="result-pane-header">
            <div>
              <h2>{messages.task.result}</h2>
              <p>
                {result
                  ? partial ? messages.task.partialResult : messages.task.resultReady
                  : currentTask?.status === "completed"
                    ? messages.task.resultUnavailable
                    : messages.task.resultPending}
              </p>
            </div>
            {result && showResultActions && !(service === "ocr" && taskBackend === "jobs") && (
              <div className="app-actions">
                <button type="button" onClick={() => void navigator.clipboard.writeText(result)}>{messages.task.copy}</button>
                <a href={`data:text/plain;charset=utf-8,${encodeURIComponent(result)}`} download={`${service}-result.txt`}>
                  {messages.task.downloadText}
                </a>
              </div>
            )}
          </div>
          {service === "ocr" && taskBackend === "jobs" && currentTask?.jobId && showResultActions ? (
            <OcrReview key={currentTask.jobId} id={currentTask.jobId} locale={locale} />
          ) : result ? (
            <pre>{result}</pre>
          ) : (
            <div className="result-empty">
              <UiIcon name={service} />
              <strong>{messages.task.resultEmptyTitle}</strong>
              <span>{messages.task.resultEmptyDescription}</span>
            </div>
          )}
        </section>
      </div>
      <p className="workspace-notice">{messages.task.historyNotice}</p>
    </>
  );
}
