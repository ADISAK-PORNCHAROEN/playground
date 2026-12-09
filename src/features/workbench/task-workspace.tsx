"use client";

import type { TaskService } from "./model";
import { TaskPanel } from "./task-panel";
import { useWorkbenchContext } from "./workbench-context";

export function TaskWorkspace({ service }: { service: TaskService }) {
  const { state, locale, taskBackend, messages, requestConfirmation } = useWorkbenchContext();
  return <TaskPanel
    locale={locale}
    service={service}
    taskBackend={taskBackend}
    activeItem={state.activeItem}
    duplicateCandidate={state.duplicateUpload?.existing ?? null}
    file={state.file}
    fileInputKey={state.fileInputKey}
    busy={state.busy}
    error={state.error}
    messages={messages}
    onSubmit={state.submit}
    onFileChange={state.setFile}
    onRunTaskAction={(kind) => {
      if (kind === "retry-task" || kind === "delete-task") requestConfirmation(kind);
      else void state.runTaskAction(kind);
    }}
    onRefreshRecentTasks={state.refreshRecentTasks}
    onResolveDuplicate={state.resolveDuplicateUpload}
  />;
}
