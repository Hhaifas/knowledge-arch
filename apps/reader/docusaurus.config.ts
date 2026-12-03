import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type * as Preset from '@docusaurus/preset-classic';
import type { Config, Plugin } from '@docusaurus/types';
import { createExcerpt } from '@docusaurus/utils';
import {
  rehypePlugins,
  remarkImportAllowlist,
  remarkPlugins,
} from '@knowledge-arch/mdx-kit/plugins';
import { toDocusaurusOverrides } from '@knowledge-arch/mdx-kit/site-config';
import { stripMdxComments } from '@knowledge-arch/mdx-kit/text';
import { themes as prismThemes } from 'prism-react-renderer';
import { resolveAnalytics } from './analytics';
import { portalNavItem } from './portal-link';
import { loadRootEnv, loadSiteConfig, resolveBaseUrl, resolveWorkspace } from './workspace';

loadRootEnv();
const workspace = resolveWorkspace();
// Konfigurasi situs per workspace (Settings studio); hanya data, tidak pernah dieksekusi.
const site = toDocusaurusOverrides(loadSiteConfig(workspace.root));
const workspaceStatic = path.join(workspace.root, 'static');
// Pelacak kunjungan (D-057): aktif bila ID workspace dan URL penerima diketahui.
const analytics = resolveAnalytics({
  siteDir: path.dirname(fileURLToPath(import.meta.url)),
  workspaceRoot: workspace.root,
  docsDir: workspace.docs,
});
// Tautan navbar ke portal publik (opsional, D-063).
const portal = portalNavItem();
// Docusaurus Faster (rspack + swc) aktif kecuali DOCUSAURUS_FASTER=false (D-025).
// Cache persisten rspack (eksperimental) dimatikan: cache yang basi membuat build gagal
// dengan "require.resolveWeak is not a function" (D-038). Docusaurus 3.10 tetap memasang
// `experiments.cache` persisten untuk rspack walau `rspackPersistentCache: false`; hanya env
// ini yang benar-benar mematikannya (D-067). Dibaca saat bundling, setelah config dimuat.
process.env.DOCUSAURUS_NO_PERSISTENT_CACHE ??= '1';
const faster =
  process.env.DOCUSAURUS_FASTER === 'false'
    ? false
    : {
        swcJsLoader: true,
        swcJsMinimizer: true,
        swcHtmlMinimizer: true,
        lightningCssMinimizer: true,
        mdxCrossCompilerCache: true,
        rspackBundler: true,
        rspackPersistentCache: false,
        ssgWorkerThreads: true,
        gitEagerVcs: true,
      };

// Dicocokkan pada path dengan pemisah '/' (lihat isHeavyLib), aman untuk Windows.
const HEAVY_LIBS =
  /\/node_modules\/(?:mermaid|@mermaid-js|langium|chevrotain|@chevrotain|cytoscape[^/]*|d3[^/]*|dagre-d3-es|khroma|katex|vscode-[^/]+)\//;
const isHeavyLib = (resource = '') => HEAVY_LIBS.test(resource.replaceAll('\\', '/'));

const splitHeavyLibs = (): Plugin => ({
  name: 'ka-split-heavy-libs',
  configureWebpack: () => ({
    optimization: {
      splitChunks: {
        cacheGroups: {
          common: {
            // nameForCondition() = path resource modul (yang juga dipakai webpack untuk `test`).
            test: (module: { nameForCondition(): string | null }) =>
              !isHeavyLib(module.nameForCondition() ?? ''),
          },
        },
      },
    },
  }),
});

