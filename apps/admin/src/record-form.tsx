import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type SyntheticEvent,
} from 'react';
import { z } from 'zod';
import {
  Button,
  Dialog,
  formatWholeNumber,
  LineIcon,
  parseWholeNumber,
} from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { adminLabel } from './collection-list.js';
import { CustomFormFields } from './custom-form-fields.js';
import { permissionManageFields } from './custom-field.js';
import {
  customFormText,
  customPayload,
  customRejection,
  parseCustom,
} from './custom-values.js';
import { RecordPicker, type Choice } from './record-picker.js';
import { relationRefs } from './relation-refs.js';
import {
  addPicked,
  applyDefaults,
  editLine,
  focusAfterRemove,
  headerDefaults,
  emptyLine,
  lineElement,
  lineKey,
  linesChanged,
  linesFromInitial,
  linesFromRows,
  parseLinePath,
  type LineState,
} from './form-lines.js';
import { actionInput, dialogHeading, prefillValues } from './form-actions.js';
import {
  addValue,
  emptyValueLine,
  enterValue,
  listField,
  noticeTexts,
  removeValue,
  typeValue,
  valueErrorOrder,
  valueKey,
  valueLinesFromData,
  valueLinesPayload,
  valueMessages,
  type ValueLine,
  type ValueSent,
} from './form-values.js';
import {
  addLineKey,
  addValueKey,
  itemKey,
  RecordValues,
} from './record-values.js';
import { QuoteScheduler } from './quote-scheduler.js';
import { QuoteValues, RecordLines, type LineQuote } from './record-lines.js';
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
  parseWholeNumber(value, {
    money: field.kind === 'money',
    allowNegative: field.signed === true,
  });
export const toInput = (field: Field, value: unknown): string => {
  if (numeric(field) && typeof value === 'number')
    return formatWholeNumber(value);
  if (field.kind === 'bool' && typeof value === 'boolean') return String(value);
  if (typeof value !== 'string') return '';
  if (field.kind === 'date') return value.slice(0, 10);
  if (field.kind === 'datetime') return toLocalDateTime(value);
  return value;
};
export const toWire = (field: Field, value: string): unknown => {
  if (field.kind === 'datetime')
    return new Date(`${value}:00+07:00`).toISOString();
  if (numeric(field)) {
    const parsed = wholeNumber(field, value);
    return parsed.ok ? parsed.value : value;
  }
  if (field.kind === 'bool') return value === 'true';
  return value;
};
/**
 * K01-P7 (§6.9 D): whether the quote effect sends a request on this run.
 * `first` is the opening run of a create form with no value lines; it is
 * skipped unless `quoteOnOpen` prices the form as it opens. A signature the
 * quote's own defaults just produced (`quiet`) is not a new change.
 */
export function quoteDue(state: {
  first: boolean;
  quoteOnOpen: boolean;
  quiet: string | undefined;
  signature: string;
}): boolean {
  if (state.quiet !== undefined && state.quiet === state.signature)
    return false;
  return state.first ? state.quoteOnOpen : true;
}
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
/** C16-S07: one `row.refs[field]` entry; other entries may hold arrays. */
const refTitle = z.object({
  id: z.string(),
  title: z.string().nullable(),
  hidden: z.boolean(),
  inactive: z.boolean().optional(),
});
const rows = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({
        ok: z.literal(true),
        data: z.object({
          items: z.array(z.record(z.string(), z.unknown())),
          nextCursor: z.string().nullable().optional(),
        }),
      }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});

// ADR-026 §6.2: fixed output shape of a quote query.
const quoteResult = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({
        ok: z.literal(true),
        data: z.object({
          values: z.record(z.string(), z.unknown()),
          lines: z.array(
            z.object({
              values: z.record(z.string(), z.unknown()),
              defaults: z.record(z.string(), z.unknown()).optional(),
            }),
          ),
          // ADR-026 §6.8 B (K01-P6): first values of header inputs.
          defaults: z.record(z.string(), z.unknown()).optional(),
          issues: z.array(z.object({ code: z.string(), field: z.string() })),
          // ADR-026 §6.7: preview sentences, copy keys of the module.
          notices: z
            .array(
              z.object({
                key: z.string(),
                params: z
                  .record(z.string(), z.union([z.string(), z.number()]))
                  .optional(),
              }),
            )
            .optional(),
        }),
      }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});
// ADR-026 §6.7: the first data of value lines, a non-list query.
const queryData = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({
        ok: z.literal(true),
        data: z.record(z.string(), z.unknown()),
      }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});
// ADR-026 §6.9 B: prefilled lines of a parent create form, a non-list query.
const initialLinesData = z.object({
  results: z.array(
    z.discriminatedUnion('ok', [
      z.object({
        ok: z.literal(true),
        data: z.object({
          lines: z.array(
            z.object({
              title: z.string(),
              values: z.record(z.string(), z.unknown()),
            }),
          ),
        }),
      }),
      z.object({ ok: z.literal(false), code: z.string() }),
    ]),
  ),
});
type QuoteData = Extract<
  z.infer<typeof quoteResult>['results'][number],
  { ok: true }
>['data'];
interface QuoteRequest {
  input: Record<string, unknown>;
  /** Lines on screen when sent, to map results back by position. */
  uids: string[];
  /** ADR-026 §6.7: value lines and values as sent, by index. */
  valueMap?: ValueSent['map'] | undefined;
}

