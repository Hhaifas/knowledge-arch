import { formatOf } from '@knowledge-arch/mdx-kit/format';
import { lintDocument } from '@knowledge-arch/mdx-kit/lint';
import { readerPathFor } from '@knowledge-arch/mdx-kit/reader-path';
import { SITE_CONFIG_FILE, parseSiteConfig } from '@knowledge-arch/mdx-kit/site-config';
import { create, insertMultiple, search, type Orama } from '@orama/orama';
import type { WorkspaceStorage } from '../git/storage.ts';
import { extractDocument, snippetFor, type ExtractedDoc, type Snippet } from './extract.ts';
import { categoryProblems, frontmatterProblems, linkProblems, type Problem } from './problems.ts';

const schema = {
  path: 'string',
  title: 'string',
  headings: 'string',
  body: 'string',
  tags: 'enum[]',
  folders: 'enum[]',
  authors: 'enum[]',
} as const;

type Db = Orama<typeof schema>;

interface Parsed extends ExtractedDoc {
  sha: string;
  content: string;
}

interface Index {
  commit: string;
  db: Db;
  docs: Map<string, Parsed & { authors: string[]; lastAuthor: string | null }>;
  /** Per SHA blob, dipakai ulang saat indeks dibangun lagi setelah commit. */
  parsed: Map<string, Parsed>;
  files: Set<string>;
  /** Isi `_category_.json` per path. */
  categories: Map<string, string>;
  problems?: Promise<Problem[]>;
}

export interface SearchQuery {
  q: string;
  folder?: string | undefined;
  tag?: string | undefined;
  author?: string | undefined;
  limit: number;
}

export interface SearchHit {
  path: string;
  title: string;
  tags: string[];
  lastAuthor: string | null;
  score: number;
  snippet: Snippet | null;
}

/** Dokumen untuk portal publik: tanpa penulis, tag, atau isi. */
export interface PublicDocument {
  path: string;
  title: string;
  /** Path halaman di situs reader (relatif terhadap baseUrl); null untuk partial. */
  readerPath: string | null;
}

export interface PublicSearchHit extends PublicDocument {
  snippet: string | null;
  score: number;
}

export interface SearchResult {
  commit: string;
  hits: SearchHit[];
  /** Semua nilai filter yang tersedia di branch ini. */
  facets: { tags: string[]; authors: string[]; folders: string[] };
}

const DOCUMENT = /\.mdx?$/i;
const CATEGORY = /(^|\/)_category_\.json$/;
const isConfigFile = (p: string) => CATEGORY.test(p) || p === SITE_CONFIG_FILE;
const MAX_LINT_CACHE = 5000;
const MAX_DOC_BYTES = 2 * 1024 * 1024;
const MAX_INDEXES = 20;
const utf8 = new TextDecoder('utf-8', { fatal: true });

function foldersOf(path: string): string[] {
  const parts = path.split('/').slice(0, -1);
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
}

const sorted = (values: Iterable<string>) =>
  [...new Set(values)].sort((a, b) => a.localeCompare(b));

/**
 * Pencarian full-text per workspace + branch (SPEC 5.4 no. 11) dengan Orama di memori API.
 * Indeks dibangun saat pertama dicari dan dibangun ulang bila head branch berubah; dokumen yang
 * blobnya tidak berubah tidak diurai ulang. Hanya file `.md`/`.mdx`.
 */
export class SearchService {
  readonly #indexes = new Map<string, Index>();
  readonly #building = new Map<string, Promise<Index>>();
  /** Hasil lint MDX per SHA blob (kompilasi mahal; isi blob tidak pernah berubah). */
  readonly #lint = new Map<string, Problem[]>();

  constructor(private readonly storage: WorkspaceStorage) {}

  async search(workspaceId: string, branch: string, query: SearchQuery): Promise<SearchResult> {
    const index = await this.#index(workspaceId, branch);
    const terms = query.q.trim().split(/\s+/).filter(Boolean);
    const where: Record<string, unknown> = {};
    if (query.folder) where.folders = { containsAll: [query.folder] };
    if (query.tag) where.tags = { containsAll: [query.tag] };
    if (query.author) where.authors = { containsAll: [query.author] };
    const result = await search(index.db, {
      term: query.q.trim(),
      properties: ['title', 'headings', 'body', 'path'],
      boost: { title: 3, headings: 2 },
      tolerance: query.q.trim().length >= 5 ? 1 : 0,
      limit: query.limit,
      ...(Object.keys(where).length > 0 && { where: where as never }),
    });
    const hits = result.hits.flatMap((hit): SearchHit[] => {
      const path = hit.document.path;
      const doc = index.docs.get(path);
      if (!doc) return [];
      return [
        {
          path,
          title: doc.title,
          tags: doc.tags,
          lastAuthor: doc.lastAuthor,
          score: hit.score,
          snippet: snippetFor(doc.content, terms, doc.bodyLine),
        },
      ];
    });
    const all = [...index.docs.values()];
    return {
      commit: index.commit,
      hits,
      facets: {
        tags: sorted(all.flatMap((d) => d.tags)),
        authors: sorted(all.flatMap((d) => d.authors)),
        folders: sorted([...index.docs.keys()].flatMap(foldersOf)),
      },
    };
  }

