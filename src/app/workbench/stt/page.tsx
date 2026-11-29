import { WorkbenchScreen } from "@/features/workbench/workbench-screen";
import { SttWorkspace } from "@/features/workbench/stt-workspace";

export default function Page() {
  return <WorkbenchScreen initialService="stt"><SttWorkspace /></WorkbenchScreen>;
}
