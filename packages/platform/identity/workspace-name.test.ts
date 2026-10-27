import { expect, it } from 'vitest';
import {
  normalizeWorkspaceName,
  workspaceNameLength,
  workspaceNameError,
} from './workspace-name.js';
it('normalizes NFC, trims and counts code points consistently', () => {
  expect(normalizeWorkspaceName('  Tiệm  ')).toBe('Tiệm');
  expect(workspaceNameLength('a\u0301'.repeat(80))).toBe(80);
  expect(workspaceNameError('   ')).toBe('workspace.create.error_empty');
  expect(workspaceNameError('😀'.repeat(80))).toBeUndefined();
  expect(workspaceNameError('😀'.repeat(81))).toBe(
    'workspace.create.error_long',
  );
});
