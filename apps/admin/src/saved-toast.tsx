// C03 undo from a save toast: propose the inverse draft, then approve it.
// Shared by the form, the board and cell saves (C05-S18).
import { useRef, useState } from 'react';
import { z } from 'zod';
import { Button } from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { rejectionText as rejectionCopy } from './cell-edit.js';
import { vi } from './i18n/vi.js';

type Schema = WorkspaceSchema;
const copy = vi as Readonly<Partial<Record<string, string>>>;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

const undoResult = z.object({
  status: z.string(),
  id: z.string().optional(),
  code: z.string().optional(),
  details: z
    .object({ referencedBy: z.array(z.string()).optional() })
    .optional(),
});
/** C03 undo from the save toast: propose the inverse draft, then approve it. */
export function SavedToast({
  workspaceId,
  runId,
  schema,
  onUndone,
  onClose,
  text = vi['admin.saved'],
  staleText,
  invalidate = true,
}: {
  workspaceId: string;
  runId: string;
  schema: Schema;
  onUndone: () => void;
  onClose: () => void;
  // The board reuses this C03 undo toast for a moved card (C05-S11).
  text?: string;
  /** C05-S18: the record was edited again after this run (`admin.undo_stale`). */
  staleText?: string | undefined;
  /** A cell undo re-reads its own row; it must not reload the whole list (T8). */
  invalidate?: boolean;
}) {
  const [message, setMessage] = useState<string>(text);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const running = useRef(false);
  const post = async (path: string) => {
    const response = await fetch(`/api/w/${workspaceId}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    return undoResult.parse(await response.json());
  };
  const blocked = (result: z.infer<typeof undoResult>) => {
    // ADR-019 §4: entity names become labels only for metadata the actor sees.
    const labels = [
      ...new Set(
        (result.details?.referencedBy ?? []).flatMap((entity) => {
          const key = schema.modules
            .flatMap((module) => module.views)
            .find((view) => view.entity === entity)?.labelKey;
          return key && copy[key] ? [copy[key]] : [];
        }),
      ),
    ];
    if (!labels.length && staleText && result.code === 'command.undo_conflict')
      return staleText;
    return labels.length
      ? fill(vi['admin.undo_blocked'], { type: labels.join(', ') })
      : (rejectionCopy(result.code) ?? vi['commands.undo.unavailable']);
  };
  async function undo() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      let result = await post(`/runs/${encodeURIComponent(runId)}/undo`);
      if (result.status === 'draft' && result.id)
        result = await post(
          `/changesets/${encodeURIComponent(result.id)}/apply`,
        );
      if (result.status === 'applied') {
        setMessage(vi['admin.undone']);
        setDone(true);
        if (invalidate)
          window.dispatchEvent(
            new CustomEvent('workspace-metadata-invalidated', {
              detail: { workspaceId },
            }),
          );
        onUndone();
      } else if (result.status === 'rejected') setMessage(blocked(result));
      else setMessage(vi['commands.undo.unavailable']);
    } catch {
      setMessage(vi['common.offline']);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="toast record-toast" role="status">
      <p>{message}</p>
      <div>
        {!done && (
          <Button disabled={busy} onClick={() => void undo()}>
            {vi['admin.undo']}
          </Button>
        )}
        <Button tone="ghost" onClick={onClose}>
          {vi['common.close']}
        </Button>
      </div>
    </div>
  );
}
