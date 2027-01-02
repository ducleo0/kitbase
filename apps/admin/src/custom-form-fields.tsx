// C16-S06 T05: custom fields in the create and edit forms (flow C05 T19,
// T22-T26; ADR-025 §2, §4). Shown after the built-in fields, by kind.
import {
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { Button } from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import type { CustomFieldMeta } from './custom-field.js';
import { CustomValue } from './custom-value.js';
import { parseCustom, selectableOptions } from './custom-values.js';
import { MultiSelectEditor } from './multi-select-editor.js';
import { RelationChips } from './relation-chips.js';
import { RelationEditor } from './relation-editor.js';
import type { RelationRef } from './relation-refs.js';
import { RecordPicker, referenceSource, type Choice } from './record-picker.js';
import { vi } from './i18n/vi.js';

type Schema = WorkspaceSchema;

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

const stars = [1, 2, 3, 4, 5] as const;
const starPoints =
  '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2';

/** The chosen option values of a Multi-select form field (stored as JSON). */
function multiSelected(field: CustomFieldMeta, text: string): string[] {
  const parsed = parseCustom(field, text);
  return parsed.ok && Array.isArray(parsed.value) ? parsed.value : [];
}

/** C16-S07: chips of a multiple Relation field; a hidden target shows no title. */
function relationRefs(
  ids: readonly string[],
  choices: readonly Choice[],
  denied: boolean,
): RelationRef[] {
  return ids.map((id) => {
    const choice = choices.find((item) => item.id === id);
    if (!choice)
      return denied
        ? { id, title: null, hidden: true }
        : { id, title: null, hidden: false, missing: true };
    if (choice.hidden) return { id: choice.id, title: null, hidden: true };
    if (choice.label === '—')
      return { id: choice.id, title: null, hidden: false, missing: true };
    return { id: choice.id, title: choice.label, hidden: false };
  });
}

function inputType(kind: string) {
  switch (kind) {
    case 'phone':
      return 'tel';
    case 'email':
      return 'email';
    case 'date':
      return 'date';
    case 'datetime':
      return 'datetime-local';
    default:
      return 'text';
  }
}

function inputMode(kind: string) {
  switch (kind) {
    case 'phone':
      return 'tel';
    case 'email':
      return 'email';
    case 'number':
      return 'decimal';
    case 'money':
      return 'numeric';
    case 'url':
      return 'url';
    default:
      return undefined;
  }
}

export function CustomFormFields({
  fields,
  values,
  errors,
  onChange,
  workspaceId,
  entity,
  canCreate,
  schema,
  relationChoices,
  onRelation,
  register,
}: {
  fields: readonly CustomFieldMeta[];
  values: Readonly<Record<string, string>>;
  errors: Readonly<Record<string, string>>;
  onChange: (key: string, value: string) => void;
  workspaceId: string;
  entity: string;
  /** Owner only: "Tạo lựa chọn" in the Multi-select editor (T22). */
  canCreate: boolean;
  schema: Schema;
  /** C16-S07: chosen records of each Relation field, named from `refs`. */
  relationChoices: Readonly<Record<string, readonly Choice[]>>;
  onRelation: (key: string, choices: Choice[]) => void;
  /** Registers a pick button for "focus the first failed field". */
  register?: (key: string, element: HTMLElement | null) => void;
}): ReactNode {
  const [openMulti, setOpenMulti] = useState<string>();
  const [openRelation, setOpenRelation] = useState<string>();
  return (
    <>
      {fields.map((field) => {
        const value = values[field.key] ?? '';
        const error = errors[`custom.${field.key}`];
        const htmlId = `record-field-custom.${field.key}`;
        const starDefault = /^[1-5]$/.test(value) ? value : '1';
        const relationChoiceList = relationChoices[field.key] ?? [];
        const relationSource =
          field.kind === 'relation'
            ? referenceSource(schema, field.target)
            : undefined;
        const relationIds =
          field.kind === 'relation' && field.multiple
            ? multiSelected(field, value)
            : [];
        const relationChoice =
          field.kind === 'relation' && !field.multiple
            ? relationChoiceList.find((item) => item.id === value)
            : undefined;
        const change = (next: string) => {
          onChange(field.key, next);
        };
        const common = {
          id: htmlId,
          name: `custom.${field.key}`,
          value,
          'aria-describedby': `${htmlId}-error`,
          'aria-invalid': error !== undefined ? true : undefined,
          className: 'input record-input',
        } as const;
        return (
          <div className="field record-field" key={field.key}>
            {field.kind === 'rating' ? (
              <label
                id={`${htmlId}-label`}
                htmlFor={`${htmlId}-${starDefault}`}
              >
                {field.label}
              </label>
            ) : (
              <label htmlFor={htmlId}>{field.label}</label>
            )}
            {field.kind === 'relation' ? (
              field.multiple ? (
                <>
                  <RelationChips
                    refs={relationRefs(
                      relationIds,
                      relationChoiceList,
                      relationSource === undefined,
                    )}
                  />
                  <Button
                    id={htmlId}
                    ref={(element) => {
                      register?.(`custom.${field.key}`, element);
                    }}
                    className="record-input custom-multi-button"
                    aria-describedby={`${htmlId}-error`}
                    aria-invalid={error !== undefined ? true : undefined}
                    aria-haspopup="dialog"
                    disabled={relationSource === undefined}
                    onClick={(event) => {
                      event.currentTarget.focus();
                      setOpenRelation(
                        openRelation === field.key ? undefined : field.key,
                      );
                    }}
                  >
                    {fill(vi['admin.pick'], { field: field.label })}
                  </Button>
                  {relationSource === undefined && (
                    <p className="record-hint">{vi['admin.pick_denied']}</p>
                  )}
                  {openRelation === field.key &&
                    relationSource !== undefined && (
                      <RelationEditor
                        workspaceId={workspaceId}
                        source={relationSource}
                        current={relationChoiceList}
                        label={field.label}
                        onSave={(list) => {
                          setOpenRelation(undefined);
                          onChange(
                            field.key,
                            list.length
                              ? JSON.stringify(list.map((item) => item.id))
                              : '',
                          );
                          onRelation(field.key, list);
                        }}
                        onCancel={() => {
                          setOpenRelation(undefined);
                        }}
                      />
                    )}
                </>
              ) : (
                <RecordPicker
                  workspaceId={workspaceId}
                  schema={schema}
                  field={{
                    kind: 'ref',
                    ref: field.target,
                    label: field.label,
                  }}
                  value={value}
                  choice={relationChoice}
                  htmlId={htmlId}
                  describedBy={`${htmlId}-error`}
                  invalid={error !== undefined}
                  required={false}
                  buttonRef={(element) => {
                    register?.(`custom.${field.key}`, element);
                  }}
                  onPick={(next) => {
                    onChange(field.key, next?.id ?? '');
                    onRelation(field.key, next ? [next] : []);
                  }}
                />
              )
            ) : field.kind === 'bool' ? (
              <input
                id={htmlId}
                name={`custom.${field.key}`}
                type="checkbox"
                className="record-check"
                checked={value === 'true'}
                aria-describedby={`${htmlId}-error`}
                aria-invalid={error !== undefined ? true : undefined}
                onChange={(event) => {
                  change(event.target.checked ? 'true' : '');
                }}
              />
            ) : field.kind === 'longtext' ? (
              <textarea
                {...common}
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
                  {value
                    ? vi['admin.remove_choice']
                    : fill(vi['admin.pick'], { field: field.label })}
                </option>
                {selectableOptions(field, value).map((option) => (
                  <option
                    key={option.value}
                    value={option.value}
                    disabled={option.archived}
                  >
                    {option.archived
                      ? fill(vi['admin.option_archived'], {
                          name: option.label,
                        })
                      : option.label}
                  </option>
                ))}
              </select>
            ) : field.kind === 'multi_select' ? (
              <>
                <Button
                  id={htmlId}
                  className="record-input custom-multi-button"
                  aria-describedby={`${htmlId}-error`}
                  aria-invalid={error !== undefined ? true : undefined}
                  onClick={(event) => {
                    event.currentTarget.focus();
                    setOpenMulti(
                      openMulti === field.key ? undefined : field.key,
                    );
                  }}
                >
                  <CustomValue
                    meta={field}
                    value={multiSelected(field, value)}
                  />
                </Button>
                {openMulti === field.key && (
                  <MultiSelectEditor
                    workspaceId={workspaceId}
                    entity={entity}
                    meta={field}
                    current={multiSelected(field, value)}
                    canCreate={canCreate}
                    label={field.label}
                    onSave={(list) => {
                      setOpenMulti(undefined);
                      change(JSON.stringify(list ?? []));
                    }}
                    onCancel={() => {
                      setOpenMulti(undefined);
                    }}
                  />
                )}
              </>
            ) : field.kind === 'rating' ? (
              <div
                role="radiogroup"
                aria-labelledby={`${htmlId}-label`}
                aria-describedby={`${htmlId}-error`}
                aria-invalid={error !== undefined ? true : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--kb-space-1)',
                  flexWrap: 'wrap',
                }}
              >
                {stars.map((n) => {
                  const checked = value === String(n);
                  // Demo C05-twenty-demo.html T26: every star up to the value
                  // is filled; aria-checked still marks only the picked radio.
                  const filled = /^[1-5]$/.test(value) && n <= Number(value);
                  return (
                    <Button
                      key={n}
                      id={`${htmlId}-${String(n)}`}
                      role="radio"
                      aria-checked={checked}
                      aria-label={fill(vi['admin.rating_star'], {
                        n: String(n),
                      })}
                      tabIndex={starDefault === String(n) ? 0 : -1}
                      style={{ width: 44, height: 44, padding: 0 }}
                      onClick={() => {
                        change(String(n));
                      }}
                      onKeyDown={(
                        event: ReactKeyboardEvent<HTMLButtonElement>,
                      ) => {
                        if (
                          event.key !== 'ArrowLeft' &&
                          event.key !== 'ArrowRight'
                        )
                          return;
                        event.preventDefault();
                        const start = /^[1-5]$/.test(value) ? Number(value) : n;
                        const next = Math.min(
                          5,
                          Math.max(
                            1,
                            start + (event.key === 'ArrowRight' ? 1 : -1),
                          ),
                        );
                        change(String(next));
                        document
                          .getElementById(`${htmlId}-${String(next)}`)
                          ?.focus();
                      }}
                    >
                      <svg
                        className={`custom-star${filled ? ' full' : ''}`}
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <polygon points={starPoints} />
                      </svg>
                    </Button>
                  );
                })}
                <Button
                  onClick={() => {
                    change('');
                  }}
                >
                  {vi['admin.rating_none']}
                </Button>
              </div>
            ) : (
              <input
                {...common}
                type={inputType(field.kind)}
                inputMode={inputMode(field.kind)}
                autoComplete="off"
                onChange={(event) => {
                  change(event.target.value);
                }}
              />
            )}
            <div className="record-error" id={`${htmlId}-error`}>
              {error && <p>{error}</p>}
            </div>
          </div>
        );
      })}
    </>
  );
}
