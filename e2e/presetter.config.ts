import { asset, mergeIfExists, preset } from 'presetter';

import monorepo from '../presetter.config';

import { name } from './package.json' with { type: 'json' };

import type { ViteUserConfig } from 'vitest/config';

export default preset(name, {
  extends: [monorepo],
  override: {
    assets: {
      'vitest.config.ts': asset<{ default: ViteUserConfig }>({
        default: {
          test: {
            projects: mergeIfExists('test.name', [
              {
                test: {
                  name: 'E2E',
                  globalSetup: './global-setup.ts',
                  // spec files share the two servers started by the global setup
                  fileParallelism: true,
                  testTimeout: 60_000,
                  hookTimeout: 60_000,
                },
              },
            ]),
          },
        },
      }),
    },
  },
});
