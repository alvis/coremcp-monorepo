import { preset } from 'presetter';
import react from 'presetter-preset-react';

import packageJson from './package.json';
import monorepo from '../presetter.config';

export default preset(packageJson.name, {
  extends: [monorepo, react],
  assets: {
    '.gitignore': ['/.docusaurus', '/build'],
    'tsconfig.build.json': null,
    'tsconfig.json': () => ({
      extends: '@docusaurus/tsconfig',
      compilerOptions: {
        baseUrl: '.',
        strict: true,
      },
      include: [
        'src/**/*.ts',
        'src/**/*.tsx',
        'spec/**/*.ts',
        'docs/**/*.md',
        'docs/**/*.mdx',
        'docusaurus.config.ts',
        'sidebars.ts',
      ],
    }),
  },
});
