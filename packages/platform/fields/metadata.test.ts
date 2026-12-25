// C16-S05a: metadata of a custom field carries its `id`; the list query
// accepts only `custom` tables of active modules (ADR-021 "Làm rõ" 25/12/2026).
import { describe, expect, it } from 'vitest';
import {
  customFieldListOutput,
  customFieldMetadata,
} from '../../sdk/src/workspace-schema.js';
import type { CustomFieldDefinition } from './commands.js';
import { acceptsCustomFields } from './list.js';
import { customFieldMetadataItem } from './metadata.js';

const id = '0b5f3c1e-8d2a-4c47-9e61-3f2a7b9c4d10';
const select: CustomFieldDefinition = {
  id,
  key: 'hang',
  kind: 'enum',
  label: 'Hạng',
  pii: false,
  position: 2,
  enumValues: [
    { value: 'vip', label: 'VIP', archived: false, color: 1 },
    { value: 'cu', label: 'Cũ', archived: true, color: 0 },
  ],
};

describe('customFieldMetadataItem', () => {
  it('carries the field id with the published keys only', () => {
    const item = customFieldMetadataItem(select);
    expect(item).toEqual({
      id,
      key: 'hang',
      kind: 'enum',
      label: 'Hạng',
      pii: false,
      position: 2,
      sortable: true,
      enumValues: select.enumValues,
    });
    expect(customFieldMetadata.parse(item)).toEqual(item);
  });

  it('keeps optional keys absent and copies number, relation details', () => {
    expect(
      customFieldMetadataItem({
        id,
        key: 'can_nang',
        kind: 'number',
        label: 'Cân nặng',
        pii: false,
        position: 0,
        scale: 2,
      }),
    ).toEqual({
      id,
      key: 'can_nang',
      kind: 'number',
      label: 'Cân nặng',
      pii: false,
      position: 0,
      sortable: true,
      scale: 2,
    });
    const relation = customFieldMetadataItem({
      id,
      key: 'nguoi_gioi_thieu',
      kind: 'relation',
      label: 'Người giới thiệu',
      pii: false,
      position: 1,
      target: 'contacts.contact',
      multiple: false,
    });
    expect(relation).toMatchObject({
      sortable: false,
      target: 'contacts.contact',
      multiple: false,
    });
    expect(relation).not.toHaveProperty('enumValues');
    expect(relation).not.toHaveProperty('scale');
  });

  it('requires an id in metadata and a status in the list', () => {
    const item = customFieldMetadataItem(select);
    expect(
      customFieldMetadata.safeParse({ ...item, id: undefined }).success,
    ).toBe(false);
    expect(
      customFieldListOutput.safeParse({ fields: [{ ...item, status: 'gone' }] })
        .success,
    ).toBe(false);
    expect(
      customFieldListOutput.parse({
        fields: [{ ...item, status: 'archived' }],
      }).fields[0]?.status,
    ).toBe('archived');
  });
});

describe('acceptsCustomFields', () => {
  const modules = [
    {
      id: 'contacts',
      tables: {
        contact: { custom: true },
        contact_snapshot: {},
      },
    },
  ];
  const accepts = (entity: string) => acceptsCustomFields(modules, entity);

  it('accepts a table declaring custom of an active module', () => {
    expect(accepts('contacts.contact')).toBe(true);
  });

  it('refuses tables without custom, unknown tables and inactive modules', () => {
    for (const entity of [
      'contacts.contact_snapshot',
      'contacts.nothing',
      'contacts.constructor',
      'tasks.task',
      'contacts',
    ])
      expect(accepts(entity)).toBe(false);
  });
});
