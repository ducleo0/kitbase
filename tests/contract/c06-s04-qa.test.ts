import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { contactsManifest } from '../../packages/modules/contacts/src/manifest.js';
import { tasksManifest } from '../../packages/modules/tasks/src/manifest.js';
import { createModuleRegistry } from '../../packages/platform/registry/index.js';

describe('C06-S04 independent ADR checks', () => {
  it('marks returned contact names as PII in output JSON Schema (ADR-009 section 7)', () => {
    const query = contactsManifest.queries.find(
      (query) => query.name === 'contacts.list_contacts',
    );
    if (!query) throw new Error('Missing contacts collection query');
    const schema = z.toJSONSchema(query.output) as {
      properties?: {
        items?: { items?: { properties?: { name?: { pii?: boolean } } } };
      };
    };
    expect(schema.properties?.items?.items?.properties?.name?.pii).toBe(true);
  });

  it('rejects a cross-module ref whose target lacks titleField (ADR-018 section 1)', () => {
    const { titleField: omitted, ...contact } = contactsManifest.tables.contact;
    void omitted;
    expect(() =>
      createModuleRegistry([
        {
          ...contactsManifest,
          tables: { ...contactsManifest.tables, contact },
        },
        tasksManifest,
      ]),
    ).toThrow(/titleField/);
  });
});