const config: Config = {
  title: site.title ?? 'knowledge-arch',
  tagline: site.tagline ?? 'Dokumentasi berbasis Git',
  url: site.url ?? process.env.READER_URL ?? 'http://localhost:3001',
  baseUrl: resolveBaseUrl(),
  favicon: 'img/favicon.svg',
  customFields: { ...analytics },
  // Konten berasal dari pengguna: tautan rusak dilaporkan, tidak menggagalkan build.
  // Pemeriksaan tautan menyeluruh ada di panel Problems studio (Fase 5).
  onBrokenLinks: 'warn',
  onBrokenAnchors: 'warn',
  staticDirectories: ['static', ...(existsSync(workspaceStatic) ? [workspaceStatic] : [])],
  i18n: {
    defaultLocale: 'id',
    locales: ['id'],
  },
  future: {
    v4: { removeLegacyPostBuildHeadAttribute: true },
    faster,
  },
  markdown: {
    mermaid: true,
    // .md = Markdown biasa (komentar HTML, `{` aman); .mdx = MDX (JSX, import/export).
    format: 'detect',
    hooks: {
      onBrokenMarkdownLinks: 'warn',
      onBrokenMarkdownImages: 'warn',
    },
    // Deskripsi otomatis Docusaurus ikut memuat komentar MDX `{/* */}`; buat sendiri
    // dari teks yang sudah dibersihkan bila frontmatter tidak menyediakan description.
    parseFrontMatter: async (params) => {
      const result = await params.defaultParseFrontMatter(params);
      // Partial (`_nama.mdx`) bukan halaman dan tidak boleh punya frontmatter.
      const isPartial = path.basename(params.filePath).startsWith('_');
      if (!isPartial && result.frontMatter.description === undefined) {
        const body = result.content.replace(/^\s*#\s.*$/m, '');
        const excerpt = createExcerpt(stripMdxComments(body));
        if (excerpt) result.frontMatter.description = excerpt;
      }
      return result;
    },
  },
  plugins: [
    // Lighthouse (Fase 6, D-049): parser Mermaid (langium/chevrotain, d3, cytoscape) dipakai
    // banyak chunk diagram async sehingga ikut chunk "common" yang dimuat setiap halaman.
    // Keluarkan dari "common" agar hanya dimuat di halaman yang benar-benar punya diagram.
    splitHeavyLibs,
  ],
  themes: [
    '@docusaurus/theme-mermaid',
    [
      '@easyops-cn/docusaurus-search-local',
      {
        hashed: true,
        docsDir: workspace.docs,
        indexBlog: false,
        indexPages: false,
        docsRouteBasePath: '/',
        highlightSearchTermsOnTargetPage: true,
        explicitSearchResultPath: true,
        searchBarShortcutHint: true,
      },
    ],
  ],
  presets: [
    [
      'classic',
      {
        docs: {
          // Konten dibaca dari workspace (bukan folder docs/ di dalam apps/reader).
          path: workspace.docs,
          routeBasePath: '/',
          sidebarPath: './sidebars.ts',
          onInlineTags: 'ignore',
          showLastUpdateTime: false,
          remarkPlugins: [...remarkPlugins, [remarkImportAllowlist, { rootDir: workspace.root }]],
          rehypePlugins,
        },
        blog: false,
        pages: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      } satisfies Preset.Options,
    ],
  ],
  themeConfig: {
    colorMode: {
      respectPrefersColorScheme: true,
    },
    docs: {
      sidebar: { hideable: true, autoCollapseCategories: false, ...site.sidebar },
    },
    tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 4 },
    navbar: {
      title: site.navbar?.title ?? site.title ?? 'knowledge-arch',
      logo: { alt: '', src: 'img/favicon.svg', width: 24, height: 24 },
      hideOnScroll: false,
      items: [...(site.navbar?.items ?? []), ...(portal ? [portal] : [])],
    },
    footer: {
      style: site.footer?.style ?? 'light',
      copyright:
        site.footer?.copyright ?? `© ${new Date().getFullYear()} ${site.title ?? 'knowledge-arch'}`,
      links: site.footer?.links ?? [],
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.oneDark,
      additionalLanguages: ['bash', 'powershell', 'json', 'yaml'],
    },
    mermaid: {
      theme: { light: 'neutral', dark: 'dark' },
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
