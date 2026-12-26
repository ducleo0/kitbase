// ADR-026 §6.7: value lines block of a generated form (components/K01.md §8).
// One fieldset per line ("Thuộc tính {n}"), text fields, and a list of values
// where each value is one row: saved values are read-only and only
// removable; commas split typed text into rows.
import { useId, type KeyboardEvent } from 'react';
import {
  Button,
  LineIcon,
  WorkspaceIcon,
} from '../../../packages/ui/src/index.js';
import { adminLabel } from './collection-list.js';
import {
  valueKey,
  type ValueField,
  type ValueLine,
  type ValueLinesMeta,
} from './form-values.js';

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

/** Focus key of a value row, a line's add-value button, and the add-line button. */
export const itemKey = (uid: string) => `item:${uid}`;
export const addValueKey = (line: string) => `add-value:${line}`;
export const addLineKey = (input: string) => `add-line:${input}`;

export function RecordValues({
  meta,
  lines,
  messages,
  invalid,
  busy,
  register,
  onText,
  onType,
  onEnter,
  onAddValue,
  onRemoveValue,
  onAddLine,
  onRemoveLine,
}: {
  meta: ValueLinesMeta;
  lines: readonly ValueLine[];
  /** Error or issue text by `valueKey`. */
  messages: Readonly<Record<string, string>>;
  /** Value uids marked invalid. */
  invalid: ReadonlySet<string>;
  busy: boolean;
  register: (key: string, element: HTMLElement | null) => void;
  onText: (line: string, input: string, value: string) => void;
  onType: (line: string, item: string, value: string) => void;
  onEnter: (line: string, item: string) => void;
  onAddValue: (line: string) => void;
  onRemoveValue: (line: string, item: string) => void;
  onAddLine: () => void;
  onRemoveLine: (line: string) => void;
}) {
  const base = useId();
  const keys = meta.keys;
  return (
    <div className="record-values">
      {lines.map((line, index) => {
        const n = String(index + 1);
        return (
          <fieldset
            key={line.uid}
            className="record-value-line"
            data-line={index}
          >
            <legend className="record-value-legend">
              <span>{fill(adminLabel(keys.line), { n })}</span>
            </legend>
            <Button
              tone="ghost"
              className="icon record-value-remove"
              aria-label={fill(adminLabel(keys.remove), { n })}
              aria-disabled={busy ? true : undefined}
              onClick={() => {
                if (!busy) onRemoveLine(line.uid);
              }}
            >
              <LineIcon kind="trash-2" />
            </Button>
            {meta.fields.map((field) =>
              field.kind === 'text' ? (
                <TextField
                  key={field.input}
                  field={field}
                  line={line}
                  first={index === 0}
                  htmlId={`${base}-${line.uid}-${field.input}`}
                  message={messages[valueKey(line.uid, field.input)]}
                  busy={busy}
                  register={register}
                  onText={onText}
                />
              ) : (
                <ListField
                  key={field.input}
                  meta={meta}
                  field={field}
                  line={line}
                  htmlId={`${base}-${line.uid}-${field.input}`}
                  message={messages[valueKey(line.uid, field.input)]}
                  invalid={invalid}
                  busy={busy}
                  register={register}
                  onType={onType}
                  onEnter={onEnter}
                  onAddValue={onAddValue}
                  onRemoveValue={onRemoveValue}
                />
              ),
            )}
            <div className="record-error">
              {messages[valueKey(line.uid)] && (
                <p>
                  <LineIcon kind="circle-alert" />
                  {messages[valueKey(line.uid)]}
                </p>
              )}
            </div>
          </fieldset>
        );
      })}
      {lines.length < meta.max && (
        <div className="record-values-add">
          <Button
            ref={(element) => {
              register(addLineKey(meta.input), element);
            }}
            aria-disabled={busy ? true : undefined}
            onClick={() => {
              if (!busy) onAddLine();
            }}
          >
            <WorkspaceIcon kind="plus" />
            {adminLabel(keys.add)}
          </Button>
        </div>
      )}
    </div>
  );
}

