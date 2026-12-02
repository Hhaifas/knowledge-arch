import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ConflictError, FilesExistError, MergeConflictError, StorageError } from '../git/errors.ts';
import { UnsafePathError } from '../lib/path-safety.ts';

const storageStatus: Record<StorageError['code'], ContentfulStatusCode> = {
  ref_not_found: 404,
  file_not_found: 404,
  workspace_not_found: 404,
  not_a_file: 422,
  invalid_ref: 400,
  path_conflict: 409,
  workspace_exists: 409,
  branch_exists: 409,
  protected_branch: 400,
  nothing_to_publish: 409,
  remote_failed: 502,
  push_rejected: 409,
  unsafe_remote: 422,
};

/** Error HTTP dengan body JSON `{ error, ... }` yang konsisten. */
export function httpError(
  status: ContentfulStatusCode,
  error: string,
  extra: Record<string, unknown> = {},
): HTTPException {
  return new HTTPException(status, {
    res: Response.json({ error, ...extra }, { status }),
  });
}

/** Petakan error domain ke respons JSON; error tak dikenal → 500 tanpa detail internal. */
export function handleError(err: Error, c: Context): Response {
  if (err instanceof HTTPException) return err.getResponse();
  if (err instanceof UnsafePathError) {
    return c.json({ error: 'unsafe_path', reason: err.code }, 400);
  }
  if (err instanceof ConflictError) {
    return c.json(
      {
        error: 'conflict',
        path: err.path,
        expectedSha: err.expectedSha,
        currentSha: err.currentSha,
      },
      409,
    );
  }
  if (err instanceof MergeConflictError) {
    return c.json({ error: 'merge_conflict', paths: err.paths }, 409);
  }
  if (err instanceof FilesExistError) {
    return c.json({ error: 'files_exist', paths: err.paths }, 409);
  }
  if (err instanceof StorageError) {
    return c.json({ error: err.code, message: err.message }, storageStatus[err.code]);
  }
  console.error(err);
  return c.json({ error: 'internal_error' }, 500);
}
