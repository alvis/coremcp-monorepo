import react from '@presetter/preset-react';
import { preset } from 'presetter';

import monorepo from '../presetter.config';

import { name } from './package.json' with { type: 'json' };

export default preset(name, {
  extends: [monorepo, react],
  override: {
    assets: {
      '.gitignore': ['/.docusaurus', '/build'],
      // the audit scripts are plain javascript, which the typed rules can't check
      'eslint.config.ts': { default: [{ ignores: ['scripts/**'] }] },
      // docusaurus bundles the site, so nothing is emitted by typescript
      'tsconfig.build.json': null,
      'tsconfig.json': {
        compilerOptions: {
          strict: true,
          lib: ['DOM', 'DOM.Iterable'],
          paths: { '@site/*': ['./*'] },
        },
        exclude: ['.docusaurus', 'build'],
      },
    },
  },
});
