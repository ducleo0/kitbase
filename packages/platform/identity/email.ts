import { z } from 'zod';
// Shared pure normalization: safe for command handlers and browser forms.
export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase();
export const emailSchema = z.string().transform(normalizeEmail).pipe(z.email());
