// Shared by the browser and command schema: count normalized Unicode code points.
export const normalizeWorkspaceName = (value: string): string =>
  value.normalize('NFC').trim();
export const workspaceNameLength = (value: string): number =>
  Array.from(normalizeWorkspaceName(value)).length;
export function workspaceNameError(value: string) {
  const length = workspaceNameLength(value);
  return length === 0
    ? 'workspace.create.error_empty'
    : length > 80
      ? 'workspace.create.error_long'
      : undefined;
}
