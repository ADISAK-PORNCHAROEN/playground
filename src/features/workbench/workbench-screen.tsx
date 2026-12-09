"use client";

import { UiIcon } from "@/components/ui/icon";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { demoWorkbenchClient, playgroundWorkbenchClient } from "./client";
import {
  workbenchMessageCatalog,
  type WorkbenchMessageCatalog,
} from "./messages";
import { isWorkbenchService, type WorkbenchClient, type WorkbenchService } from "./model";
import { useWorkbench } from "./use-workbench";
import { useWorkbenchLocale } from "./use-workbench-locale";
import { WorkbenchContext, type Confirmation } from "./workbench-context";
import { WorkbenchSidebar } from "./workbench-sidebar";

type WorkbenchScreenProps = {
  client?: WorkbenchClient;
  messageCatalog?: WorkbenchMessageCatalog;
  initialService?: WorkbenchService;
  children: ReactNode;
};

const configuredWorkbenchClient =
  process.env.NEXT_PUBLIC_WORKBENCH_DURABLE === "1"
    ? playgroundWorkbenchClient
    : demoWorkbenchClient;

export function WorkbenchScreen({
  client = configuredWorkbenchClient,
  messageCatalog = workbenchMessageCatalog,
  initialService = "chat",
  children,
}: WorkbenchScreenProps) {
  const router = useRouter();
  useEffect(() => {
    if (window.location.pathname !== "/workbench") return;
    const legacyService = window.location.hash.slice(1);
    if (isWorkbenchService(legacyService)) router.replace(`/workbench/${legacyService}`);
  }, [router]);
  const { locale, selectLocale } = useWorkbenchLocale();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  const messages = messageCatalog[locale];
  const taskBackend = client.taskBackend ?? "demo";
  const persistentChat = client.chatBackend === "conversations";
  const durableMode = taskBackend === "jobs" || persistentChat;
  const state = useWorkbench(client, messages, initialService);
  const current = messages.tools[state.service];
  const retryingPartialOcr = confirmation === "retry-task" &&
    state.activeItem?.kind === "task" &&
    state.activeItem.service === "ocr" &&
    state.activeItem.status === "partially-completed";

  return (
    <main className="app-shell" lang={locale}>
      <WorkbenchSidebar
        service={state.service}
        locale={locale}
        history={state.visibleHistory}
        serverFiltered={client.searchTaskHistory !== undefined}
        historyHasMore={state.historyHasMore}
        activeItem={state.activeItem}
        busy={state.busy}
        showSignOut={durableMode}
        open={state.sidebarOpen}
        messages={messages}
        onLocaleChange={selectLocale}
        onNew={() => state.reset(state.service)}
        onSelectService={(service) => {
          router.push(`/workbench/${service}`);
        }}
        onOpenHistory={state.openHistory}
        onHistoryFilterChange={state.updateTaskHistoryFilter}
        onLoadMoreHistory={state.loadMoreTaskHistory}
        onClose={() => state.setSidebarOpen(false)}
      />
      <section className="app-main">
        <header className="app-header">
          <div>
            <button
              className="icon-button mobile-menu"
              type="button"
              onClick={() => state.setSidebarOpen(true)}
              aria-label={messages.navigation.openSidebar}
            >
              <UiIcon name="menu" />
            </button>
            <span className="breadcrumb">
              {messages.navigation.workspace} <span>/</span> <strong>{current.title}</strong>
            </span>
          </div>
        </header>
        <div className={`tool-content ${state.service === "chat" ? "chat-content" : "file-content"}`}>
          {state.historyError && <p className="history-alert" role="alert">{state.historyError}</p>}
          <WorkbenchContext.Provider value={{ state, messages, locale, taskBackend, persistentChat, requestConfirmation: setConfirmation }}>
            {children}
          </WorkbenchContext.Provider>
        </div>
      </section>
      {confirmation && <ConfirmDialog
        title={confirmation === "delete-chat" ? messages.chat.deleteConversation : confirmation === "delete-task" ? messages.task.deleteTask : retryingPartialOcr ? messages.task.retryPartialOcr : messages.task.retryTask}
        description={confirmation === "delete-chat" ? messages.chat.deleteConversationConfirm : confirmation === "delete-task" ? messages.task.deleteConfirm : retryingPartialOcr ? messages.task.retryPartialOcrConfirm : messages.task.retryConfirm}
        confirmLabel={confirmation === "delete-chat" ? messages.chat.deleteConversation : confirmation === "delete-task" ? messages.task.deleteTask : retryingPartialOcr ? messages.task.retryPartialOcr : messages.task.retryTask}
        cancelLabel={locale === "th" ? "ยกเลิก" : "Cancel"}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => {
          const action = confirmation;
          setConfirmation(null);
          if (action === "delete-chat") void state.deleteConversation();
          else void state.runTaskAction(action);
        }}
      />}
    </main>
  );
}
