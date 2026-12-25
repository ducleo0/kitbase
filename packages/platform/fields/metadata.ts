// Pure projection of a custom field definition into the metadata admin and
// agent read (ADR-021 §5, ADR-025 §1, §7.1). No I/O.
import type { CustomFieldDefinition } from './commands.js';
import { isSortableCustomKind } from './query.js';

/**
 * One `customFields[]` item: `id` is the `fieldId` the management commands
 * take (ADR-021 "Làm rõ" 25/12/2026, #269). Never the revision.
 */
export function customFieldMetadataItem(field: CustomFieldDefinition) {
  return {
    id: field.id,
    key: field.key,
    kind: field.kind,
    label: field.label,
    pii: field.pii,
    position: field.position,
    sortable: isSortableCustomKind(field.kind),
    ...(field.enumValues
      ? {
          enumValues: field.enumValues.map(
            ({ value, label, archived, color }) => ({
              value,
              label,
              archived,
              color,
            }),
          ),
        }
      : {}),
    ...(field.scale === undefined ? {} : { scale: field.scale }),
    ...(field.target === undefined ? {} : { target: field.target }),
    ...(field.multiple === undefined ? {} : { multiple: field.multiple }),
  };
}
