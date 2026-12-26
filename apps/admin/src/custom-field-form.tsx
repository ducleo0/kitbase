// C16-S05 · Add, edit and archive a custom field from the table (flow C05
// T13 to T16, T20, T21, T31). One component owns the kind list, the field
// form, the column menu and the toast; the list only says what is open.
import {
  useEffect,
  useRef,
  useState,
  type SyntheticEvent,
  type ReactNode,
} from 'react';
import {
  Button,
  Dialog,
  FieldKindIcon,
  Input,
  Menu,
} from '../../../packages/ui/src/index.js';
import type { WorkspaceSchema } from '../../../packages/sdk/src/workspace-schema.js';
import { SavedToast } from './saved-toast.js';
import { vi } from './i18n/vi.js';
import {
  blankOption,
  decimalExample,
  defineBody,
  fieldLimit,
  filterKinds,
  hasOptions,
  initialState,
  kindName,
  placeRejection,
  relationTargets,
  runFieldCommand,
  updateBody,
  validate,
  type CommandOutcome,
  type CustomFieldMeta,
  type FormErrors,
  type FormState,
  type Placed,
} from './custom-field.js';

export type FieldUi =
  | { step: 'kind' }
  | { step: 'new'; kind: string }
  | { step: 'menu'; field: CustomFieldMeta; fieldId: string }
  | { step: 'edit'; field: CustomFieldMeta; fieldId: string }
  | { step: 'archive'; field: CustomFieldMeta; fieldId: string };

const copy = vi as Readonly<Partial<Record<string, string>>>;
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
const colors = [0, 1, 2, 3, 4, 5, 6] as const;
const colorName = (color: number) =>
  copy[color ? `admin.color.${String(color)}` : 'admin.color.none'] ?? '';
const Dot = ({ color }: { color: number }) => (
  <span
    className={`field-dot${color ? ` field-dot-${String(color)}` : ''}`}
    aria-hidden="true"
  />
);

function useAttempt() {
  const attempt = useRef<{ body: string; key: string }>(undefined);
  return (body: unknown) => {
    const text = JSON.stringify(body);
    if (attempt.current?.body !== text)
      attempt.current = { body: text, key: crypto.randomUUID() };
    return attempt.current.key;
  };
}

function KindList({
  count,
  onPick,
  onClose,
}: {
  count: number;
  onPick: (kind: string) => void;
  onClose: () => void;
}) {
  const [term, setTerm] = useState('');
  const kinds = filterKinds(term);
  if (count >= fieldLimit)
    return (
      <Dialog title={vi['admin.add_field']} onClose={onClose}>
        <p role="alert">
          {fill(vi['admin.field_limit'], { max: String(fieldLimit) })}
        </p>
        <Button onClick={onClose}>{vi['common.close']}</Button>
      </Dialog>
    );
  return (
    <Dialog title={vi['admin.field_kind_choose']} onClose={onClose}>
      <Input
        autoFocus
        aria-label={vi['admin.field_kind_choose']}
        value={term}
        onChange={(event) => {
          setTerm(event.target.value);
        }}
        onKeyDown={(event) => {
          const first = kinds[0];
          if (event.key === 'Enter' && first) {
            event.preventDefault();
            onPick(first.kind);
          }
        }}
      />
      <ul className="field-kinds">
        {kinds.map((item) => (
          <li key={item.kind}>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                onPick(item.kind);
              }}
            >
              <FieldKindIcon kind={item.kind} />
              {vi[item.copy]}
            </button>
          </li>
        ))}
      </ul>
      <Button onClick={onClose}>{vi['admin.field_cancel']}</Button>
    </Dialog>
  );
}

