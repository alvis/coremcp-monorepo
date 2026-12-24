/**
 * tests for the packages as users install them
 *
 * everything runs in plain node, as the loaders of vitest and tsx accept
 * imports that node refuses.
 */

import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { installPackages } from '../fixtures/installed-packages';

import type { InstalledPackages } from '../fixtures/installed-packages';

/** time in milliseconds to build and pack all packages next to other tests */
const INSTALL_TIMEOUT = 300_000;

/** entry point behind a pattern, which the manifests don't spell out */
const MEMORY_STORE = '@coremcp/core/session/store/memory';

describe('published-packages / installed', () => {
  let installed: InstalledPackages;

  beforeAll(async () => {
    installed = await installPackages();
  }, INSTALL_TIMEOUT);

  afterAll(async () => {
    await installed.remove();
  });

  it('should load every entry point', async () => {
    const specifiers = [...installed.entryPoints, MEMORY_STORE];
    const program = `
      const failures = [];
      for (const specifier of ${JSON.stringify(specifiers)}) {
        await import(specifier).catch((error) => failures.push(specifier + ': ' + error.message));
      }
      console.log(JSON.stringify(failures));
    `;

    const output = await installed.node([
      '--input-type=module',
      '--eval',
      program,
    ]);

    expect(specifiers).toContain('@coremcp/server');
    expect(JSON.parse(output)).toEqual([]);
  });

  it('should come with types that resolve', async () => {
    const { directory, entryPoints } = installed;
    const root = resolve(import.meta.dirname, '../..');
    const typescript = createRequire(join(root, 'package.json')).resolve(
      'typescript/package.json',
    );
    await writeFile(
      join(directory, 'types.ts'),
      [...entryPoints, MEMORY_STORE]
        .map((specifier, index) => `export * as m${index} from '${specifier}';`)
        .join('\n'),
    );

    const check = promisify(execFile)(
      process.execPath,
      [
        join(dirname(typescript), 'bin/tsc6'),
        '--noEmit',
        '--strict',
        '--target',
        'es2024',
        '--module',
        'nodenext',
        '--types',
        'node',
        '--typeRoots',
        join(root, 'node_modules/@types'),
        'types.ts',
      ],
      { cwd: directory },
    ).catch((error: { stdout: string }) => error);

    expect((await check).stdout).toBe('');
  });

  it.each([
    ['http', 'session', '2025-11-25'],
    ['http', 'stateless', '2026-07-28'],
    ['stdio', 'session', '2025-11-25'],
    ['stdio', 'stateless', '2026-07-28'],
  ])(
    'should call a tool over %s with protocol %s',
    async (transport, protocol, protocolVersion) => {
      const output = await installed.node(['consumer.js', transport, protocol]);

      expect(JSON.parse(output.trim().split('\n').at(-1)!)).toMatchObject({
        protocolVersion,
        result: { content: [{ type: 'text', text: '{"text":"hello"}' }] },
      });
    },
  );
});
