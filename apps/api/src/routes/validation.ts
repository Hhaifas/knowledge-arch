import type { Hook } from '@hono/zod-openapi';
import type { AppEnv } from '../context.ts';

/** Format error validasi Zod yang seragam: 400 `{ error: 'validation_error', issues }`. */
export const validationHook: Hook<unknown, AppEnv, string, unknown> = (result, c) => {
  if (!result.success) {
    return c.json(
      {
        error: 'validation_error',
        issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
      400,
    );
  }
};