function FieldForm({
  workspaceId,
  entity,
  schema,
  kind,
  field,
  fieldId,
  count,
  onBack,
  onClose,
  onDone,
}: {
  workspaceId: string;
  entity: string;
  schema: WorkspaceSchema;
  kind: string;
  field?: CustomFieldMeta | undefined;
  fieldId?: string | undefined;
  count: number;
  onBack?: (() => void) | undefined;
  onClose: () => void;
  onDone: (result: { runId: string; text: string; created: boolean }) => void;
}) {
  const targets = relationTargets(schema);
  const [state, setState] = useState<FormState>(() =>
    initialState(kind, field, targets),
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [banner, setBanner] = useState<string>();
  const [openColor, setOpenColor] = useState<number>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const attempt = useAttempt();
  const optionsRef = useRef<HTMLFieldSetElement>(null);
  const editing = field !== undefined;
  const patch = (next: Partial<FormState>) => {
    setState((current) => ({ ...current, ...next }));
  };
  const setOption = (
    id: number,
    next: Partial<FormState['options'][number]>,
  ) => {
    setState((current) => ({
      ...current,
      options: current.options.map((option) =>
        option.id === id ? { ...option, ...next } : option,
      ),
    }));
    setErrors((current) => ({ ...current, options: undefined }));
  };
  const place = (placed: Placed) => {
    if (placed.at === 'banner') setBanner(placed.text);
    else setErrors({ [placed.at]: placed.key });
  };
  const problem = (outcome: CommandOutcome) => {
    if (outcome.status === 'offline' || outcome.status === 'failed')
      setBanner(vi['admin.field_save_error']);
    else if (outcome.status === 'session') setBanner(vi['admin.session_error']);
    else if (outcome.status === 'rejected')
      place(placeRejection(outcome.codes));
  };
  useEffect(() => {
    if (errors.name) document.getElementById('field-name')?.focus();
    else if (errors.options)
      optionsRef.current
        ?.querySelector<HTMLInputElement>('input[type=text]')
        ?.focus();
  }, [errors]);
  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (sending.current) return;
    const found = validate(kind, state);
    setErrors(found);
    setBanner(undefined);
    if (found.name || found.options) return;
    const name =
      'platform.' + (editing ? 'update' : 'define') + '_custom_field';
    const body = editing
      ? fieldId
        ? updateBody(field, fieldId, state)
        : undefined
      : defineBody(entity, kind, state);
    if (!body) {
      onClose();
      return;
    }
    sending.current = true;
    setBusy(true);
    try {
      const outcome = await runFieldCommand(
        workspaceId,
        name,
        body,
        attempt({ name, body }),
      );
      if (outcome.status !== 'applied') {
        problem(outcome);
        return;
      }
      window.dispatchEvent(
        new CustomEvent('workspace-metadata-invalidated', {
          detail: { workspaceId },
        }),
      );
      const label = 'label' in body && body.label ? body.label : field?.label;
      onDone({
        runId: outcome.runId,
        created: !editing,
        text: fill(vi[editing ? 'admin.field_saved' : 'admin.field_created'], {
          name: label ?? '',
        }),
      });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  const targetLabel = (entityName: string | undefined) => {
    const found = targets.find((item) => item.entity === entityName);
    return found ? (copy[found.labelKey] ?? found.entity) : (entityName ?? '');
  };
  const option = (item: FormState['options'][number], index: number) => {
    const n = String(index + 1);
    return (
      <div className="field-option" key={item.id}>
        <button
          type="button"
          className="btn ghost field-swatch"
          aria-expanded={openColor === item.id}
          disabled={item.archived}
          aria-label={`${fill(vi['admin.option_color'], { n })}: ${colorName(item.color)}`}
          onClick={() => {
            setOpenColor(openColor === item.id ? undefined : item.id);
          }}
        >
          <Dot color={item.color} />
        </button>
        <Input
          type="text"
          value={item.label}
          readOnly={item.archived}
          aria-label={fill(vi['admin.option_label'], { n })}
          onChange={(event) => {
            setOption(item.id, { label: event.target.value });
          }}
        />
        {item.value ? (
          <Button
            tone="ghost"
            aria-label={fill(
              vi[
                item.archived ? 'admin.option_restore' : 'admin.option_archive'
              ],
              { n },
            )}
            onClick={() => {
              setOption(item.id, { archived: !item.archived });
            }}
          >
            {fill(
              vi[
                item.archived ? 'admin.option_restore' : 'admin.option_archive'
              ],
              { n },
            )}
          </Button>
        ) : (
          <Button
            tone="ghost"
            aria-label={fill(vi['admin.option_remove'], { n })}
            onClick={() => {
              setState((current) => ({
                ...current,
                options: current.options.filter(
                  (candidate) => candidate.id !== item.id,
                ),
              }));
            }}
          >
            ×
          </Button>
        )}
        {openColor === item.id && (
          <div
            className="field-swatches"
            role="group"
            aria-label={fill(vi['admin.option_color'], { n })}
          >
            {colors.map((color) => (
              <button
                type="button"
                key={color}
                className="btn ghost field-swatch"
                aria-pressed={item.color === color}
                aria-label={colorName(color)}
                onClick={() => {
                  setOption(item.id, { color });
                  setOpenColor(undefined);
                }}
              >
                <Dot color={color} />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };
  const radio = (
    name: string,
    checked: boolean,
    onChange: () => void,
    children: ReactNode,
    id?: string,
  ) => (
    <label className="field-radio" key={id}>
      <input type="radio" name={name} checked={checked} onChange={onChange} />
      {children}
    </label>
  );
  return (
    <Dialog
      title={editing ? vi['admin.field_edit'] : vi['admin.add_field']}
      onClose={onClose}
      className="field-form-dialog"
    >
      <form
        className="field-form"
        onSubmit={(event) => void submit(event)}
        noValidate
      >
        {banner && (
          <p className="record-banner" role="alert">
            {banner}
          </p>
        )}
        <p className="field-kind-row">
          <FieldKindIcon kind={kind} />
          <span>
            {vi['admin.field_kind']}: <strong>{kindName(kind)}</strong>
          </span>
          {!editing && onBack && (
            <Button tone="ghost" onClick={onBack}>
              {vi['admin.field_kind_back']}
            </Button>
          )}
        </p>
        {editing && <p>{vi['admin.kind_locked']}</p>}
        <label htmlFor="field-name">{vi['admin.field_name']}</label>
        <Input
          id="field-name"
          autoFocus
          autoComplete="off"
          value={state.label}
          aria-required="true"
          aria-invalid={errors.name ? true : undefined}
          aria-describedby="field-name-hint field-name-error"
          onChange={(event) => {
            patch({ label: event.target.value });
            setErrors((current) => ({ ...current, name: undefined }));
          }}
        />
        <small id="field-name-hint">{vi['admin.field_name_hint']}</small>
        <small id="field-name-error" className="error" role="alert">
          {errors.name ? vi[errors.name] : ''}
        </small>
        {kind === 'number' &&
          (editing ? (
            <p>
              {vi['admin.field_decimals']}: {decimalExample(field.scale ?? 0)}
            </p>
          ) : (
            <fieldset>
              <legend>{vi['admin.field_decimals']}</legend>
              {[0, 1, 2, 3, 4].map((scale) =>
                radio(
                  'scale',
                  state.scale === scale,
                  () => {
                    patch({ scale });
                  },
                  <span className="field-example">
                    {decimalExample(scale)}
                  </span>,
                  String(scale),
                ),
              )}
            </fieldset>
          ))}
        {kind === 'relation' &&
          (editing ? (
            <p>
              {vi['admin.relation_target']}: {targetLabel(field.target)} (
              {
                vi[
                  field.multiple ? 'admin.relation_many' : 'admin.relation_one'
                ]
              }
              ). {vi['admin.relation_locked']}
            </p>
          ) : (
            <>
              <fieldset>
                <legend>{vi['admin.relation_target']}</legend>
                {targets.map((target) =>
                  radio(
                    'target',
                    state.target === target.entity,
                    () => {
                      patch({ target: target.entity });
                    },
                    targetLabel(target.entity),
                    target.entity,
                  ),
                )}
              </fieldset>
              <fieldset>
                <legend>{vi['admin.relation_cardinality']}</legend>
                {radio(
                  'multiple',
                  !state.multiple,
                  () => {
                    patch({ multiple: false });
                  },
                  vi['admin.relation_one'],
                )}
                {radio(
                  'multiple',
                  state.multiple,
                  () => {
                    patch({ multiple: true });
                  },
                  vi['admin.relation_many'],
                )}
              </fieldset>
            </>
          ))}
        {hasOptions(kind) && (
          <fieldset ref={optionsRef} aria-describedby="field-options-error">
            <legend>{vi['admin.options']}</legend>
            {state.options.map(option)}
            <Button
              onClick={() => {
                setState((current) => ({
                  ...current,
                  options: [...current.options, blankOption()],
                }));
              }}
            >
              {vi['admin.option_add']}
            </Button>
            <small id="field-options-error" className="error" role="alert">
              {errors.options ? vi[errors.options] : ''}
            </small>
          </fieldset>
        )}
        <fieldset>
          <legend>{vi['admin.pii_question']}</legend>
          <small>{vi['admin.pii_hint']}</small>
          {radio(
            'pii',
            state.pii,
            () => {
              patch({ pii: true });
            },
            vi['admin.pii_yes'],
          )}
          {radio(
            'pii',
            !state.pii,
            () => {
              patch({ pii: false });
            },
            vi['admin.pii_no'],
          )}
        </fieldset>
        {!editing && (
          <small>
            {fill(vi['admin.field_count'], {
              count: String(count),
              max: String(fieldLimit),
            })}
          </small>
        )}
        <div className="field-actions">
          <Button onClick={onClose}>{vi['admin.field_cancel']}</Button>
          <Button type="submit" tone="primary" disabled={busy}>
            {busy
              ? vi['admin.saving']
              : editing
                ? vi['admin.field_save']
                : vi['admin.add_field']}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Everything of S05 that opens over the table; `ui` is owned by the list. */
export function CustomFieldTools({
  workspaceId,
  entity,
  schema,
  fields,
  ui,
  onUi,
  onCreated,
  onArchived,
}: {
  workspaceId: string;
  entity: string;
  schema: WorkspaceSchema;
  fields: readonly CustomFieldMeta[];
  ui: FieldUi | undefined;
  onUi: (next: FieldUi | undefined) => void;
  /** The new column appears with the metadata; the list focuses its title. */
  onCreated: () => void;
  /** T16, AC6: the list drops a filter or sort on this field. */
  onArchived: (key: string) => void;
}) {
  const [toast, setToast] = useState<{ runId: string; text: string }>();
  const [problem, setProblem] = useState<string>();
  const attempt = useAttempt();
  const archiving = useRef<string>(undefined);
  useEffect(() => {
    if (ui?.step !== 'archive' || archiving.current === ui.fieldId) return;
    archiving.current = ui.fieldId;
    const { field, fieldId } = ui;
    const input = { fieldId };
    void runFieldCommand(
      workspaceId,
      'platform.archive_custom_field',
      input,
      attempt(input),
    ).then((outcome) => {
      archiving.current = undefined;
      onUi(undefined);
      if (outcome.status !== 'applied') {
        setProblem(
          outcome.status === 'session'
            ? vi['admin.session_error']
            : placeRejection(outcome.status === 'rejected' ? outcome.codes : [])
                .text,
        );
        return;
      }
      setProblem(undefined);
      setToast({
        runId: outcome.runId,
        text: fill(vi['admin.field_archived'], { name: field.label }),
      });
      onArchived(field.key);
      window.dispatchEvent(
        new CustomEvent('workspace-metadata-invalidated', {
          detail: { workspaceId },
        }),
      );
    });
  }, [ui]);
  const close = () => {
    onUi(undefined);
  };
  return (
    <>
      {ui?.step === 'kind' && (
        <KindList
          count={fields.length}
          onClose={close}
          onPick={(kind) => {
            onUi({ step: 'new', kind });
          }}
        />
      )}
      {ui?.step === 'new' && (
        <FieldForm
          workspaceId={workspaceId}
          entity={entity}
          schema={schema}
          kind={ui.kind}
          count={fields.length}
          onBack={() => {
            onUi({ step: 'kind' });
          }}
          onClose={close}
          onDone={(result) => {
            close();
            setToast(result);
            onCreated();
          }}
        />
      )}
      {ui?.step === 'edit' && (
        <FieldForm
          workspaceId={workspaceId}
          entity={entity}
          schema={schema}
          kind={ui.field.kind}
          field={ui.field}
          fieldId={ui.fieldId}
          count={fields.length}
          onClose={close}
          onDone={(result) => {
            close();
            setToast(result);
          }}
        />
      )}
      {ui?.step === 'menu' && (
        <Menu label={ui.field.label} onClose={close}>
          <Button
            role="menuitem"
            onClick={() => {
              onUi({
                step: 'edit',
                field: ui.field,
                fieldId: ui.fieldId,
              });
            }}
          >
            {vi['admin.field_edit']}
          </Button>
          <Button
            role="menuitem"
            onClick={() => {
              onUi({
                step: 'archive',
                field: ui.field,
                fieldId: ui.fieldId,
              });
            }}
          >
            {vi['admin.field_archive']}
          </Button>
        </Menu>
      )}
      {problem && (
        <p className="record-banner" role="alert">
          {problem}
        </p>
      )}
      {toast && (
        <SavedToast
          key={toast.runId}
          workspaceId={workspaceId}
          runId={toast.runId}
          schema={schema}
          text={toast.text}
          onUndone={() => {
            setProblem(undefined);
          }}
          onClose={() => {
            setToast(undefined);
          }}
        />
      )}
    </>
  );
}