function TextField({
  field,
  line,
  first,
  htmlId,
  message,
  busy,
  register,
  onText,
}: {
  field: ValueField;
  line: ValueLine;
  first: boolean;
  htmlId: string;
  message: string | undefined;
  busy: boolean;
  register: (key: string, element: HTMLElement | null) => void;
  onText: (line: string, input: string, value: string) => void;
}) {
  // A text hint shows on the first line only (ADR-026 §6.7).
  const hint = first && field.hintKey ? adminLabel(field.hintKey) : undefined;
  return (
    <div className="field record-field">
      <label htmlFor={htmlId}>{adminLabel(field.labelKey)}</label>
      <input
        id={htmlId}
        className="input record-input"
        ref={(element) => {
          register(valueKey(line.uid, field.input), element);
        }}
        value={line.texts[field.input] ?? ''}
        autoComplete="off"
        enterKeyHint="next"
        maxLength={field.maxLength}
        readOnly={busy}
        aria-describedby={`${htmlId}-line`}
        aria-invalid={message !== undefined ? true : undefined}
        onChange={(event) => {
          onText(line.uid, field.input, event.target.value);
        }}
      />
      <div className="record-error record-value-hint" id={`${htmlId}-line`}>
        {message ? (
          <p>
            <LineIcon kind="circle-alert" />
            {message}
          </p>
        ) : hint ? (
          <p className="record-hint">{hint}</p>
        ) : null}
      </div>
    </div>
  );
}

function ListField({
  meta,
  field,
  line,
  htmlId,
  message,
  invalid,
  busy,
  register,
  onType,
  onEnter,
  onAddValue,
  onRemoveValue,
}: {
  meta: ValueLinesMeta;
  field: ValueField;
  line: ValueLine;
  htmlId: string;
  message: string | undefined;
  invalid: ReadonlySet<string>;
  busy: boolean;
  register: (key: string, element: HTMLElement | null) => void;
  onType: (line: string, item: string, value: string) => void;
  onEnter: (line: string, item: string) => void;
  onAddValue: (line: string) => void;
  onRemoveValue: (line: string, item: string) => void;
}) {
  const keys = meta.keys;
  const hasSaved = line.items.some((item) => item.saved);
  const hint =
    hasSaved && keys.savedHint
      ? adminLabel(keys.savedHint)
      : field.hintKey
        ? adminLabel(field.hintKey)
        : undefined;
  const lineId = `${htmlId}-line`;
  return (
    <div
      className="field record-field"
      role="group"
      aria-labelledby={`${htmlId}-label`}
      ref={(element) => {
        register(valueKey(line.uid, field.input), element);
      }}
      tabIndex={-1}
    >
      <span className="record-value-label" id={`${htmlId}-label`}>
        {adminLabel(field.labelKey)}
      </span>
      <ul className="record-value-items">
        {line.items.map((item, k) => {
          const label = fill(adminLabel(keys.value), { n: String(k + 1) });
          const bad = invalid.has(item.uid) ? true : undefined;
          return (
            <li key={item.uid}>
              {item.saved ? (
                <span
                  className="input record-input record-value-saved"
                  role="textbox"
                  aria-readonly="true"
                  aria-label={label}
                  aria-invalid={bad}
                  aria-describedby={lineId}
                  tabIndex={0}
                  ref={(element) => {
                    register(itemKey(item.uid), element);
                  }}
                >
                  {item.text}
                </span>
              ) : (
                <input
                  className="input record-input"
                  ref={(element) => {
                    register(itemKey(item.uid), element);
                  }}
                  value={item.text}
                  aria-label={label}
                  aria-invalid={bad}
                  aria-describedby={lineId}
                  autoComplete="off"
                  enterKeyHint="next"
                  maxLength={field.maxLength}
                  readOnly={busy}
                  onChange={(event) => {
                    onType(line.uid, item.uid, event.target.value);
                  }}
                  onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing)
                      return;
                    event.preventDefault();
                    onEnter(line.uid, item.uid);
                  }}
                />
              )}
              <Button
                tone="ghost"
                className="icon record-value-remove"
                aria-label={fill(adminLabel(keys.removeValue), {
                  value: item.text.trim() || String(k + 1),
                })}
                aria-disabled={busy ? true : undefined}
                onClick={() => {
                  if (!busy) onRemoveValue(line.uid, item.uid);
                }}
              >
                <LineIcon kind="trash-2" />
              </Button>
            </li>
          );
        })}
      </ul>
      <div className="record-error record-value-hint" id={lineId}>
        {message ? (
          <p>
            <LineIcon kind="circle-alert" />
            {message}
          </p>
        ) : hint ? (
          <p className="record-hint">{hint}</p>
        ) : null}
      </div>
      <div>
        <Button
          tone="ghost"
          className="record-value-add"
          ref={(element) => {
            register(addValueKey(line.uid), element);
          }}
          aria-disabled={busy ? true : undefined}
          onClick={() => {
            if (!busy) onAddValue(line.uid);
          }}
        >
          <WorkspaceIcon kind="plus" />
          {adminLabel(keys.addValue)}
        </Button>
      </div>
    </div>
  );
}
