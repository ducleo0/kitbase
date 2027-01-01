// K01-P3: document lines block of the generated form (ADR-026 §6.1, §6.5,
// components/K01.md §1). Phone: one card per line, stacked; from 768px the
// inputs of a line sit in one row. Quote values stay on screen while a new
// quote is computed (no skeleton, no flicker).
import { useId, useState } from 'react';
import {
  Button,
  LineIcon,
  WorkspaceIcon,
  formatMoney,
  formatWholeNumber,
  parseWholeNumber,
} from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { adminLabel } from './collection-list.js';
import {
  lineAddKey,
  lineKey,
  lineRemoveKey,
  type LineField,
  type LineState,
  type LinesMeta,
  type PickedItem,
  type QuoteMeta,
} from './form-lines.js';
import { LinePicker } from './line-picker.js';
import { RecordPicker, type Choice } from './record-picker.js';
import { vi } from './i18n/vi.js';

type Schema = WorkspaceSchema;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
const picked = (field: LineField) =>
  field.kind === 'ref' || field.kind === 'member';
const numeric = (field: LineField) =>
  field.kind === 'int' || field.kind === 'money';
const label = (field: LineField) => adminLabel(field.labelKey);

/** Read-only quote value; numbers use the shared whole-number/money format. */
export function quoteText(
  column: QuoteMeta['values'][number],
  value: unknown,
): string {
  if (typeof value === 'number' && Number.isSafeInteger(value))
    return column.kind === 'money'
      ? formatMoney(value)
      : formatWholeNumber(value);
  if (typeof value === 'string' && value !== '') return value;
  return '—';
}

