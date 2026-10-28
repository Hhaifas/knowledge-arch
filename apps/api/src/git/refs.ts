import { StorageError } from './errors.ts';

export const ZERO_OID = '0000000000000000000000000000000000000000';

const COMMIT_SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
// Subset aman dari aturan `git check-ref-format --branch`: tanpa awalan '-', '..', '//',
// '@{', komponen berawalan '.', akhiran '.lock'/'.'/'/', dan hanya karakter ASCII aman.
const BRANCH_NAME =
  /^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*@\{)(?!.*\.lock(?:\/|$))(?!\.)(?!.*\/\.)[A-Za-z0-9._/-]{1,100}(?<![./])$/;

export function isBranchName(name: string): boolean {
  return BRANCH_NAME.test(name) && name !== 'HEAD';
}

export function isCommitSha(ref: string): boolean {
  return COMMIT_SHA.test(ref);
}

export function assertBranchName(name: string): string {
  if (!isBranchName(name))
    throw new StorageError('invalid_ref', `Nama branch tidak valid: ${name}`);
  return name;
}

/** Ref baca yang diterima API: nama branch atau SHA commit penuh. */
export function assertReadableRef(ref: string): string {
  if (isCommitSha(ref) || isBranchName(ref)) return ref;
  throw new StorageError('invalid_ref', `Ref tidak valid: ${ref}`);
}
