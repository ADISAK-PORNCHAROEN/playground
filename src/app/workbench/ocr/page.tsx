import { WorkbenchScreen } from "@/features/workbench/workbench-screen";
import { OcrWorkspace } from "@/features/workbench/ocr-workspace";

export default function Page() {
  return <WorkbenchScreen initialService="ocr"><OcrWorkspace /></WorkbenchScreen>;
}
