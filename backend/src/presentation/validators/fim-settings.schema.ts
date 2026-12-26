import { z } from 'zod';
import { fimExtrasProblems, normalizeFimExtras } from '../../domain/policies/fim-paths.policy.ts';
import type { FimListKind } from '../../domain/types/fim-settings.types.ts';
import { FIM_EXTRAS_LIMIT, FIM_MESSAGES } from '../../domain/constants/fim.ts';

// Long enough for any path the policy accepts with spaces around it; the policy's own limit
// gives the clearer message.
const RAW_PATH_MAX = 1024;

const list = (kind: FimListKind) =>
  z
    .array(z.string().max(RAW_PATH_MAX, FIM_MESSAGES.TOO_LONG))
    .max(FIM_EXTRAS_LIMIT, FIM_MESSAGES.TOO_MANY(kind));

const lists = z.strictObject({ watch: list('watch'), ignore: list('ignore') });

// The whole set of an administrator's paths, with the version they read. Paths are normalized
// (trimmed, no trailing separator, \ on Windows), then checked with the domain's rules; each
// problem points at its entry, such as linux.ignore.2.
export const updateFimSettingsSchema = z
  .strictObject({
    expectedVersion: z.number().int().min(0),
    linux: lists,
    windows: lists,
  })
  .transform(({ expectedVersion, linux, windows }, ctx) => {
    const extras = normalizeFimExtras({ linux, windows });
    for (const problem of fimExtrasProblems(extras)) {
      ctx.addIssue({
        code: 'custom',
        message: problem.message,
        path: [problem.os, problem.kind, ...(problem.index === null ? [] : [problem.index])],
      });
    }
    return { expectedVersion, extras };
  });
