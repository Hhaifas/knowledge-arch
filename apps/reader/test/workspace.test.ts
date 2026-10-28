import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultWorkspacePath, resolveWorkspace } from '../workspace';

describe('resolveWorkspace', () => {
  it('memakai workspace contoh bila WORKSPACE_PATH kosong', () => {
    expect(resolveWorkspace({})).toEqual({
      root: defaultWorkspacePath,
      docs: path.join(defaultWorkspacePath, 'docs'),
    });
    expect(resolveWorkspace({ WORKSPACE_PATH: '   ' }).root).toBe(defaultWorkspacePath);
  });

  it('mengubah path relatif menjadi absolut', () => {
    const { root, docs } = resolveWorkspace({ WORKSPACE_PATH: 'data/workspaces/demo' });
    expect(path.isAbsolute(root)).toBe(true);
    expect(root).toBe(path.resolve('data/workspaces/demo'));
    expect(docs).toBe(path.join(root, 'docs'));
  });

  it('workspace contoh ada di repo', () => {
    expect(defaultWorkspacePath.endsWith(path.join('examples', 'sample-workspace'))).toBe(true);
  });
});
