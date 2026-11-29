import { createContext, useContext } from "react";
import type { WorkbenchLocale, WorkbenchMessages } from "./messages";
import type { useWorkbench } from "./use-workbench";

export type Confirmation = "delete-chat" | "delete-task" | "retry-task";
type WorkbenchContextValue = {
  state: ReturnType<typeof useWorkbench>;
  messages: WorkbenchMessages;
  locale: WorkbenchLocale;
  taskBackend: "demo" | "jobs";
  persistentChat: boolean;
  requestConfirmation: (confirmation: Confirmation) => void;
};

export const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

export function useWorkbenchContext(): WorkbenchContextValue {
  const context = useContext(WorkbenchContext);
  if (!context) throw new Error("Workbench context is unavailable");
  return context;
}
