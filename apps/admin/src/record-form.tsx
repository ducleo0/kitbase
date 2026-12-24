import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { z } from 'zod';
import {
  Button,
  formatWholeNumber,
  parseWholeNumber,
} from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { adminLabel } from './collection-list.js';
import { RecordPicker, type Choice } from './record-picker.js';
import { request, RequestError } from './request.js';
import { vi } from './i18n/vi.js';

type Schema = WorkspaceSchema;
type View = Schema['modules'][number]['views'][number];
type FormMeta = NonNullable<View['form']>;
type Field = FormMeta['fields'][number];
type Values = Record<string, string>;

const copy = vi as Readonly<Partial<Record<string, string>>>;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
/** Rejection code → copy: the key itself, else `<module>.error.<rest>` (copy/vi.md). */
export function rejectionCopy(code: string | undefined): string | undefined {
  if (!code) return undefined;
  const [module, ...rest] = code.split('.');
  return copy[code] ?? copy[`${module ?? ''}.error.${rest.join('.')}`];
}
const label = (field: Field) => adminLabel(field.labelKey);
// Vietnam keeps UTC+7 all year; values are stored in UTC (rule 7).
const VN_OFFSET = 7 * 60 * 60 * 1000;
const toLocalDateTime = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : new Date(date.getTime() + VN_OFFSET).toISOString().slice(0, 16);
};
// ADR-026 §7: whole numbers and money in đồng, booleans as a checkbox.
const numeric = (field: Field) =>
  field.kind === 'int' || field.kind === 'money';
const wholeNumber = (field: Field, value: string) =>
  parseWholeNumber(value, { money: field.kind === 'money' });
const toInput = (field: Field, value: unknown): string => {
  if (numeric(field) && typeof value === 'number')
    return formatWholeNumber(value);
  if (field.kind === 'bool' && typeof value === 'boolean') return String(value);
  if (typeof value !== 'string') return '';
  if (field.kind === 'date') return value.slice(0, 10);
  if (field.kind === 'datetime') return toLocalDateTime(value);
  return value;
};
const toWire = (field: Field, value: string): unknown => {
  if (field.kind === 'datetime')
    return new Date(`${value}:00+07:00`).toISOString();
  if (numeric(field)) {
    const parsed = wholeNumber(field, value);
    return parsed.ok ? parsed.value : value;
  }
  if (field.kind === 'bool') return value === 'true';
  return value;
};
/** `1.250.000` and `1250000` are the same number: not an edit. */
const sameValue = (field: Field, a: string, b: string) => {
  if (!numeric(field)) return a === b;
  const left = wholeNumber(field, a);
  const right = wholeNumber(field, b);
  return left.ok && right.ok ? left.value === right.value : a === b;
};
const invalidNumber = (field: Field) =>
  vi[field.kind === 'money' ? 'admin.invalid_money' : 'admin.invalid_int'];
const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const picked = (field: Field) =>
  field.kind === 'ref' || field.kind === 'member';

const commandResult = z.union([
  z.object({
    status: z.literal('applied'),
    runId: z.string(),
    outputs: z.array(z.unknown()),
  }),
  z.object({
    status: z.literal('rejected'),
    code: z.string(),
    details: z
      .object({
        paths: z.array(z.string()).optional(),
        field: z.string().optional(),
        reference: z.object({ entity: z.string(), id: z.string() }).optional(),
        fieldCodes: z.record(z.string(), z.string()).optional(),
      })
      .optional(),
  }),
  z.object({ status: z.literal('failed') }),
]);
const refTitles = z.record(
  z.string(),
  z.object({
    id: z.string(),
    title: z.string().nullable(),
    hidden: z.boolean(),
    inactive: z.boolean().optional(),
  }),
);
const rows = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({
        ok: z.literal(true),
        data: z.object({
          items: z.array(z.record(z.string(), z.unknown())),
        }),
      }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});

type Reference =
  | { state: 'loading' | 'unavailable' | 'error'; entity: string; id: string }
  | {
      state: 'ready';
      entity: string;
      id: string;
      name: string;
      linked: boolean;
    };

