"use client";

import { useEffect, useState } from "react";
import { UiIcon } from "@/components/ui/icon";
import { demoWorkbenchClient, playgroundWorkbenchClient } from "./client";
import {
  isWorkbenchLocale,
  workbenchMessageCatalog,
  type WorkbenchLocale,
  type WorkbenchMessageCatalog,
} from "./messages";
import type { WorkbenchClient } from "./model";
import { useWorkbench } from "./use-workbench";
import { ChatPanel, TaskPanel, WorkbenchSidebar } from "./workbench-widgets";

type WorkbenchScreenProps = {
  client?: WorkbenchClient;
  messageCatalog?: WorkbenchMessageCatalog;
};

const localeStorageKey = "playground.locale";
const configuredWorkbenchClient =
  process.env.NEXT_PUBLIC_WORKBENCH_DURABLE === "1"
    ? playgroundWorkbenchClient
    : demoWorkbenchClient;

function readStoredLocale(): WorkbenchLocale {
  try {
    const value = window.localStorage.getItem(localeStorageKey);
    return isWorkbenchLocale(value) ? value : "en";
  } catch {
    return "en";
  }
}

function storeLocale(locale: WorkbenchLocale): void {
  try {
    window.localStorage.setItem(localeStorageKey, locale);
  } catch {
    return;
  }
}

export function WorkbenchScreen({
  client = configuredWorkbenchClient,
  messageCatalog = workbenchMessageCatalog,
}: WorkbenchScreenProps) {
  const [locale, setLocale] = useState<WorkbenchLocale>("en");
  useEffect(() => {
    queueMicrotask(() => setLocale(readStoredLocale()));
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    return () => {
      document.documentElement.lang = "en";
    };
  }, [locale]);

  const messages = messageCatalog[locale];
  const taskBackend = client.taskBackend ?? "demo";
  const persistentChat = client.chatBackend === "conversations";
  const durableMode = taskBackend === "jobs" || persistentChat;
  const state = useWorkbench(client, messages);
  const current = messages.tools[state.service];

  function selectLocale(nextLocale: WorkbenchLocale) {
    setLocale(nextLocale);
    storeLocale(nextLocale);
  }

  return (
    <main className="app-shell" lang={locale}>
      <WorkbenchSidebar
        service={state.service}
        locale={locale}
        history={state.visibleHistory}
        activeItem={state.activeItem}
        busy={state.busy}
        showSignOut={durableMode}
        open={state.sidebarOpen}
        messages={messages}
        onLocaleChange={selectLocale}
        onNew={() => state.reset(state.service)}
        onSelectService={state.setService}
        onOpenHistory={state.openHistory}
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
          {state.service === "chat" ? (
            <ChatPanel
              persistentChat={persistentChat}
              activeItem={state.activeItem}
              message={state.message}
              file={state.file}
              fileInputKey={state.fileInputKey}
              busy={state.busy}
              error={state.error}
              messages={messages}
              onSubmit={state.submit}
              onMessageChange={state.setMessage}
              onFileChange={state.setFile}
              onRemoveFile={state.removeFile}
              onDeleteConversation={() => {
                if (!window.confirm(messages.chat.deleteConversationConfirm)) return;
                void state.deleteConversation();
              }}
            />
          ) : (
            <TaskPanel
              locale={locale}
              service={state.service}
              taskBackend={taskBackend}
              activeItem={state.activeItem}
              file={state.file}
              fileInputKey={state.fileInputKey}
              busy={state.busy}
              error={state.error}
              messages={messages}
              onSubmit={state.submit}
              onFileChange={state.setFile}
              onRunTaskAction={(kind) => {
                if (
                  kind === "retry-task" &&
                  !window.confirm(messages.task.retryConfirm)
                ) return;
                if (
                  kind === "delete-task" &&
                  !window.confirm(messages.task.deleteConfirm)
                ) return;
                void state.runTaskAction(kind);
              }}
              onRefreshRecentTasks={state.refreshRecentTasks}
            />
          )}
        </div>
      </section>
    </main>
  );
}
