import { WorkbenchScreen } from "@/features/workbench/workbench-screen";
import { ChatWorkspace } from "@/features/workbench/chat-workspace";

export default function Page() {
  return <WorkbenchScreen initialService="chat"><ChatWorkspace /></WorkbenchScreen>;
}