type Reference =
  | { state: 'loading' | 'unavailable' | 'error'; entity: string; id: string }
  | {
      state: 'ready';
      entity: string;
      id: string;
      name: string;
      linked: boolean;
    };

/** ADR-026 §6.3: an action or parent form shown as a dialog (sheet below 768px). */
export interface FormDialog {
  title: string;
  /** Record the action is on, e.g. its code. */
  subtitle?: string | undefined;
  submit: string;
  /** After a rejection no input explains: the sentence when the record moved on. */
  conflict?: (() => Promise<string | undefined>) | undefined;
}
/**
 * K01-P5 (#310): the record a dialog or parent page acts on (the open record
 * of an action form, the parent of a parent form), as the admin already read
 * it. Fills `titleKey` and the `prefill` inputs; nothing is requested.
 */
export interface FormSource {
  row: Readonly<Record<string, unknown>>;
  /** `titleField` value as shown, for `{code}` and `{name}`. */
  title: string;
}

export function RecordForm({
  workspaceId,
  view,
  schema,
  id,
  fixed = {},
  dialog,
  source,
  onCancel,
  onSaved,
  onOpen,
  onDenied,
}: {
  workspaceId: string;
  view: View;
  schema: Schema;
  id?: string | undefined;
  /** Inputs the admin fills and never shows: action id/target/source, parent id. */
  fixed?: Readonly<Record<string, string>> | undefined;
  dialog?: FormDialog | undefined;
  source?: FormSource | undefined;
  onCancel: () => void;
  onSaved: (saved: { id: string; runId: string }) => void;
  onOpen: (entity: string, id: string) => void;
  onDenied: () => void;
}) {
  const form = view.form;
  const fields = form?.fields ?? [];
  const editing = view.formMode === 'edit';
  // ADR-026 §6.3: every field is sent, required ones checked, nothing loaded.
  const acting = view.formMode === 'action';
  // C16-S06 T05, C16-S07: custom fields of create/edit forms, Relation too.
  const customFields = useMemo(
    () =>
      view.formMode === 'create' || view.formMode === 'edit'
        ? schema.modules.flatMap(
            (module) => module.customFields?.[view.entity] ?? [],
          )
        : [],
    [schema, view.entity, view.formMode],
  );
  // K01-P5: `prefill` gives first values from the source record; they are
  // the form's starting point, not an edit.
  const [values, setValues] = useState<Values>(() =>
    prefillValues(fields, form?.prefill, source?.row, toInput),
  );
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [relationChoices, setRelationChoices] = useState<
    Record<string, Choice[]>
  >({});
  const [customInitial, setCustomInitial] = useState<Record<string, string>>(
    {},
  );
  const [canCreate, setCanCreate] = useState(false);
  // ADR-026 §6.8 B: header inputs filled by the quote's `defaults`, and those
  // the user typed in; a `prefill` value counts as typed.
  const header = useRef<{ auto: readonly string[]; edited: readonly string[] }>(
    undefined,
  );
  header.current ??= { auto: [], edited: Object.keys(values) };
  const [initial, setInitial] = useState<Values>();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  // ADR-026 §6.7: value lines, first data read from their query.
  const valueMeta = form?.valueLines;
  // ADR-026 §6.9 B: prefilled lines read with the parent id as the form opens.
  const parentInput = form?.parent?.input;
  const initialParentId = parentInput ? fixed[parentInput] : undefined;
  const initialMeta = form?.lines?.initial;
  const [loading, setLoading] = useState(
    editing || !!valueMeta || (!!initialMeta && !!initialParentId),
  );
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
  // ADR-026 §6.1, §6.2: document lines and the live quote.
  const linesMeta = form?.lines;
  const quoteMeta = form?.quote;
  // ADR-026 §6.9 D: a create form that prices itself as it opens.
  const quoteOnOpen = !editing && form?.quoteOnOpen === true;
  const uidCounter = useRef(0);
  const nextUid = () => {
    uidCounter.current += 1;
    return `l${String(uidCounter.current)}`;
  };
  const [lines, setLines] = useState<LineState[]>([]);
  const [valueLines, setValueLines] = useState<ValueLine[]>([]);
  const [notices, setNotices] = useState<string[]>([]);
  const [valueIssues, setValueIssues] = useState<{
    messages: Record<string, string>;
    invalid: string[];
  }>({ messages: {}, invalid: [] });
  const [invalidSaved, setInvalidSaved] = useState<string[]>([]);
  // A rejection no line explains replaces the preview (components/K01 §8).
  const [formError, setFormError] = useState<{ text: string }>();
  const previewRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (formError) previewRef.current?.focus();
  }, [formError]);
  const [initialLines, setInitialLines] = useState<LineState[]>([]);
  const [quoteValues, setQuoteValues] = useState<Record<string, unknown>>();
  const [lineQuotes, setLineQuotes] = useState<Record<string, LineQuote>>({});
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const scheduler = useRef<QuoteScheduler<QuoteRequest, QuoteData>>(undefined);
  const quoteStarted = useRef(false);
  // K01-P7 (§6.9 D): the request sent as the form opened and the signature
  // its own defaults leave behind, so that reply starts no second round.
  const openRequest = useRef<QuoteRequest>(undefined);
  const quietSignature = useRef<string>(undefined);
  // Values as last rendered, so an open quote can sign what its defaults leave.
  const quoteState = useRef({ values, lines, valueLines });
  quoteState.current = { values, lines, valueLines };
  const focusAfter = useRef<string>(undefined);
  /** Lines as last rendered, so a quote reply can tell which inputs it fills. */
  const shownLines = useRef<LineState[]>([]);
  useEffect(() => {
    shownLines.current = lines;
  }, [lines]);
  const register = (key: string, element: HTMLElement | null) => {
    inputs.current.set(key, element);
  };
  // T22: "Tạo lựa chọn" in multi-select is for the owner only.
  useEffect(() => {
    if (!customFields.length) return;
    let alive = true;
    void request(`/api/w/${workspaceId}/me`)
      .then((value) => {
        const parsed = z
          .object({ permissions: z.array(z.string()) })
          .safeParse(value);
        if (alive && parsed.success)
          setCanCreate(
            parsed.data.permissions.includes(permissionManageFields),
          );
      })
      .catch(() => {
        // "Tạo lựa chọn" stays hidden; editing still works.
      });
    return () => {
      alive = false;
    };
  }, [workspaceId, customFields.length]);

  function applyQuote(data: QuoteData, sent: QuoteRequest) {
    setQuoteFailed(false);
    if (valueMeta) {
      setNotices(
        noticeTexts(
          data.notices ?? [],
          view.entity.split('.')[0] ?? '',
          copy,
          formatWholeNumber,
        ),
      );
      setValueIssues(
        valueMessages(
          data.issues.flatMap((issue) => {
            const text = rejectionCopy(issue.code);
            return text ? [{ path: issue.field, text }] : [];
          }),
          valueMeta.input,
          sent.valueMap ?? [],
        ),
      );
    }
    setQuoteValues(data.values);
    const before = quoteState.current;
    let nextValues = before.values;
    if (view.formMode === 'create') {
      // Shown header inputs only: not the parent id, fixed inputs or lines;
      // a ref or member input would need a title the quote does not give.
      const hidden = new Set([
        ...Object.keys(fixed),
        ...(form?.idInput ? [form.idInput] : []),
        ...(form?.parent ? [form.parent.input] : []),
        ...(linesMeta ? [linesMeta.input] : []),
      ]);
      const shown = fields.filter(
        (field) => !hidden.has(field.input) && !picked(field),
      );
      const state = header.current ?? { auto: [], edited: [] };
      const next = headerDefaults(
        { values: before.values, auto: state.auto, edited: state.edited },
        data.defaults,
        shown,
        toInput,
      );
      header.current = { auto: next.auto, edited: state.edited };
      nextValues = next.values;
      setValues(nextValues);
    }
    setLineQuotes(
      Object.fromEntries(
        sent.uids.flatMap((uid, index) => {
          const line = data.lines[index];
          return line ? [[uid, { values: line.values }]] : [];
        }),
      ),
    );
    const found: Record<string, string> = {};
    for (const issue of data.issues) {
      const text = rejectionCopy(issue.code);
      if (!text) continue;
      const line = linesMeta
        ? parseLinePath(issue.field, linesMeta, sent.uids)
        : undefined;
      const key = line
        ? lineKey(line.uid, line.input)
        : fields.some((field) => field.input === issue.field)
          ? issue.field
          : undefined;
      if (key !== undefined && found[key] === undefined) found[key] = text;
    }
    setIssues(found);
    if (linesMeta) {
      // An input a default fills is no longer empty: drop its error.
      const filled = new Set<string>();
      for (const line of shownLines.current) {
        const index = sent.uids.indexOf(line.uid);
        const next = applyDefaults(
          line,
          index < 0 ? undefined : data.lines[index]?.defaults,
          linesMeta,
          toInput,
        );
        for (const field of linesMeta.fields)
          if (next.values[field.input] !== line.values[field.input])
            filled.add(lineKey(line.uid, field.input));
      }
      if (filled.size)
        setErrors((current) => {
          const kept = Object.entries(current).filter(
            ([key]) => !filled.has(key),
          );
          return kept.length === Object.keys(current).length
            ? current
            : Object.fromEntries(kept);
        });
      setLines((current) => {
        const next = current.map((line) => {
          const index = sent.uids.indexOf(line.uid);
          return applyDefaults(
            line,
            index < 0 ? undefined : data.lines[index]?.defaults,
            linesMeta,
            toInput,
          );
        });
        return next.some((line, index) => line !== current[index])
          ? next
          : current;
      });
    }
    // K01-P7 (§6.9 D): the quote sent as the form opened signs the state its
    // own defaults leave, so that change starts no second quote.
    // Something typed meanwhile has its own quote, which must not be silenced.
    const untouched =
      openRequest.current === sent &&
      JSON.stringify(
        requestFor(before.values, before.lines, before.valueLines)?.input,
      ) === JSON.stringify(sent.input);
    if (openRequest.current === sent) openRequest.current = undefined;
    if (untouched) {
      const nextLines = linesMeta
        ? before.lines.map((line) => {
            const index = sent.uids.indexOf(line.uid);
            return applyDefaults(
              line,
              index < 0 ? undefined : data.lines[index]?.defaults,
              linesMeta,
              toInput,
            );
          })
        : before.lines;
      const after = requestFor(nextValues, nextLines, before.valueLines);
      quietSignature.current = JSON.stringify(after?.input ?? null);
    }
  }

  useEffect(() => {
    if (!quoteMeta) return;
    const instance = new QuoteScheduler<QuoteRequest, QuoteData>({
      run: async (sent, signal) => {
        const result = quoteResult.parse(
          await request(`/api/w/${workspaceId}/queries`, {
            method: 'POST',
            signal,
            body: JSON.stringify({
              queries: [{ name: quoteMeta.query, input: sent.input }],
            }),
          }),
        ).results[0];
        if (!result?.ok) throw new Error('quote.failed');
        return result.data;
      },
      onResult: applyQuote,
      onError: () => {
        setQuoteFailed(true);
      },
      onBusy: setQuoteBusy,
    });
    scheduler.current = instance;
    return () => {
      instance.dispose();
    };
  }, [workspaceId, quoteMeta?.query]);

  /** The quote takes the command's inputs (ADR-026 §6.2), whole, not a patch. */
  function requestFor(
    valuesAt: Values,
    linesAt: readonly LineState[],
    valueLinesAt: readonly ValueLine[],
  ): QuoteRequest | undefined {
    if (!quoteMeta) return undefined;
    const accepted = new Set(quoteMeta.inputs);
    const input: Record<string, unknown> = {};
    for (const field of fields) {
      if (!accepted.has(field.input)) continue;
      const value = (valuesAt[field.input] ?? '').trim();
      if (value !== '') input[field.input] = toWire(field, value);
    }
    if (editing && form.idInput && id && accepted.has(form.idInput))
      input[form.idInput] = id;
    for (const [name, value] of Object.entries(fixed))
      if (accepted.has(name)) input[name] = value;
    if (linesMeta && accepted.has(linesMeta.input))
      input[linesMeta.input] = linesAt.map((line) =>
        lineElement(line, linesMeta, toWire),
      );
    let valueMap: ValueSent['map'] | undefined;
    if (valueMeta && accepted.has(valueMeta.input)) {
      const sent = valueLinesPayload(valueLinesAt, valueMeta);
      input[valueMeta.input] = sent.elements;
      valueMap = sent.map;
    }
    return { input, uids: linesAt.map((line) => line.uid), valueMap };
  }
  function quoteRequest(): QuoteRequest | undefined {
    return requestFor(values, lines, valueLines);
  }
  const quoteSignature = useMemo(
    () => JSON.stringify(quoteRequest()?.input ?? null),
    [values, lines, valueLines],
  );
  useEffect(() => {
    if (!quoteMeta || loading) return;
    // A new form has nothing to price until the first change; value lines
    // show their preview from the start (ADR-026 §6.7). With `quoteOnOpen`
    // the opening run prices once, and no change follows until one is typed.
    const quiet = quietSignature.current;
    quietSignature.current = undefined;
    const first = !editing && !valueMeta && !quoteStarted.current;
    if (first) quoteStarted.current = true;
    if (!quoteDue({ first, quoteOnOpen, quiet, signature: quoteSignature }))
      return;
    const sent = quoteRequest();
    if (!sent) return;
    if (first) openRequest.current = sent;
    scheduler.current?.schedule(sent);
  }, [quoteSignature, loading]);
  useEffect(() => {
    const key = focusAfter.current;
    if (key === undefined) return;
    // Value lines load before the form shows: wait for the element.
    const element = inputs.current.get(key);
    if (!element) return;
    focusAfter.current = undefined;
    element.focus();
  }, [lines, valueLines, loading]);

  // ADR-026 §6.7: value lines read their query with the record id.
  const valueInput = valueMeta ? form.idInput : undefined;
  const valueId = valueInput ? fixed[valueInput] : undefined;
  useEffect(() => {
    if (!valueMeta || !valueInput || !valueId) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    void (async () => {
      const result = queryData.parse(
        await request(`/api/w/${workspaceId}/queries`, {
          method: 'POST',
          signal: controller.signal,
          body: JSON.stringify({
            queries: [
              {
                name: valueMeta.query,
                input: { [valueInput]: valueId },
              },
            ],
          }),
        }),
      ).results[0];
      if (controller.signal.aborted) return;
      if (!result?.ok) throw new Error('form.load_failed');
      const loaded = result.data[valueMeta.input];
      const next = valueLinesFromData(loaded, valueMeta, nextUid);
      // KF10: nothing saved yet, the cursor starts in the first text field.
      const text = valueMeta.fields.find((field) => field.kind === 'text');
      const first = next[0];
      if (
        (!Array.isArray(loaded) || !loaded.length) &&
        first &&
        text &&
        !dialog
      )
        focusAfter.current = valueKey(first.uid, text.input);
      setValueLines(next);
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
  }, [workspaceId, valueMeta?.query, valueId, reload]);

  // ADR-026 §6.9 B: a parent create form opens with the lines of its query.
  useEffect(() => {
    if (!linesMeta || !initialMeta || !parentInput || !initialParentId) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    void (async () => {
      const result = initialLinesData.parse(
        await request(`/api/w/${workspaceId}/queries`, {
          method: 'POST',
          signal: controller.signal,
          body: JSON.stringify({
            queries: [
              {
                name: initialMeta.query,
                input: { [parentInput]: initialParentId },
              },
            ],
          }),
        }),
      ).results[0];
      if (controller.signal.aborted) return;
      if (!result?.ok) throw new Error('form.load_failed');
      setLines(
        linesFromInitial(
          result.data.lines,
          linesMeta,
          initialMeta,
          toInput,
          nextUid,
        ),
      );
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
  }, [workspaceId, initialMeta?.query, initialParentId, reload]);

  useEffect(() => {
    if (!editing || !id || !view.query) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    setMissing(false);
    void (async () => {
      // One read for the whole snapshot (ADR-019 §3): the form's query by id,
      // and its lines in the same batch (ADR-026 §6.1).
      const batch = rows.parse(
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
                  ...(fields.some(picked) || customFields.length > 0
                    ? {
                        include: {
                          ...(fields.some(picked) ||
                          customFields.some(
                            (field) => field.kind === 'relation',
                          )
                            ? { refs: true }
                            : {}),
                          ...(customFields.length > 0 ? { custom: true } : {}),
                        },
                      }
                    : {}),
                },
              },
              ...(linesMeta
                ? [
                    {
                      name: linesMeta.query,
                      input: {
                        filter: { [linesMeta.parentColumn]: { eq: id } },
                        // Every line or none: a cut list would drop lines on save.
                        limit: 100,
                        select: [
                          'id',
                          ...new Set(linesMeta.fields.map((f) => f.field)),
                        ],
                        ...(linesMeta.fields.some(picked)
                          ? { include: { refs: true } }
                          : {}),
                      },
                    },
                  ]
                : []),
            ],
          }),
        }),
      ).results;
      const result = batch[0];
      if (controller.signal.aborted) return;
      if (!result?.ok) throw new Error('form.load_failed');
      const lineResult = batch[1];
      if (linesMeta && (!lineResult?.ok || lineResult.data.nextCursor))
        throw new Error('form.load_failed');
      const row = result.data.items[0];
      if (!row) {
        setMissing(true);
        return;
      }
      const snapshot = Object.fromEntries(
        fields.map((field) => [field.input, toInput(field, row[field.field])]),
      );
      // refs (ADR-018 §6): current ref/member titles, `inactive` for members who left.
      const refEntries = z.record(z.string(), z.unknown()).safeParse(row.refs);
      const refData = refEntries.success ? refEntries.data : {};
      setChoices(
        Object.fromEntries(
          fields.flatMap((field) => {
            const parsed = picked(field)
              ? refTitle.safeParse(refData[field.field])
              : undefined;
            const ref = parsed?.success ? parsed.data : undefined;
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
      if (customFields.length) {
        const stored =
          typeof row.custom === 'object' &&
          row.custom !== null &&
          !Array.isArray(row.custom)
            ? (row.custom as Record<string, unknown>)
            : {};
        const loaded = Object.fromEntries(
          customFields.map((meta) => [
            meta.key,
            customFormText(meta, stored[meta.key]),
          ]),
        );
        setCustomInitial(loaded);
        setCustomValues(loaded);
        // C16-S07: Relation targets come from `refs`, named without any id.
        const relations: Record<string, Choice[]> = {};
        for (const meta of customFields) {
          if (meta.kind !== 'relation') continue;
          relations[meta.key] = relationRefs(row, `custom.${meta.key}`).map(
            (ref) => ({
              id: ref.id,
              label: ref.hidden
                ? vi['admin.no_access']
                : ref.missing || ref.title === null
                  ? '—'
                  : ref.title,
              ...(ref.hidden ? { hidden: true } : {}),
            }),
          );
        }
        setRelationChoices(relations);
      }
      if (linesMeta && lineResult?.ok) {
        const loaded = linesFromRows(
          lineResult.data.items,
          linesMeta,
          toInput,
          nextUid,
        );
        setInitialLines(loaded);
        setLines(loaded);
      }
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

  /** Value line edit: drops the error of what changed and the form error. */
  function editValues(
    uid: string,
    cleared: string | undefined,
    change: (line: ValueLine) => ValueLine,
  ) {
    setFormError(undefined);
    if (cleared !== undefined) {
      setErrors((current) => {
        if (current[cleared] === undefined) return current;
        return Object.fromEntries(
          Object.entries(current).filter(([key]) => key !== cleared),
        );
      });
      setInvalidSaved([]);
    }
    setValueLines((current) =>
      current.map((line) => (line.uid === uid ? change(line) : line)),
    );
  }
  const listKey = (uid: string) => {
    const list = valueMeta ? listField(valueMeta) : undefined;
    return list ? valueKey(uid, list.input) : valueKey(uid);
  };

  /** Error keys in screen order: lines block first, then header fields. */
  function errorOrder(): string[] {
    return [
      ...(valueMeta ? valueErrorOrder(valueLines, valueMeta) : []),
      ...(linesMeta
        ? [
            linesMeta.input,
            ...lines.flatMap((line) => [
              ...linesMeta.fields.map((field) =>
                lineKey(line.uid, field.input),
              ),
              lineKey(line.uid),
            ]),
          ]
        : []),
      ...fields.map((field) => field.input),
      ...customFields.map((meta) => `custom.${meta.key}`),
    ];
  }
  function focusFirst(failed: Record<string, string>) {
    const first = errorOrder().find((key) => failed[key] !== undefined);
    if (first === undefined) return;
    const element =
      inputs.current.get(first) ??
      document.getElementById(`record-field-${first}`);
    element?.focus();
  }
  /** In an edit form unchanged lines are not sent, so not re-checked. */
  const sendsLines = () =>
    !!linesMeta && (!editing || linesChanged(initialLines, lines, linesMeta));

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
    for (const meta of customFields) {
      const parsed = parseCustom(meta, customValues[meta.key] ?? '');
      if (!parsed.ok) failed[`custom.${meta.key}`] = parsed.message;
    }
    if (linesMeta && sendsLines()) {
      // ADR-026 §6.9 B: a prefilled form is not blocked by `min` on screen:
      // the command decides when no line is left (it drops zero rows).
      if (!linesMeta.initial && lines.length < linesMeta.min)
        failed[linesMeta.input] = fill(vi['admin.lines_min'], {
          min: String(linesMeta.min),
        });
      else if (lines.length > linesMeta.max)
        failed[linesMeta.input] = fill(vi['admin.lines_max'], {
          max: String(linesMeta.max),
        });
      for (const line of lines)
        for (const field of linesMeta.fields) {
          const value = (line.values[field.input] ?? '').trim();
          const key = lineKey(line.uid, field.input);
          // An unticked box is a value (false), never a missing one.
          if (field.kind === 'bool') continue;
          if (!value && field.required)
            failed[key] = fill(vi['admin.required_error'], {
              field: label(field),
            });
          else if (field.kind === 'email' && value && !email.test(value))
            failed[key] = vi['admin.invalid_email'];
          else if (numeric(field) && value && !wholeNumber(field, value).ok)
            failed[key] = invalidNumber(field);
        }
    }
    return failed;
  }

  function payload(): Record<string, unknown> | undefined {
    if (acting)
      return {
        ...actionInput(fields, values, toWire, fixed),
        ...(valueMeta
          ? {
              [valueMeta.input]: valueLinesPayload(valueLines, valueMeta)
                .elements,
            }
          : {}),
      };
    const input: Record<string, unknown> = { ...fixed };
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
    // ADR-026 §6.1: create sends every line; edit sends the whole current
    // array only when a line was added, removed or changed.
    if (linesMeta && sendsLines())
      input[linesMeta.input] = lines.map((line) =>
        lineElement(line, linesMeta, toWire),
      );
    if (customFields.length) {
      const custom = customPayload(
        customFields,
        customValues,
        customInitial,
        editing ? 'edit' : 'create',
      );
      if (custom) input.custom = custom;
    }
    if (editing) {
      if (Object.keys(input).length === Object.keys(fixed).length)
        return undefined;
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
    // Line paths in a rejection index the array that was sent (ADR-026 §6.5).
    const sentUids = lines.map((line) => line.uid);
    const valueMap = valueMeta
      ? valueLinesPayload(valueLines, valueMeta).map
      : [];
    setFormError(undefined);
    setInvalidSaved([]);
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
        // ADR-026 §6.3 (K01-P4 ca 5): a dialog keeps what was typed.
        if (dialog) {
          setBannerText(vi['admin.action_denied']);
          setBanner('rejected');
          return;
        }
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
      // ADR-025 §3.3, §4: a refusal on a custom value sits under that field.
      const customCodes = result.details?.fieldCodes ?? {};
      for (const meta of customFields) {
        const key = `custom.${meta.key}`;
        const mine = [
          ...(result.details?.field ? [result.details.field] : []),
          ...(result.details?.paths ?? []),
          ...Object.keys(customCodes),
        ].some((path) => path === key || path.startsWith(`${key}.`));
        if (!mine) continue;
        const text =
          customRejection(customCodes[key]) ?? customRejection(result.code);
        if (text) next[key] = text;
      }
      if (linesMeta) {
        const linePaths = [
          ...(result.details?.field ? [result.details.field] : []),
          ...(result.details?.paths ?? []),
          ...Object.keys(result.details?.fieldCodes ?? {}),
        ];
        for (const path of linePaths) {
          const code = rejectionCopy(result.details?.fieldCodes?.[path]);
          if (path === linesMeta.input) {
            const text = known ?? code;
            if (text && next[linesMeta.input] === undefined)
              next[linesMeta.input] = text;
            continue;
          }
          const target = parseLinePath(path, linesMeta, sentUids);
          if (!target) continue;
          const key = lineKey(target.uid, target.input);
          if (next[key] !== undefined) continue;
          const line = lines.find((candidate) => candidate.uid === target.uid);
          const field = linesMeta.fields.find(
            (candidate) => candidate.input === target.input,
          );
          if (!line) continue;
          if (!field) {
            // A line-level error has no input: say which line, under it.
            const message = known ?? code;
            if (message)
              next[key] = fill(vi['admin.line_error'], {
                n: String(sentUids.indexOf(target.uid) + 1),
                message,
              });
            continue;
          }
          const value = (line.values[field.input] ?? '').trim();
          const text =
            known ??
            code ??
            (!value
              ? fill(vi['admin.required_error'], { field: label(field) })
              : field.kind === 'email'
                ? vi['admin.invalid_email']
                : numeric(field)
                  ? invalidNumber(field)
                  : picked(field)
                    ? vi['admin.choice_gone']
                    : undefined);
          if (text) next[key] = text;
        }
      }
      let whole: string | undefined;
      if (valueMeta) {
        // ADR-026 §6.7: paths index the array sent; `fieldCodes` stop at
        // `<input>.<i>.<field>`, so a value path takes its field's code.
        const codes = result.details?.fieldCodes ?? {};
        const paths = [
          ...(result.details?.field ? [result.details.field] : []),
          ...(result.details?.paths ?? []),
          ...Object.keys(codes),
        ];
        const found = valueMessages(
          paths.flatMap((path) => {
            const text =
              known ??
              rejectionCopy(codes[path]) ??
              rejectionCopy(codes[path.split('.').slice(0, 3).join('.')]);
            return text ? [{ path, text }] : [];
          }),
          valueMeta.input,
          valueMap,
        );
        for (const [key, text] of Object.entries(found.messages))
          if (key === valueMeta.input) whole = text;
          else next[key] ??= text;
        setInvalidSaved(found.invalid);
      }
      setErrors(next);
      if (!Object.keys(next).length) {
        // The record may have moved on since the button was shown.
        const moved = await dialog?.conflict?.().catch(() => undefined);
        // too_large has no single field: the banner explains it (T05).
        const customKnown =
          customRejection(customCodes.custom) ?? customRejection(result.code);
        if (valueMeta) {
          // Shown where the preview was, and focused (components/K01 §8).
          setFormError({
            text:
              moved ?? whole ?? known ?? customKnown ?? vi['admin.save_error'],
          });
          return;
        }
        setBannerText(moved ?? known ?? customKnown ?? vi['admin.save_error']);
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
  const body = (
    <form
      className={`record-form${dialog ? ' record-form-dialog' : ''}`}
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
      {/* K01-P5: the consequence sentence, after the error box, before the fields. */}
      {form.bodyKey && (
        <p className="lead record-dialog-body">{adminLabel(form.bodyKey)}</p>
      )}
      {linesMeta && (
        <RecordLines
          workspaceId={workspaceId}
          schema={schema}
          meta={linesMeta}
          quote={quoteMeta}
          lines={lines}
          quotes={lineQuotes}
          issues={issues}
          errors={errors}
          countError={errors[linesMeta.input]}
          register={register}
          onAdd={() => {
            const line = emptyLine(nextUid());
            const first = linesMeta.fields[0];
            if (first) focusAfter.current = lineKey(line.uid, first.input);
            setLines((current) => [...current, line]);
          }}
          onRemove={(uid) => {
            // K01-P7 (#298): focus stays in the list, not back at the section.
            focusAfter.current = focusAfterRemove(lines, uid, linesMeta);
            setLines((current) => current.filter((line) => line.uid !== uid));
            setErrors((current) =>
              Object.fromEntries(
                Object.entries(current).filter(
                  ([key]) =>
                    key !== lineKey(uid) && !key.startsWith(`${lineKey(uid)}:`),
                ),
              ),
            );
          }}
          onEdit={(uid, input, value) => {
            setLines((current) =>
              current.map((line) =>
                line.uid === uid ? editLine(line, input, value) : line,
              ),
            );
          }}
          onPicked={(picked) => {
            const picker = linesMeta.picker;
            if (!picker) return false;
            const quantity = linesMeta.fields.find(
              (field) => field.input === picker.quantityInput,
            );
            const added = addPicked(lines, picked, linesMeta, picker, nextUid, {
              parse: (text) => {
                if (!quantity) return undefined;
                const parsed = wholeNumber(quantity, text);
                return parsed.ok ? (parsed.value ?? undefined) : undefined;
              },
              format: formatWholeNumber,
            });
            if (!added.ok) return false;
            setLines(added.lines);
            setErrors((current) => {
              const { [linesMeta.input]: _count, ...rest } = current;
              return _count === undefined ? current : rest;
            });
            return true;
          }}
          onPick={(uid, input, choice) => {
            setLines((current) =>
              current.map((line) => {
                if (line.uid !== uid) return line;
                const edited = editLine(line, input, choice?.id ?? '');
                const choices = Object.fromEntries(
                  Object.entries(line.choices).filter(
                    ([name]) => name !== input,
                  ),
                );
                return {
                  ...edited,
                  choices: choice ? { ...choices, [input]: choice } : choices,
                };
              }),
            );
          }}
        />
      )}
      {valueMeta && (
        <RecordValues
          meta={valueMeta}
          lines={valueLines}
          messages={{ ...valueIssues.messages, ...errors }}
          invalid={new Set([...valueIssues.invalid, ...invalidSaved])}
          busy={busy}
          register={register}
          onText={(uid, input, value) => {
            editValues(uid, valueKey(uid, input), (line) => ({
              ...line,
              texts: { ...line.texts, [input]: value },
            }));
          }}
          onType={(uid, item, value) => {
            editValues(uid, listKey(uid), (line) => {
              const typed = typeValue(line, item, value, nextUid);
              if (typed.focus) focusAfter.current = itemKey(typed.focus);
              return typed.line;
            });
          }}
          onEnter={(uid, item) => {
            const line = valueLines.find((entry) => entry.uid === uid);
            if (!line) return;
            const entered = enterValue(line, item, nextUid);
            if (!entered.focus) return;
            if (entered.line === line)
              inputs.current.get(itemKey(entered.focus))?.focus();
            else {
              focusAfter.current = itemKey(entered.focus);
              editValues(uid, undefined, () => entered.line);
            }
          }}
          onAddValue={(uid) => {
            editValues(uid, undefined, (line) => {
              const added = addValue(line, nextUid);
              focusAfter.current = itemKey(added.focus);
              return added.line;
            });
          }}
          onRemoveValue={(uid, item) => {
            focusAfter.current = addValueKey(uid);
            editValues(uid, listKey(uid), (line) =>
              removeValue(line, item, nextUid),
            );
          }}
          onAddLine={() => {
            const line = emptyValueLine(valueMeta, nextUid);
            const text = valueMeta.fields.find(
              (field) => field.kind === 'text',
            );
            if (text) focusAfter.current = valueKey(line.uid, text.input);
            setFormError(undefined);
            setValueLines((current) => [...current, line]);
          }}
          onRemoveLine={(uid) => {
            focusAfter.current = addLineKey(valueMeta.input);
            setFormError(undefined);
            setErrors((current) =>
              Object.fromEntries(
                Object.entries(current).filter(
                  ([key]) =>
                    key !== valueKey(uid) &&
                    !key.startsWith(`${valueKey(uid)}:`),
                ),
              ),
            );
            setValueLines((current) =>
              current.filter((line) => line.uid !== uid),
            );
          }}
        />
      )}
      {valueMeta && (
        <div
          ref={previewRef}
          tabIndex={-1}
          className={`record-preview${formError || valueIssues.messages[valueMeta.input] ? ' record-preview-error' : ''}`}
          role={formError ? 'alert' : undefined}
          aria-live={formError ? undefined : 'polite'}
          hidden={
            !formError &&
            !valueIssues.messages[valueMeta.input] &&
            !notices.length
          }
        >
          {formError || valueIssues.messages[valueMeta.input] ? (
            <p>
              <LineIcon kind="circle-alert" />
              <span>
                {formError?.text ?? valueIssues.messages[valueMeta.input]}
              </span>
            </p>
          ) : (
            notices.map((text, index) => (
              <p
                key={index}
                className={index ? 'record-preview-more' : undefined}
              >
                {index === 0 && <LineIcon kind="info" />}
                <span>{text}</span>
              </p>
            ))
          )}
        </div>
      )}
      {fields.map((field) => {
        const htmlId = `record-field-${field.input}`;
        const fieldRef =
          reference && reference.field === field.input ? reference : undefined;
        // A sentence naming the record in use ("{name}") gets its title once
        // resolved; until then, or without access, the generic sentence.
        const error = errors[field.input]?.includes('{name}')
          ? fieldRef?.state === 'ready'
            ? fill(errors[field.input] ?? '', { name: fieldRef.name })
            : vi['admin.duplicate']
          : errors[field.input];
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
          // ADR-026 §6.8 B: typed (even cleared) is never refilled.
          const state = header.current;
          if (state && !state.edited.includes(field.input))
            header.current = {
              auto: state.auto.filter((name) => name !== field.input),
              edited: [...state.edited, field.input],
            };
          setValues((current) => ({ ...current, [field.input]: value }));
        };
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
                {Object.entries(field.enumLabels ?? {}).map(([value, key]) => (
                  <option key={value} value={value}>
                    {adminLabel(key)}
                  </option>
                ))}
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
                        ? field.signed
                          ? 'text'
                          : 'numeric'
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
              {!error && issues[field.input] && (
                <p className="record-issue">{issues[field.input]}</p>
              )}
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
      {customFields.length > 0 && (
        <CustomFormFields
          fields={customFields}
          values={customValues}
          errors={errors}
          onChange={(key, value) => {
            setCustomValues((current) => ({ ...current, [key]: value }));
            // C16-S07: choosing a Relation again clears its refusal.
            if (
              customFields.some(
                (meta) => meta.key === key && meta.kind === 'relation',
              )
            )
              setErrors((current) => {
                const path = `custom.${key}`;
                if (current[path] === undefined) return current;
                return Object.fromEntries(
                  Object.entries(current).filter(([name]) => name !== path),
                );
              });
          }}
          workspaceId={workspaceId}
          entity={view.entity}
          canCreate={canCreate}
          schema={schema}
          relationChoices={relationChoices}
          onRelation={(key, choices) => {
            setRelationChoices((current) => ({ ...current, [key]: choices }));
          }}
          register={register}
        />
      )}
      {quoteMeta && !valueMeta && (
        <div className="record-quote">
          <div aria-live="polite">
            <QuoteValues
              className="record-quote-values"
              columns={quoteMeta.values}
              values={quoteValues}
            />
          </div>
          <p role="status" className="record-quote-status">
            {quoteBusy ? vi['admin.quote_loading'] : ''}
          </p>
          {quoteFailed && (
            <p className="record-hint">{vi['admin.quote_error']}</p>
          )}
        </div>
      )}
      <div
        className={dialog ? 'actions record-dialog-actions' : 'record-savebar'}
      >
        <Button
          tone={form.tone === 'danger' ? 'danger' : 'primary'}
          type="submit"
          disabled={busy}
        >
          {busy
            ? vi['admin.saving']
            : (dialog?.submit ??
              // ADR-026 §6.7 (#310): an action page saves with its label.
              // K01-P7: a create page saves with its form label too.
              ((acting || (view.formMode === 'create' && !dialog)) &&
              form.labelKey
                ? adminLabel(form.labelKey)
                : vi['admin.save']))}
        </Button>
        <Button onClick={onCancel}>
          {dialog ? vi['common.close'] : vi['admin.cancel']}
        </Button>
      </div>
    </form>
  );
  // ADR-026 §6.3: dialog on desktop, bottom sheet below 768px (components/K01 §7).
  if (dialog)
    return (
      <Dialog title={dialog.title} onClose={onCancel} className="record-dialog">
        {dialog.subtitle && (
          <p className="record-dialog-subtitle">{dialog.subtitle}</p>
        )}
        {body}
      </Dialog>
    );
  const heading = source
    ? dialogHeading(form, adminLabel, source.title)
    : undefined;
  return (
    <section className="collection-page record-form-page">
      {/* ADR-026 §6.7: an action page names its record above the title. */}
      {acting && heading?.subtitle && (
        <p className="record-page-subtitle">{heading.subtitle}</p>
      )}
      <h1>
        {form.titleKey && heading
          ? heading.title
          : form.labelKey
            ? adminLabel(form.labelKey)
            : vi[editing ? 'admin.edit' : 'admin.create']}
      </h1>
      {body}
    </section>
  );
}

// The C03 undo toast moved to saved-toast.tsx so the list can use it (C05-S18).
export { SavedToast } from './saved-toast.js';
