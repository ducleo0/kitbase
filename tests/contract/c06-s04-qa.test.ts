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
    expect(omitted).toBe('name');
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

  it('marks reference titles as PII in published output JSON Schema', () => {
    const query = tasksManifest.queries.find(
      (q) => q.name === 'tasks.list_tasks',
    );
    if (!query) throw new Error('Missing tasks collection query');
    const schema = z.toJSONSchema(query.output) as {
      properties?: {
        items?: {
          items?: {
            properties?: Record<
              string,
              {
                pii?: boolean;
                properties?: Record<
                  string,
                  { properties?: Record<string, { pii?: boolean }> }
                >;
              }
            >;
          };
        };
      };
    };
    const properties = schema.properties?.items?.items?.properties;
    expect(properties?.title?.pii).toBe(true);
    expect(
      properties?.refs?.properties?.contact_id?.properties?.title?.pii,
    ).toBe(true);
  });

  it('rejects a cross-module ref whose target titleField is unknown', () => {
    expect(() =>
      createModuleRegistry([
        {
          ...contactsManifest,
          tables: {
            ...contactsManifest.tables,
            contact: {
              ...contactsManifest.tables.contact,
              titleField: 'missing',
            },
          },
        },
        tasksManifest,
      ]),
    ).toThrow(/titleField/);
  });
});
