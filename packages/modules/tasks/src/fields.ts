export const taskStatuses = ['todo', 'doing', 'done', 'cancelled'] as const;
export type TaskStatus = (typeof taskStatuses)[number];

const transitions: Record<TaskStatus, readonly TaskStatus[]> = {
  todo: ['doing', 'done', 'cancelled'],
  doing: ['done', 'cancelled'],
  done: ['todo'],
  cancelled: ['todo'],
};
export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return transitions[from].includes(to);
}
