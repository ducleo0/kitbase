// K01-P4: action forms, forms opened from a parent record and board edges
// that open a form, on a neutral fixture (ADR-026 §6.3, §6.6; ADR-019 §2, §6.1).
import { describe, expect, it } from 'vitest';
import {
  validateModuleManifest,
  type ModuleManifest,
} from '../../packages/sdk/src/module.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';
import { platformModules } from '../../packages/platform/registry/core.js';
import { workspaceSchema } from '../../packages/platform/registry/schema.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';
import { contractChange } from '../../packages/platform/registry/contract-check.js';
import { workspaceSchemaOutput } from '../../packages/sdk/src/workspace-schema.js';
import type { CommandActor } from '../../packages/sdk/src/command.js';
import type { StateMachineDef } from '../../packages/sdk/src/state-machine.js';
import {
  markModule,
  ticketFlow,
  ticketModule,
} from './fixtures/ticket-module.js';

type View = NonNullable<ModuleManifest['admin']>['views'][number];
type Form = NonNullable<View['form']>;
type Machine = StateMachineDef;
const SEND = 4;
const VOID = 5;
const PAY = 6;

function variant(
  edit: (views: View[], machine: Machine) => void,
  base: ModuleManifest = ticketModule,
): ModuleManifest {
  const views = structuredClone([...(base.admin?.views ?? [])]);
  const machine = structuredClone(ticketFlow);
  edit(views, machine);
  return {
    ...base,
    ...(base === ticketModule
      ? { stateMachines: { ticket_flow: machine } }
      : {}),
    admin: { ...base.admin, views },
  };
}
const formAt = (views: View[], index: number): Form => {
  const form = views[index]?.form;
  if (!form) throw new Error(`no form at ${String(index)}`);
  return form;
};
const validate = (manifest: ModuleManifest) => () =>
  validateModuleManifest(manifest);
const register =
  (...manifests: ModuleManifest[]) =>
  () =>
    createModuleRegistry([...platformModules, ...manifests]);

describe('action and parent forms validator (AC1, AC2, AC3)', () => {
  it('accepts the fixtures, a parent on a dependency entity included', () => {
    expect(validate(ticketModule)).not.toThrow();
    expect(register(ticketModule, markModule)).not.toThrow();
  });

  it.each([
    [
      'an action without idInput',
      (views: View[]) => {
        delete formAt(views, VOID).idInput;
      },
      /void\.idInput: action requires idInput/,
    ],
    [
      'an action whose idInput is a field',
      (views: View[]) => {
        const view = views[VOID];
        if (view) view.fields = ['reason', 'ticketId'];
        formAt(views, VOID).bindings = {
          reason: 'void_reason',
          ticketId: 'title',
        };
      },
      /void\.idInput: requires top-level uuid input/,
    ],
    [
      'an action with a required input left unbound',
      (views: View[]) => {
        const view = views[VOID];
        if (view) view.fields = [];
        formAt(views, VOID).bindings = {};
      },
      /void\.fields\.reason: required input not bound/,
    ],
    [
      'an action without key',
      (views: View[]) => {
        delete formAt(views, VOID).key;
      },
      /action\.key: action form requires key/,
    ],
    [
      'an action without labelKey',
      (views: View[]) => {
        delete formAt(views, VOID).labelKey;
      },
      /void\.labelKey: requires labelKey/,
    ],
    [
      'availableWhen on a create form',
      (views: View[]) => {
        formAt(views, PAY).availableWhen = { field: 'state', in: ['open'] };
      },
      /pay\.availableWhen: requires an action form/,
    ],
    [
      'availableWhen with an unknown state',
      (views: View[]) => {
        formAt(views, VOID).availableWhen = {
          field: 'state',
          in: ['open', 'lost'],
        };
      },
      /availableWhen\.in: unknown enum value lost/,
    ],
    [
      'availableWhen on a column the detail page does not read',
      (views: View[]) => {
        const detail = views[1];
        if (detail) detail.query = 'ticket_sample.payments';
        formAt(views, VOID).availableWhen = {
          field: 'void_reason',
          in: ['x'],
        };
      },
      /availableWhen\.field: requires a detail view reading the field/,
    ],
    [
      'parent on an action form',
      (views: View[]) => {
        formAt(views, VOID).parent = {
          input: 'ticketId',
          entity: 'ticket_sample.ticket',
        };
      },
      /void\.parent: parent requires a create form/,
    ],
    [
      'a parent input that is not a required uuid',
      (views: View[]) => {
        formAt(views, PAY).parent = {
          input: 'note',
          entity: 'ticket_sample.ticket',
        };
        const view = views[PAY];
        if (view) view.fields = ['amount'];
        formAt(views, PAY).bindings = { amount: 'amount' };
      },
      /pay\.parent\.input: requires top-level uuid input/,
    ],
  ])('rejects %s', (_name, edit, problem) => {
    expect(validate(variant(edit))).toThrow(problem);
  });

  it('rejects a parent entity of a module that is not a direct dependency', () => {
    const stray = variant((views) => {
      const form = views[0]?.form;
      if (form?.parent) form.parent.entity = 'ticket_other.ticket';
    }, markModule);
    expect(register(ticketModule, stray)).toThrow(
      /parent\.entity: requires this module or a direct dependency/,
    );
  });
});

