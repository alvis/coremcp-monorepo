import { codeTheme } from './src/codeTheme';

import type * as Preset from '@docusaurus/preset-classic';
import type { Config } from '@docusaurus/types';

// the deployment passes the address github pages serves the site from
const { SITE_ORIGIN = 'https://coremcp.dev', SITE_BASE_PATH = '' } =
  process.env;

const config: Config = {
  title: 'Core MCP',
  tagline: 'Fluent in every MCP',
  favicon: 'img/coremcp-logo.svg',
  url: SITE_ORIGIN,
  baseUrl: `${SITE_BASE_PATH}/`,
  organizationName: 'alvis',
  projectName: 'coremcp-monorepo',
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  // opts in to the defaults of the next major release, including the faster build
  future: { v4: true },
  markdown: { hooks: { onBrokenMarkdownLinks: 'throw' } },
  themes: [
    [
      require.resolve('@easyops-cn/docusaurus-search-local'),
      {
        docsRouteBasePath: '/docs',
        hashed: true,
        indexBlog: false,
        highlightSearchTermsOnTargetPage: true,
        explicitSearchResultPath: true,
        searchBarPosition: 'left',
        searchBarShortcutHint: false,
        // one letter of tolerance finds "register" for "redis"
        fuzzyMatchingDistance: 0,
      },
    ],
  ],
  presets: [
    [
      'classic',
      {
        docs: { routeBasePath: '/docs', sidebarPath: './sidebars.ts' },
        blog: false,
        theme: { customCss: './src/css/custom.css' },
      } satisfies Preset.Options,
    ],
  ],
  themeConfig: {
    image: 'img/social-card.jpg',
    colorMode: { defaultMode: 'light', disableSwitch: true },
    // the list of headings measures a fixed bar otherwise, which this site draws itself
    navbar: { hideOnScroll: true },
    prism: { theme: codeTheme, additionalLanguages: ['bash'] },
  } satisfies Preset.ThemeConfig,
};

export default config;
