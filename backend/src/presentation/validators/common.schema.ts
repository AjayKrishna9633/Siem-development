import { z } from 'zod';
import {
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
} from '../../domain/policies/credentials.policy.ts';

export const LINK_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export const blankToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

// A query parameter that may be left out or sent empty.
export const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(blankToUndefined, schema.optional());

export const dateField = z.iso
  .datetime({ offset: true, error: 'Use an ISO 8601 date and time, e.g. 2026-12-08T10:00:00Z' })
  .transform((value) => new Date(value));

export const linkTokenField = z
  .string()
  .trim()
  .toLowerCase()
  .regex(LINK_TOKEN_PATTERN, 'This link is incomplete or invalid');

const byteLength = (s: string) => new TextEncoder().encode(s).length;

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address').max(255));

export const newPasswordField = (minLength = PASSWORD_MIN_LENGTH) =>
  z
    .string()
    .min(minLength, `Password must be at least ${minLength} characters`)
    .refine(
      (p) => byteLength(p) <= PASSWORD_MAX_BYTES,
      `Password too long (exceeds ${PASSWORD_MAX_BYTES} bytes)`,
    );

export const personNameField = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(100);

export const secretField = (label: string) => z.string().min(1, `${label} is required`).max(128);