describe('board edge with a form (AC4)', () => {
  it.each([
    [
      'an unknown form key',
      (_views: View[], machine: Machine) => {
        const edge = machine.transitions[0];
        if (edge) edge.form = 'ship';
      },
      /transitions\.0\.form: requires action form of the same entity, command and idInput/,
    ],
    [
      'a form of another command',
      (_views: View[], machine: Machine) => {
        const edge = machine.transitions[0];
        if (edge) edge.form = 'void';
      },
      /transitions\.0\.form: requires action form/,
    ],
    [
      'target or source shown as a form field',
      (views: View[]) => {
        const view = views[SEND];
        if (view) view.fields = ['carrier', 'tracking', 'to'];
        formAt(views, SEND).bindings = {
          carrier: 'carrier',
          tracking: 'tracking',
          to: 'state',
        };
      },
      /transitions\.0\.form: target and source are not form fields|read-only column state/,
    ],
    [
      'an action form needing target and source with no edge to fill them',
      (_views: View[], machine: Machine) => {
        const edge = machine.transitions[0];
        if (edge) delete edge.form;
      },
      /send\.fields\.to: required input not bound/,
    ],
  ])('rejects %s', (_name, edit, problem) => {
    expect(validate(variant(edit))).toThrow(problem);
  });
});

const actor = (permissions: string[]): CommandActor => ({
  kind: 'user',
  accountId: '00000000-0000-4000-8000-000000000001',
  role: 'staff',
  permissions: new Set(permissions),
});
const project = (permissions: string[]) => {
  const registry = createModuleRegistry([
    ...platformModules,
    ticketModule,
    markModule,
  ]);
  return workspaceSchemaOutput.parse(
    workspaceSchema(
      registry
        .list()
        .filter((module) =>
          ['ticket_sample', 'ticket_mark'].includes(module.id),
        ),
      actor(permissions),
    ),
  );
};
const views = (schema: ReturnType<typeof project>) =>
  schema.modules.flatMap((module) => module.views);
const owner = [
  'ticket_sample.view',
  'ticket_sample.edit',
  'ticket_sample.void',
  'ticket_mark.edit',
];

