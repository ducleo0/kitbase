// Default deny: commands explicitly select necessary scalar history fields.
// Structured values are excluded so a nested credential can never bypass a key filter.
export function journalFields(
  value: unknown,
  fields: readonly string[] = [],
  piiFields: readonly 'email'[] = [],
): Record<string, string | number | boolean | null> {
  if (value === null || typeof value !== 'object') return {};
  const result: Record<string, string | number | boolean | null> = {};
  for (const field of fields) {
    // ADR-002 §7 / C01-S04: invitation history intentionally retains only the
    // explicitly approved, normalized email; tokens and other PII remain denied.
    if (
      field === 'email' &&
      piiFields.includes('email') &&
      Object.hasOwn(value, field)
    ) {
      const email = z.email().safeParse(Reflect.get(value, field));
      if (email.success && email.data === email.data.trim().toLowerCase())
        result.email = email.data;
      continue;
    }
    if (
      /(token|secret|password|credential|authorization|cookie|otp|email|phone|address|apikey|privatekey|accesskey|authkey|clientkey|signingkey|encryptionkey|sshkey)/.test(
        field.toLowerCase().replace(/[^a-z0-9]/g, ''),
      ) ||
      !Object.hasOwn(value, field)
    )
      continue;
    const item: unknown = Reflect.get(value, field);
    if (
      item === null ||
      typeof item === 'string' ||
      typeof item === 'number' ||
      typeof item === 'boolean'
    )
      result[field] = item;
  }
  return result;
}
import { z } from 'zod';
