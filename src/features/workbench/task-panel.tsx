import { UiIcon } from "@/components/ui/icon";
import { FileInput } from "@/components/ui/file-input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { OcrReview } from "./ocr-review";
import { SttReview } from "./stt-review";
import { TaskProgress } from "./task-progress";
import type { WorkbenchMessages } from "./messages";
import type { ActiveWorkbenchItem, WorkbenchService, WorkbenchTask } from "./model";
import type { ChatPanelProps } from "./chat-panel";

type TaskPanelProps = {
  locale: string;
  service: Exclude<WorkbenchService, "chat">;
  taskBackend: "demo" | "jobs";
  activeItem: ActiveWorkbenchItem | null;
  duplicateCandidate: WorkbenchTask | null;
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
  onResolveDuplicate: (choice: "open-existing" | "create-new" | "cancel") => void;
};

export function TaskPanel({
  locale,
  service,
  taskBackend,
  activeItem,
  duplicateCandidate,
  file,
  fileInputKey,
  busy,
  error,
  messages,
  onSubmit,
  onFileChange,
  onRunTaskAction,
  onRefreshRecentTasks,
  onResolveDuplicate,
}: TaskPanelProps) {
  const currentTask = activeItem?.kind === "task" && activeItem.service === service ? activeItem : null;
  const copy = messages.tools[service];
  const result = currentTask?.result ?? "";
  const partial = currentTask?.status === "partially-completed";
  const showResultActions =
    taskBackend === "demo" || currentTask?.status === "completed" || partial || Boolean(currentTask?.result);
  const duplicate = duplicateCandidate?.service === service ? duplicateCandidate : null;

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
            <FileInput
              key={fileInputKey}
              className="visually-hidden"
              id="file"
              accept={service === "ocr" ? ".pdf,.png,.jpg,.jpeg" : "audio/*,.mp4,video/mp4"}
              onFileChange={onFileChange}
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
                    {taskBackend === "jobs" && currentTask.retryable && (currentTask.status === "failed" || (service === "ocr" && partial)) && (
                      <button type="button" onClick={() => onRunTaskAction("retry-task")} disabled={busy}>
                        {service === "ocr" && partial ? messages.task.retryPartialOcr : messages.task.retryTask}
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
      {duplicate && <ConfirmDialog
        title={messages.task.duplicateFoundTitle}
        description={`${messages.task.duplicateFoundDescription} ${duplicate.title}`}
        confirmLabel={messages.task.openExistingWork}
        alternativeLabel={messages.task.createAnotherWork}
        cancelLabel={messages.task.cancelDuplicateUpload}
        onCancel={() => onResolveDuplicate("cancel")}
        onAlternative={() => onResolveDuplicate("create-new")}
        onConfirm={() => onResolveDuplicate("open-existing")}
      />}
    </>
  );
}
