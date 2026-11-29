import Link from "next/link";
import { UiIcon } from "@/components/ui/icon";
import { signOutFromWorkbench } from "./sign-out-action";
import { englishWorkbenchMessages, type WorkbenchLocale, type WorkbenchMessages } from "./messages";
import type { ActiveWorkbenchItem, WorkbenchHistoryItem, WorkbenchService } from "./model";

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