export function RecordForm({
  workspaceId,
  view,
  schema,
  id,
  onCancel,
  onSaved,
  onOpen,
  onDenied,
}: {
  workspaceId: string;
  view: View;
  schema: Schema;
  id?: string | undefined;
  onCancel: () => void;
  onSaved: (saved: { id: string; runId: string }) => void;
  onOpen: (entity: string, id: string) => void;
  onDenied: () => void;
}) {
  const form = view.form;
  const fields = form?.fields ?? [];
  const editing = view.formMode === 'edit';
  const [values, setValues] = useState<Values>({});
  const [initial, setInitial] = useState<Values>();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [loading, setLoading] = useState(editing);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<'save' | 'session' | 'rejected'>();
  const [bannerText, setBannerText] = useState('');
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState<Reference & { field: string }>();
  const sending = useRef(false);
  const attempt = useRef<{ payload: string; key: string; unknown: boolean }>(
    undefined,
  );
  const inputs = useRef(new Map<string, HTMLElement | null>());
  const bannerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editing || !id || !view.query) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    setMissing(false);
    void (async () => {
      // One read for the whole snapshot (ADR-019 §3): the form's query by id.
      const result = rows.parse(
        await request(`/api/w/${workspaceId}/queries`, {
          method: 'POST',
          signal: controller.signal,
          body: JSON.stringify({
            queries: [
              {
                name: view.query,
                input: {
                  ids: [id],
                  select: [...new Set(fields.map((field) => field.field))],
                  ...(fields.some(picked) ? { include: { refs: true } } : {}),
                },
              },
            ],
          }),
        }),
      ).results[0];
      if (controller.signal.aborted) return;
      if (!result?.ok) throw new Error('form.load_failed');
      const row = result.data.items[0];
      if (!row) {
        setMissing(true);
        return;
      }
      const snapshot = Object.fromEntries(
        fields.map((field) => [field.input, toInput(field, row[field.field])]),
      );
      // refs (ADR-018 §6): current ref/member titles, `inactive` for members who left.
      const refs = refTitles.safeParse(row.refs);
      setChoices(
        Object.fromEntries(
          fields.flatMap((field) => {
            const ref = picked(field) ? refs.data?.[field.field] : undefined;
            return ref && !ref.hidden && ref.title !== null
              ? [
                  [
                    field.input,
                    {
                      id: ref.id,
                      label: ref.title,
                      ...(ref.inactive ? { left: true } : {}),
                    },
                  ],
                ]
              : [];
          }),
        ),
      );
      setInitial(snapshot);
      setValues(snapshot);
    })()
      .catch(() => {
        if (!controller.signal.aborted) setLoadError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [workspaceId, id, view.query, reload]);

  function focusFirst(failed: Record<string, string>) {
    const first = fields.find((field) => failed[field.input] !== undefined);
    if (first) inputs.current.get(first.input)?.focus();
  }

  function validate(): Record<string, string> {
    const failed: Record<string, string> = {};
    for (const field of fields) {
      const value = (values[field.input] ?? '').trim();
      // An unticked box is a value (false), never a missing one.
      if (field.kind === 'bool') continue;
      if (
        !value &&
        (field.required ||
          (editing &&
            !field.nullable &&
            (initial?.[field.input] ?? '') !== (values[field.input] ?? '')))
      )
        failed[field.input] = fill(vi['admin.required_error'], {
          field: label(field),
        });
      else if (field.kind === 'email' && value && !email.test(value))
        failed[field.input] = vi['admin.invalid_email'];
      else if (numeric(field) && value && !wholeNumber(field, value).ok)
        failed[field.input] = invalidNumber(field);
    }
    return failed;
  }

  function payload(): Record<string, unknown> | undefined {
    const input: Record<string, unknown> = {};
    for (const field of fields) {
      const raw = values[field.input] ?? '';
      // Same trimming as validate(): a blank optional input is not a value.
      const value = raw.trim();
      if (editing) {
        if (sameValue(field, raw, initial?.[field.input] ?? '')) continue;
        input[field.input] =
          value === '' ? (field.nullable ? null : '') : toWire(field, value);
      } else if (value !== '' || (field.kind === 'bool' && field.required))
        input[field.input] = toWire(field, value);
    }
    if (editing) {
      if (!Object.keys(input).length) return undefined;
      if (form?.idInput && id) input[form.idInput] = id;
    }
    return input;
  }

  async function resolveReference(
    field: string,
    entity: string,
    target: string,
  ) {
    setReference({ field, entity, id: target, state: 'loading' });
    const owner = schema.modules.find(
      (module) => module.id === entity.split('.')[0],
    );
    const mapping = owner?.references?.[entity];
    if (!mapping) {
      setReference({ field, entity, id: target, state: 'unavailable' });
      return;
    }
    try {
      const result = rows.parse(
        await request(`/api/w/${workspaceId}/queries`, {
          method: 'POST',
          body: JSON.stringify({
            queries: [
              {
                name: mapping.query,
                input: { ids: [target], select: [mapping.titleField] },
              },
            ],
          }),
        }),
      ).results[0];
      const name = result?.ok
        ? result.data.items[0]?.[mapping.titleField]
        : undefined;
      setReference(
        typeof name === 'string' && name
          ? {
              field,
              entity,
              id: target,
              state: 'ready',
              name,
              linked: owner.views.some(
                (candidate) =>
                  candidate.kind === 'detail' && candidate.entity === entity,
              ),
            }
          : { field, entity, id: target, state: 'unavailable' },
      );
    } catch (error) {
      setReference({
        field,
        entity,
        id: target,
        state:
          error instanceof RequestError && error.status < 500
            ? 'unavailable'
            : 'error',
      });
    }
  }

  async function save(event: SyntheticEvent) {
    event.preventDefault();
    if (sending.current || !form || !view.command) return;
    const failed = validate();
    setErrors(failed);
    setReference(undefined);
    if (Object.keys(failed).length) {
      focusFirst(failed);
      return;
    }
    const input = payload();
    if (!input) {
      onCancel();
      return;
    }
    const body = JSON.stringify({ name: view.command, input });
    // Keep the key while the outcome is unknown; new content gets a new key (C03).
    if (
      !attempt.current ||
      attempt.current.payload !== body ||
      !attempt.current.unknown
    )
      attempt.current = {
        payload: body,
        key: crypto.randomUUID(),
        unknown: false,
      };
    const key = attempt.current.key;
    sending.current = true;
    setBusy(true);
    setBanner(undefined);
    try {
      let response: Response;
      try {
        response = await fetch(`/api/w/${workspaceId}/commands`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            commands: [{ name: view.command, input }],
            idempotencyKey: key,
          }),
        });
      } catch {
        attempt.current.unknown = true;
        setBanner('save');
        return;
      }
      if (response.status === 401) {
        attempt.current.unknown = true;
        setBanner('session');
        return;
      }
      const parsed = commandResult.safeParse(
        await response.json().catch(() => null),
      );
      if (!parsed.success || parsed.data.status === 'failed') {
        attempt.current.unknown = true;
        setBanner('save');
        return;
      }
      const result = parsed.data;
      if (result.status === 'applied') {
        window.dispatchEvent(
          new CustomEvent('workspace-metadata-invalidated', {
            detail: { workspaceId },
          }),
        );
        const output = z
          .record(z.string(), z.unknown())
          .safeParse(result.outputs[0]);
        const saved = output.success ? output.data[form.idOutput] : undefined;
        onSaved({
          id: typeof saved === 'string' ? saved : (id ?? ''),
          runId: result.runId,
        });
        return;
      }
      if (result.code === 'workspace.forbidden') {
        window.dispatchEvent(
          new CustomEvent('workspace-metadata-invalidated', {
            detail: { workspaceId },
          }),
        );
        onDenied();
        return;
      }
      const order = fields.map((field) => field.input);
      const typed =
        result.details?.field && order.includes(result.details.field)
          ? result.details.field
          : undefined;
      const targets = [
        ...(typed ? [typed] : []),
        ...(result.details?.paths ?? [])
          .map((path) => path.split('.')[0] ?? '')
          .filter((path) => order.includes(path)),
      ];
      const known = rejectionCopy(
        result.code === 'command.invalid_input' ? undefined : result.code,
      );
      const next: Record<string, string> = {};
      for (const target of targets) {
        if (next[target] !== undefined) continue;
        const field = fields.find((candidate) => candidate.input === target);
        if (!field) continue;
        const value = (values[target] ?? '').trim();
        // ADR-019 §4: the module's copy key for this input wins, then the
        // generic sentences the form owns. An input with no sentence is not
        // marked; when no input has one, the banner shows instead.
        const text =
          known ??
          rejectionCopy(result.details?.fieldCodes?.[target]) ??
          (target === typed && result.details?.reference
            ? vi['admin.duplicate']
            : !value
              ? fill(vi['admin.required_error'], { field: label(field) })
              : field.kind === 'email'
                ? vi['admin.invalid_email']
                : numeric(field)
                  ? invalidNumber(field)
                  : picked(field)
                    ? vi['admin.choice_gone']
                    : undefined);
        if (text) next[target] = text;
      }
      setErrors(next);
      if (!Object.keys(next).length) {
        setBannerText(known ?? vi['admin.save_error']);
        setBanner('rejected');
        return;
      }
      focusFirst(next);
      const ref = result.details?.reference;
      const typedField = fields.find((candidate) => candidate.input === typed);
      if (typed && ref && typedField && !picked(typedField))
        void resolveReference(typed, ref.entity, ref.id);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    if (banner) bannerRef.current?.scrollIntoView({ block: 'center' });
  }, [banner]);

  if (!form) return null;
  if (loading) return <p role="status">{vi['common.loading']}</p>;
  if (loadError)
    return (
      <div role="alert" className="collection-page">
        <p>{vi['admin.load_error']}</p>
        <Button
          onClick={() => {
            setReload((value) => value + 1);
          }}
        >
          {vi['common.retry']}
        </Button>
      </div>
    );
  if (missing)
    return (
      <section className="collection-page">
        <h1>{vi['admin.missing']}</h1>
        <Button onClick={onCancel}>{vi['admin.back']}</Button>
      </section>
    );
  return (
    <section className="collection-page record-form-page">
      <h1>{vi[editing ? 'admin.edit' : 'admin.create']}</h1>
      <form
        className="record-form"
        noValidate
        onSubmit={(event) => void save(event)}
      >
        <div
          ref={bannerRef}
          className="record-banner"
          role="alert"
          hidden={!banner}
        >
          {banner === 'session' ? (
            <>
              <p>{vi['admin.session_error']}</p>
              <Button
                onClick={() => {
                  window.open('/login', '_blank', 'noopener');
                }}
              >
                {vi['admin.sign_in']}
              </Button>
            </>
          ) : banner === 'rejected' ? (
            <p>{bannerText}</p>
          ) : banner ? (
            <p>{vi['admin.save_error']}</p>
          ) : null}
        </div>
        {fields.map((field) => {
          const htmlId = `record-field-${field.input}`;
          const error = errors[field.input];
          const common = {
            id: htmlId,
            name: field.input,
            ref: (element: HTMLElement | null) => {
              inputs.current.set(field.input, element);
            },
            value: values[field.input] ?? '',
            'aria-describedby': `${htmlId}-error`,
            'aria-invalid': error !== undefined ? true : undefined,
            'aria-required': field.required ? true : undefined,
            className: 'input record-input',
          } as const;
          const change = (value: string) => {
            setValues((current) => ({ ...current, [field.input]: value }));
          };
          const fieldRef =
            reference && reference.field === field.input
              ? reference
              : undefined;
          return (
            <div className="field record-field" key={field.input}>
              <label htmlFor={picked(field) ? undefined : htmlId}>
                {field.required
                  ? fill(vi['admin.required'], { field: label(field) })
                  : label(field)}
              </label>
              {picked(field) ? (
                <RecordPicker
                  workspaceId={workspaceId}
                  schema={schema}
                  field={{
                    kind: field.kind === 'ref' ? 'ref' : 'member',
                    ref: field.ref,
                    label: label(field),
                  }}
                  value={values[field.input] ?? ''}
                  choice={choices[field.input]}
                  htmlId={htmlId}
                  describedBy={`${htmlId}-error`}
                  invalid={error !== undefined}
                  required={field.required}
                  buttonRef={(element) => {
                    inputs.current.set(field.input, element);
                  }}
                  onPick={(next) => {
                    change(next?.id ?? '');
                    setChoices((current) => {
                      const rest = Object.fromEntries(
                        Object.entries(current).filter(
                          ([input]) => input !== field.input,
                        ),
                      );
                      return next ? { ...rest, [field.input]: next } : rest;
                    });
                  }}
                />
              ) : field.kind === 'bool' ? (
                <input
                  id={htmlId}
                  name={field.input}
                  ref={(element) => {
                    inputs.current.set(field.input, element);
                  }}
                  type="checkbox"
                  className="record-check"
                  checked={values[field.input] === 'true'}
                  aria-describedby={`${htmlId}-error`}
                  aria-invalid={error !== undefined ? true : undefined}
                  onChange={(event) => {
                    change(String(event.target.checked));
                  }}
                />
              ) : field.kind === 'longtext' ? (
                <textarea
                  {...common}
                  maxLength={field.maxLength}
                  onChange={(event) => {
                    change(event.target.value);
                  }}
                />
              ) : field.kind === 'enum' ? (
                <select
                  {...common}
                  onChange={(event) => {
                    change(event.target.value);
                  }}
                >
                  <option value="">
                    {fill(vi['admin.pick'], { field: label(field) })}
                  </option>
                  {Object.entries(field.enumLabels ?? {}).map(
                    ([value, key]) => (
                      <option key={value} value={value}>
                        {adminLabel(key)}
                      </option>
                    ),
                  )}
                </select>
              ) : (
                <input
                  {...common}
                  type={
                    field.kind === 'phone'
                      ? 'tel'
                      : field.kind === 'email'
                        ? 'email'
                        : field.kind === 'date'
                          ? 'date'
                          : field.kind === 'datetime'
                            ? 'datetime-local'
                            : 'text'
                  }
                  inputMode={
                    field.kind === 'phone'
                      ? 'tel'
                      : field.kind === 'email'
                        ? 'email'
                        : numeric(field)
                          ? 'numeric'
                          : undefined
                  }
                  autoComplete="off"
                  maxLength={field.maxLength}
                  onChange={(event) => {
                    change(event.target.value);
                  }}
                />
              )}
              <div className="record-error" id={`${htmlId}-error`}>
                {error && <p>{error}</p>}
                {fieldRef?.state === 'loading' && (
                  <p role="status">{vi['admin.reference_loading']}</p>
                )}
                {fieldRef?.state === 'unavailable' && (
                  <p>{vi['admin.reference_unavailable']}</p>
                )}
                {fieldRef?.state === 'error' && (
                  <p>
                    {vi['admin.load_error']}{' '}
                    <Button
                      onClick={() => {
                        void resolveReference(
                          fieldRef.field,
                          fieldRef.entity,
                          fieldRef.id,
                        );
                      }}
                    >
                      {vi['common.retry']}
                    </Button>
                  </p>
                )}
                {fieldRef?.state === 'ready' &&
                  (fieldRef.linked ? (
                    <a
                      href={`/w/${workspaceId}/collections/${fieldRef.entity}/${encodeURIComponent(fieldRef.id)}`}
                      onClick={(event) => {
                        event.preventDefault();
                        onOpen(fieldRef.entity, fieldRef.id);
                      }}
                    >
                      {fill(vi['admin.open_reference'], {
                        name: fieldRef.name,
                      })}
                    </a>
                  ) : (
                    <p>{fieldRef.name}</p>
                  ))}
              </div>
            </div>
          );
        })}
        <div className="record-savebar">
          <Button tone="primary" type="submit" disabled={busy}>
            {vi[busy ? 'admin.saving' : 'admin.save']}
          </Button>
          <Button onClick={onCancel}>{vi['admin.cancel']}</Button>
        </div>
      </form>
    </section>
  );
}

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
}: {
  workspaceId: string;
  runId: string;
  schema: Schema;
  onUndone: () => void;
  onClose: () => void;
  // The board reuses this C03 undo toast for a moved card (C05-S11).
  text?: string;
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