describe('action and parent form metadata (AC1–AC4, AC6)', () => {
  it('projects label, edges, availableWhen and parent for the admin', () => {
    const all = views(project(owner));
    const form = (key: string | undefined, entity = 'ticket_sample.ticket') =>
      all.find(
        (view) =>
          view.kind === 'form' &&
          view.entity === entity &&
          view.form?.key === key,
      );
    expect(form('send')).toMatchObject({
      formMode: 'action',
      form: {
        labelKey: 'orders.cmd.ship',
        idInput: 'ticketId',
        transitions: [
          {
            field: 'state',
            from: 'open',
            to: 'sent',
            toInput: 'to',
            expectedFromInput: 'from',
          },
        ],
      },
    });
    expect(form('send')?.form?.fields.map((field) => field.input)).toEqual([
      'carrier',
      'tracking',
    ]);
    expect(form('send')?.form?.fields[0]?.required).toBe(true);
    expect(form('void')?.form).toMatchObject({
      labelKey: 'orders.cmd.cancel',
      availableWhen: { field: 'state', in: ['open', 'sent'] },
    });
    expect(form('void')?.form).not.toHaveProperty('transitions');
    expect(form('pay', 'ticket_sample.payment')?.form).toMatchObject({
      labelKey: 'orders.cmd.collect',
      parent: { input: 'ticketId', entity: 'ticket_sample.ticket' },
    });
    // The parent input is filled by the admin, never a field.
    expect(
      form('pay', 'ticket_sample.payment')?.form?.fields.map((f) => f.input),
    ).toEqual(['amount', 'note']);
    expect(form(undefined, 'ticket_mark.mark')?.form?.parent).toEqual({
      input: 'ticketId',
      entity: 'ticket_sample.ticket',
    });
    const board = all.find((view) => view.kind === 'kanban')?.board;
    expect(board?.transitions.map((edge) => [edge.from, edge.form])).toEqual([
      ['open', 'send'],
      ['sent', undefined],
    ]);
  });

  it('gives a reader no action, parent form or move (AC6)', () => {
    const all = views(project(['ticket_sample.view']));
    expect(all.filter((view) => view.kind === 'form')).toEqual([]);
    expect(
      all.find((view) => view.kind === 'kanban')?.board?.transitions,
    ).toEqual([]);
  });

  it('hides an action whose command key the actor lacks (AC6)', () => {
    const all = views(project(['ticket_sample.view', 'ticket_sample.edit']));
    expect(
      all
        .filter((view) => view.formMode === 'action')
        .map((view) => view.form?.key),
    ).toEqual(['send']);
  });

  it('drops a board edge whose form the actor cannot open', () => {
    const hidden = variant((views) => {
      const view = views[SEND];
      if (view) view.permission = 'ticket_sample.void';
    });
    const registry = createModuleRegistry([...platformModules, hidden]);
    const schema = workspaceSchema(
      registry.list().filter((module) => module.id === 'ticket_sample'),
      actor(['ticket_sample.view', 'ticket_sample.edit']),
    );
    expect(
      views(schema)
        .find((view) => view.kind === 'kanban')
        ?.board?.transitions.map((edge) => edge.from),
    ).toEqual(['sent']);
  });
});

describe('contract-check for action and parent forms (AC7, ADR-026 §6.6)', () => {
  const change = (
    edit: (views: View[], machine: Machine) => void,
    from: ModuleManifest = ticketModule,
  ) => contractChange(snapshotModule(from), snapshotModule(variant(edit)));

  it.each([
    [
      'a new action form with a new key',
      (views: View[]) => {
        const view = views[VOID];
        if (!view?.form) throw new Error('no view');
        views.push({ ...view, form: { ...view.form, key: 'void_again' } });
      },
    ],
    [
      'a new edge with a form',
      (_views: View[], machine: Machine) => {
        machine.transitions.push({
          from: 'void',
          to: 'sent',
          command: 'ticket_sample.send_ticket',
          idInput: 'ticketId',
          toInput: 'to',
          expectedFromInput: 'from',
          form: 'send',
        });
      },
    ],
    [
      'a label change',
      (views: View[]) => {
        formAt(views, VOID).labelKey = 'orders.cmd.refund';
      },
    ],
  ])('%s is minor', (_name, edit) => {
    expect(change(edit)).toBe('minor');
  });

  it('adding availableWhen is minor; changing or removing it is major', () => {
    const without = variant((views) => {
      delete formAt(views, VOID).availableWhen;
    });
    expect(
      contractChange(snapshotModule(without), snapshotModule(ticketModule)),
    ).toBe('minor');
    expect(
      contractChange(snapshotModule(ticketModule), snapshotModule(without)),
    ).toBe('major');
    expect(
      change((views) => {
        formAt(views, VOID).availableWhen = { field: 'state', in: ['open'] };
      }),
    ).toBe('major');
  });

  it.each([
    [
      'removing an action form',
      (views: View[]) => {
        views.splice(VOID, 1);
      },
    ],
    [
      'adding a form to an existing edge',
      (_views: View[], machine: Machine) => {
        const edge = machine.transitions[1];
        if (edge) edge.form = 'void';
      },
    ],
    [
      'removing the form of an edge',
      (_views: View[], machine: Machine) => {
        const edge = machine.transitions[0];
        if (edge) delete edge.form;
      },
    ],
    [
      'changing an existing parent',
      (views: View[]) => {
        formAt(views, PAY).parent = {
          input: 'ticketId',
          entity: 'ticket_sample.payment',
        };
      },
    ],
    [
      'removing an existing parent',
      (views: View[]) => {
        delete formAt(views, PAY).parent;
      },
    ],
  ])('%s is major', (_name, edit) => {
    expect(change(edit)).toBe('major');
  });
});
