import { defineStateMachine } from '@kitbase/sdk';

export const taskStatuses = ['todo', 'doing', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof taskStatuses)[number];

const allowed: Record<TaskStatus, readonly TaskStatus[]> = {
  todo: ['doing', 'done', 'cancelled'],
  doing: ['done', 'cancelled'],
  done: ['todo'],
  cancelled: ['todo'],
};

/**
 * The only definition of task status edges (ADR-019 §2): the manifest declares
 * it for the generated board and the status command re-checks it.
 */
export const taskStatusMachine = defineStateMachine({
  entity: 'tasks.task',
  field: 'status',
  transitions: taskStatuses.flatMap((from) =>
    allowed[from].map((to) => ({
      from,
      to,
      command: 'tasks.change_task_status',
      idInput: 'taskId',
      toInput: 'status',
      expectedFromInput: 'expectedStatus',
    })),
  ),
});
export const taskStatusMachineName = 'status';

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return taskStatusMachine.transitions.some(
    (transition) => transition.from === from && transition.to === to,
  );
}