export function QuoteValues({
  columns,
  values,
  className,
}: {
  columns: QuoteMeta['values'];
  values: Readonly<Record<string, unknown>> | undefined;
  className: string;
}) {
  if (!columns.length) return null;
  return (
    <dl className={className}>
      {columns.map((column) => (
        <div key={column.field} data-quote={column.field}>
          <dt>{adminLabel(column.labelKey)}</dt>
          <dd>{quoteText(column, values?.[column.field])}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface LineQuote {
  values?: Readonly<Record<string, unknown>>;
}

export function RecordLines({
  workspaceId,
  schema,
  meta,
  quote,
  lines,
  quotes,
  issues,
  errors,
  countError,
  register,
  onAdd,
  onRemove,
  onEdit,
  onPick,
  onPicked,
}: {
  workspaceId: string;
  schema: Schema;
  meta: LinesMeta;
  quote: QuoteMeta | undefined;
  lines: readonly LineState[];
  /** Latest quote per line uid. */
  quotes: Readonly<Record<string, LineQuote>>;
  /** Quote issues already turned into text, keyed like `errors`. */
  issues: Readonly<Record<string, string>>;
  errors: Readonly<Record<string, string>>;
  countError: string | undefined;
  register: (key: string, element: HTMLElement | null) => void;
  onAdd: () => void;
  onRemove: (uid: string) => void;
  onEdit: (uid: string, input: string, value: string) => void;
  onPick: (uid: string, input: string, choice: Choice | undefined) => void;
  /** ADR-026 §6.8 A: adds the picked items; false when over `max`. */
  onPicked?: ((picked: readonly PickedItem[]) => boolean) | undefined;
}) {
  const base = useId();
  const picker = meta.picker;
  const initial = meta.initial;
  const itemInput = picker ? picker.input : initial?.input;
  const [picking, setPicking] = useState(false);
  const blockId = `${base}-lines`;
  return (
    <section
      className="record-lines"
      aria-labelledby={`${blockId}-title`}
      ref={(element) => {
        register(meta.input, element);
      }}
      tabIndex={-1}
    >
      <h2 id={`${blockId}-title`} className="record-lines-title">
        {adminLabel(meta.labelKey)}
      </h2>
      {lines.length ? (
        <ol className="record-line-list">
          {lines.map((line, index) => {
            const titleId = `${blockId}-${line.uid}-title`;
            const lineError = errors[lineKey(line.uid)];
            const lineIssue = issues[lineKey(line.uid)];
            // The picked item names the line when it has one; else its number.
            const name =
              (itemInput ? line.choices[itemInput]?.label : undefined) ||
              Object.values(line.choices).find((choice) => choice.label !== '')
                ?.label;
            return (
              <li
                key={line.uid}
                className="record-line"
                data-line={index}
                aria-labelledby={titleId}
              >
                <div className="record-line-head">
                  <h3 id={titleId}>
                    {fill(vi['admin.line_title'], { n: String(index + 1) })}
                  </h3>
                  {/* ADR-026 §6.9 B: a prefilled line is never removed. */}
                  {!initial && (
                    <Button
                      tone="ghost"
                      className="icon record-line-remove"
                      aria-label={
                        name
                          ? fill(vi['admin.line_remove_named'], { name })
                          : fill(vi['admin.line_remove'], {
                              n: String(index + 1),
                            })
                      }
                      ref={(element) => {
                        register(lineRemoveKey(line.uid), element);
                      }}
                      onClick={() => {
                        onRemove(line.uid);
                      }}
                    >
                      <LineIcon kind="trash-2" />
                    </Button>
                  )}
                </div>
                <div className="record-line-fields">
                  {meta.fields.map((field) => (
                    <LineInput
                      key={field.input}
                      workspaceId={workspaceId}
                      schema={schema}
                      field={field}
                      line={line}
                      htmlId={`${blockId}-${line.uid}-${field.input}`}
                      error={errors[lineKey(line.uid, field.input)]}
                      issue={issues[lineKey(line.uid, field.input)]}
                      register={register}
                      onEdit={onEdit}
                      onPick={onPick}
                      picker={picker}
                      initial={initial}
                    />
                  ))}
                </div>
                {quote && (
                  <QuoteValues
                    className="record-line-values"
                    columns={quote.lineValues}
                    values={quotes[line.uid]?.values}
                  />
                )}
                <div
                  className="record-error"
                  id={`${blockId}-${line.uid}-error`}
                  ref={(element) => {
                    register(lineKey(line.uid), element);
                  }}
                  tabIndex={-1}
                >
                  {lineError && (
                    <p>
                      <LineIcon kind="circle-alert" />
                      {lineError}
                    </p>
                  )}
                  {lineIssue && (
                    <p className="record-issue">
                      <LineIcon kind="circle-alert" />
                      {lineIssue}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="record-hint">{vi['admin.lines_empty']}</p>
      )}
      <div className="record-error" id={`${blockId}-count`} role="alert">
        {countError && <p>{countError}</p>}
      </div>
      {/* ADR-026 §6.9 B: prefilled lines are neither added nor removed. */}
      {!initial && (
        <div className="record-lines-add">
          {/* ADR-026 §6.8 A: with a picker, items come only from it. */}
          <Button
            onClick={
              picker
                ? () => {
                    setPicking(true);
                  }
                : onAdd
            }
            aria-describedby={`${blockId}-count`}
            ref={(element) => {
              register(lineAddKey(meta.input), element);
            }}
          >
            <WorkspaceIcon kind="plus" />
            {picker ? adminLabel(picker.keys.title) : vi['admin.line_add']}
          </Button>
        </div>
      )}
      {picker && picking && onPicked && (
        <LinePicker
          workspaceId={workspaceId}
          picker={picker}
          max={meta.max}
          onClose={() => {
            setPicking(false);
          }}
          onSubmit={(picked) => {
            const ok = onPicked(picked);
            if (ok) setPicking(false);
            return ok;
          }}
        />
      )}
    </section>
  );
}

function LineInput({
  workspaceId,
  schema,
  field,
  line,
  htmlId,
  error,
  issue,
  register,
  onEdit,
  onPick,
  picker,
  initial,
}: {
  workspaceId: string;
  schema: Schema;
  field: LineField;
  line: LineState;
  htmlId: string;
  error: string | undefined;
  issue: string | undefined;
  register: (key: string, element: HTMLElement | null) => void;
  onEdit: (uid: string, input: string, value: string) => void;
  onPick: (uid: string, input: string, choice: Choice | undefined) => void;
  picker?: LinesMeta['picker'];
  initial?: LinesMeta['initial'];
}) {
  const key = lineKey(line.uid, field.input);
  // ADR-026 §6.9 B: the prefilled item is read-only text with its stepper.
  const itemInput = picker ? picker.input : initial?.input;
  const quantityInput = picker ? picker.quantityInput : initial?.quantityInput;
  const value = line.values[field.input] ?? '';
  const common = {
    id: htmlId,
    name: `${line.uid}.${field.input}`,
    ref: (element: HTMLElement | null) => {
      register(key, element);
    },
    value,
    'aria-describedby': `${htmlId}-error`,
    'aria-invalid': error !== undefined ? true : undefined,
    'aria-required': field.required ? true : undefined,
    className: 'input record-input',
  } as const;
  const change = (next: string) => {
    onEdit(line.uid, field.input, next);
  };
  // ADR-026 §6.8 A: the picked item is read-only text (change it by removing
  // the line); the name comes from the pick or from the saved line's refs.
  // ADR-026 §6.9 B: a prefilled item is read-only too, named by its title.
  if (itemInput !== undefined && field.input === itemInput)
    return (
      <div className="field record-field" data-field={field.input}>
        <span className="record-label" id={`${htmlId}-label`}>
          {label(field)}
        </span>
        <span
          id={htmlId}
          className="record-line-item"
          role="textbox"
          aria-readonly="true"
          aria-labelledby={`${htmlId}-label`}
          aria-describedby={`${htmlId}-error`}
          aria-invalid={error !== undefined ? true : undefined}
          tabIndex={-1}
          ref={(element) => {
            register(key, element);
          }}
        >
          {line.choices[field.input]?.label ?? '—'}
        </span>
        <div className="record-error" id={`${htmlId}-error`}>
          {error && <p>{error}</p>}
          {!error && issue && <p className="record-issue">{issue}</p>}
        </div>
      </div>
    );
  if (quantityInput !== undefined && field.input === quantityInput) {
    const parsed = parseWholeNumber(value, { money: false });
    const count = parsed.ok ? parsed.value : undefined;
    const step = (delta: number) => {
      // components/K01 §1: minus at 1 keeps 1; removing is the trash button.
      // ADR-026 §6.9 B: a prefilled line counts from 0 (the command drops a
      // zero row).
      const next = Math.max(picker ? 1 : 0, (count ?? 0) + delta);
      change(formatWholeNumber(next));
    };
    return (
      <div className="field record-field" data-field={field.input}>
        <label htmlFor={htmlId}>
          {field.required
            ? fill(vi['admin.required'], { field: label(field) })
            : label(field)}
        </label>
        <div className="record-stepper">
          {/* The stepper speeds up touch; the number input stays the
              accessible way to set the quantity (no copy key for the
              buttons yet, see the PR). */}
          <Button
            tone="ghost"
            className="icon"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => {
              step(-1);
            }}
          >
            <LineIcon kind="minus" />
          </Button>
          <input
            {...common}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            onChange={(event) => {
              change(event.target.value);
            }}
          />
          <Button
            tone="ghost"
            className="icon"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => {
              step(1);
            }}
          >
            <LineIcon kind="plus" />
          </Button>
        </div>
        <div className="record-error" id={`${htmlId}-error`}>
          {error && <p>{error}</p>}
          {!error && issue && <p className="record-issue">{issue}</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="field record-field" data-field={field.input}>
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
          value={value}
          choice={line.choices[field.input]}
          htmlId={htmlId}
          describedBy={`${htmlId}-error`}
          invalid={error !== undefined}
          required={field.required}
          fullScreen
          buttonRef={(element) => {
            register(key, element);
          }}
          onPick={(next) => {
            onPick(line.uid, field.input, next);
          }}
        />
      ) : field.kind === 'bool' ? (
        // The wrapper is the 44px hit area of the box (K01-P7 AC14).
        <label className="record-check-hit">
          <input
            id={htmlId}
            name={`${line.uid}.${field.input}`}
            ref={(element) => {
              register(key, element);
            }}
            type="checkbox"
            className="record-check"
            checked={value === 'true'}
            aria-describedby={`${htmlId}-error`}
            aria-invalid={error !== undefined ? true : undefined}
            onChange={(event) => {
              change(String(event.target.checked));
            }}
          />
        </label>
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
          {Object.entries(field.enumLabels ?? {}).map(([option, labelKey]) => (
            <option key={option} value={option}>
              {adminLabel(labelKey)}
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
        {!error && issue && <p className="record-issue">{issue}</p>}
      </div>
    </div>
  );
}
