import react from '@presetter/preset-react';
import { preset } from 'presetter';

import monorepo from '../presetter.config';

import { name } from './package.json' with { type: 'json' };

export default preset(name, {
  extends: [monorepo, react],
  assets: {
    '.gitignore': ['/lighthouserc.json', '/.lighthouseci'],
    'lighthouserc.json': {
      ci: {
        collect: {
          staticDistDir: './build',
          numberOfRuns: 1,
          url: [
            'http://localhost/',
            'http://localhost/docs/',
            'http://localhost/docs/quick-start/',
            'http://localhost/docs/guides/handlers-and-events/',
            'http://localhost/docs/reference/protocol-versions/',
          ],
        },
        assert: {
          assertions: {
            'categories:performance': ['warn', { minScore: 0.9 }],
            'categories:accessibility': ['error', { minScore: 0.9 }],
            'categories:best-practices': ['warn', { minScore: 0.9 }],
            'categories:seo': ['error', { minScore: 0.9 }],
          },
        },
      },
    },
  },
  override: {
    assets: {
      '.gitignore': ['/.docusaurus', '/build'],
      // the audit scripts are plain javascript, which the typed rules can't check
      'eslint.config.ts': {
        default: [
          { ignores: ['scripts/**'] },
          // sorts @site imports the same way when lint runs from the root
          { settings: { 'import-x/internal-regex': '^(#|@/|@site/)' } },
        ],
      },
      // docusaurus bundles the site, so nothing is emitted by typescript
      'tsconfig.build.json': null,
      'tsconfig.json': {
        compilerOptions: {
          noImplicitAny: true,
          noImplicitThis: true,
          strict: true,
          lib: ['DOM', 'DOM.Iterable'],
          paths: { '@site/*': ['./*'] },
        },
        exclude: ['.docusaurus', 'build'],
      },
    },
  },
});
