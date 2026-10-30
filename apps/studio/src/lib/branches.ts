/**
 * Validasi nama branch di sisi klien (pesan cepat). Sama dengan aturan API
 * (`apps/api/src/git/refs.ts`), yang tetap menjadi penentu.
 */
const BRANCH_NAME =
  /^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*@\{)(?!.*\.lock(?:\/|$))(?!\.)(?!.*\/\.)[A-Za-z0-9._/-]{1,100}(?<![./])$/;

export function isValidBranchName(name: string): boolean {
  return BRANCH_NAME.test(name) && name !== 'HEAD';
}

/** Ambil nama branch dari query URL; nilai tidak valid jatuh ke main. */
export function branchFromQuery(value: string | null): string {
  return value && isValidBranchName(value) ? value : 'main';
}