  /**
   * Semua dokumen branch untuk portal publik (D-061): judul dan URL halaman reader (dengan
   * `slug` frontmatter). Tanpa data penulis.
   */
  async documents(
    workspaceId: string,
    branch: string,
  ): Promise<{ commit: string; documents: PublicDocument[] }> {
    const index = await this.#index(workspaceId, branch);
    const documents = [...index.docs.entries()]
      .map(([path, doc]) => ({
        path,
        title: doc.title,
        readerPath: readerPathFor(path, doc.content),
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
    return { commit: index.commit, documents };
  }

  /** Pencarian untuk portal publik: judul, path, URL reader, cuplikan, skor. Tanpa penulis. */
  async publicSearch(
    workspaceId: string,
    branch: string,
    q: string,
    limit: number,
  ): Promise<PublicSearchHit[]> {
    const { hits } = await this.search(workspaceId, branch, { q, limit });
    const index = await this.#index(workspaceId, branch);
    return hits.map((hit) => ({
      path: hit.path,
      title: hit.title,
      readerPath: readerPathFor(hit.path, index.docs.get(hit.path)?.content ?? ''),
      snippet: hit.snippet?.text ?? null,
      score: hit.score,
    }));
  }

  /**
   * Masalah di seluruh branch (SPEC 5.4 no. 12): sintaks MDX, frontmatter, tautan dokumen,
   * anchor, gambar, dan `_category_.json`. Dihitung dari versi tersimpan (commit head).
   */
  async problems(
    workspaceId: string,
    branch: string,
  ): Promise<{ commit: string; problems: Problem[] }> {
    const index = await this.#index(workspaceId, branch);
    index.problems ??= this.#check(index);
    return { commit: index.commit, problems: await index.problems };
  }

  async #check(index: Index): Promise<Problem[]> {
    const docs = new Map([...index.docs].map(([path, d]) => [path, d.content]));
    const input = { docs, files: index.files, categories: index.categories };
    const problems: Problem[] = [];
    for (const [path, doc] of index.docs) {
      let syntax = this.#lint.get(doc.sha);
      if (!syntax) {
        // Berurutan, bukan paralel: kompilasi MDX berat untuk mesin bermemori terbatas.
        const found = await lintDocument(doc.content, formatOf(path));
        syntax = found.map((d) => ({
          path,
          line: d.line,
          severity: 'error' as const,
          code: 'mdx_syntax' as const,
          message: d.message,
        }));
        if (this.#lint.size >= MAX_LINT_CACHE) this.#lint.clear();
        this.#lint.set(doc.sha, syntax);
      }
      problems.push(
        ...syntax.map((p) => ({ ...p, path })),
        ...frontmatterProblems(path, doc.content),
        ...linkProblems(path, doc.content, input),
      );
    }
    for (const [path, content] of index.categories) {
      if (path !== SITE_CONFIG_FILE) {
        problems.push(...categoryProblems(path, content));
        continue;
      }
      const parsed = parseSiteConfig(content);
      if (!parsed.ok) {
        problems.push({
          path,
          line: 1,
          severity: 'error',
          code: 'invalid_site_config',
          message: parsed.error.split(/\r?\n/).slice(0, 3).join(' '),
        });
      }
    }
    return problems.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  }

  async #index(workspaceId: string, branch: string): Promise<Index> {
    const key = `${workspaceId}\u0000${branch}`;
    const head = await this.storage.headCommit(workspaceId, branch);
    const current = this.#indexes.get(key);
    if (current?.commit === head) return current;
    let pending = this.#building.get(key);
    if (!pending) {
      pending = this.#build(workspaceId, head, current).finally(() => this.#building.delete(key));
      this.#building.set(key, pending);
    }
    const index = await pending;
    this.#indexes.delete(key);
    this.#indexes.set(key, index); // urutan Map = LRU
    while (this.#indexes.size > MAX_INDEXES) {
      const oldest = this.#indexes.keys().next().value;
      if (oldest === undefined) break;
      this.#indexes.delete(oldest);
    }
    return index;
  }

  async #build(workspaceId: string, commit: string, previous?: Index): Promise<Index> {
    const { entries } = await this.storage.tree(workspaceId, commit);
    const files = entries.filter(
      (e) => e.type === 'file' && DOCUMENT.test(e.path) && (e.size ?? 0) <= MAX_DOC_BYTES,
    );
    const categoryFiles = entries.filter((e) => e.type === 'file' && isConfigFile(e.path));
    const reuse = previous?.parsed ?? new Map<string, Parsed>();
    const missing = [
      ...files.filter((f) => !reuse.has(f.sha)).map((f) => f.sha),
      ...categoryFiles.map((f) => f.sha),
    ];
    const [blobs, authors] = await Promise.all([
      this.storage.readBlobs(workspaceId, missing),
      this.storage.fileAuthors(workspaceId, commit),
    ]);
    const parsed = new Map<string, Parsed>();
    const docs: Index['docs'] = new Map();
    for (const file of files) {
      let doc = reuse.get(file.sha);
      if (!doc) {
        const blob = blobs.get(file.sha);
        if (!blob) continue;
        let content: string;
        try {
          content = utf8.decode(blob);
        } catch {
          continue;
        }
        doc = { ...extractDocument(file.path, content), sha: file.sha, content };
      }
      parsed.set(file.sha, doc);
      const who = authors.get(file.path);
      docs.set(file.path, { ...doc, authors: who?.authors ?? [], lastAuthor: who?.last ?? null });
    }
    const db = create({ schema });
    await insertMultiple(
      db,
      [...docs].map(([path, d]) => ({
        path,
        title: d.title,
        headings: d.headings.join('\n'),
        body: `${d.description}\n${d.body}`,
        tags: d.tags,
        folders: foldersOf(path),
        authors: d.authors,
      })),
    );
    const categories = new Map<string, string>();
    for (const file of categoryFiles) {
      const blob = blobs.get(file.sha);
      if (blob) categories.set(file.path, blob.toString('utf8'));
    }
    const allFiles = new Set(entries.filter((e) => e.type === 'file').map((e) => e.path));
    return { commit, db, docs, parsed, files: allFiles, categories };
  }
}
