import type { TaskStatus, TaskService } from "./model";
import type { WorkbenchMessages } from "./messages";

const progressStages = ["queued", "submitting", "running", "capturing", "completed"] as const;

type ProgressStage = (typeof progressStages)[number];
type StageState = "complete" | "current" | "pending";

type TaskProgressProps = {
  service: TaskService;
  status: TaskStatus;
  copy: WorkbenchMessages["task"]["progress"];
};

function stageLabel(stage: ProgressStage, service: TaskService, copy: TaskProgressProps["copy"]): string {
  if (stage === "running") return copy.stages.processing[service];
  return copy.stages[stage];
}

export function TaskProgress({ service, status, copy }: TaskProgressProps) {
  if (status === "failed" || status === "submission-unknown" || status === "unknown") {
    return (
      <section className={`task-progress task-progress-${status}`} role="status" aria-live="polite">
        <strong>{copy.title}</strong>
        <p>{copy.descriptions[status]}</p>
      </section>
    );
  }

  const completed = status === "completed" || status === "partially-completed";
  const normalizedStatus: ProgressStage = status === "partially-completed" ? "completed" : status;
  const activeIndex = progressStages.indexOf(normalizedStatus);

  return (
    <section className="task-progress" aria-label={copy.title}>
      <p className="task-progress-description" role="status" aria-live="polite">
        {copy.descriptions[status]}
      </p>
      <ol className="task-progress-steps">
        {progressStages.map((stage, index) => {
          const state: StageState = completed || index < activeIndex
            ? "complete"
            : index === activeIndex
              ? "current"
              : "pending";

          return (
            <li className="task-progress-step" data-state={state} key={stage} aria-current={state === "current" ? "step" : undefined}>
              <span className="task-progress-marker" aria-hidden="true" />
              <span>{stageLabel(stage, service, copy)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
