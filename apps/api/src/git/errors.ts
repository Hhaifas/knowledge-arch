/** Error domain storage Git; dipetakan ke status HTTP oleh lapisan route. */
export class StorageError extends Error {
  constructor(
    readonly code:
      | 'ref_not_found'
      | 'file_not_found'
      | 'not_a_file'
      | 'invalid_ref'
      | 'path_conflict'
      | 'workspace_not_found'
      | 'workspace_exists'
      | 'branch_exists'
      | 'protected_branch'
      | 'nothing_to_publish'
      | 'remote_failed'
      | 'push_rejected'
      | 'unsafe_remote',
    message: string,
  ) {
    super(message);
    this.name = 'StorageError';
  }
}

/** Isi berubah sejak dibaca klien (baseSha tidak cocok) atau head branch bergeser. */
export class ConflictError extends Error {
  constructor(
    readonly path: string | null,
    readonly expectedSha: string | null,
    readonly currentSha: string | null,
  ) {
    super(
      path
        ? `Konflik pada ${path}: diharapkan ${expectedSha ?? '(belum ada)'}, saat ini ${currentSha ?? '(tidak ada)'}`
        : 'Konflik: head branch berubah selama operasi',
    );
    this.name = 'ConflictError';
  }
}

/** Unggahan ditolak seluruhnya: path tujuan ini sudah ada (tidak pernah ditimpa). */
export class FilesExistError extends Error {
  constructor(readonly paths: string[]) {
    super(`File sudah ada: ${paths.join(', ')}`);
    this.name = 'FilesExistError';
  }
}

/** Publish gagal: branch dan main mengubah bagian yang sama dari file-file ini. */
export class MergeConflictError extends Error {
  constructor(readonly paths: string[]) {
    super(`Konflik merge pada: ${paths.join(', ')}`);
    this.name = 'MergeConflictError';
  }
}
