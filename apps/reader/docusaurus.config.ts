import type * as Preset from '@docusaurus/preset-classic';
import type { Config } from '@docusaurus/types';
import { themes as prismThemes } from 'prism-react-renderer';
import { loadRootEnv, resolveWorkspace } from './workspace';

loadRootEnv();
const workspace = resolveWorkspace();

const config: Config = {
  title: 'knowledge-arch',
  tagline: 'Dokumentasi berbasis Git',
  url: process.env.READER_URL ?? 'http://localhost:3001',
  baseUrl: '/',
  favicon: 'img/favicon.svg',
  onBrokenLinks: 'throw',
  i18n: {
    defaultLocale: 'id',
    locales: ['id'],
  },
  presets: [
    [
      'classic',
      {
        docs: {
          // Konten dibaca dari workspace (bukan folder docs/ di dalam apps/reader).
          path: workspace.docs,
          routeBasePath: '/',
          sidebarPath: './sidebars.ts',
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
    navbar: {
      title: 'knowledge-arch',
    },
    footer: {
      style: 'light',
      copyright: `© ${new Date().getFullYear()} knowledge-arch`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
