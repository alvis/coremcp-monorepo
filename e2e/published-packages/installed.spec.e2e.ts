/**
 * tests for the packages as users install them
 *
 * everything runs in plain node, as the loaders of vitest and tsx accept
 * imports that node refuses.
 */

import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { installPackages, run } from '../fixtures/installed-packages';

import type {
  InstalledProject,
  Manifest,
} from '../fixtures/installed-packages';

/** absolute path to the root of the repository */
const REPOSITORY_ROOT = resolve(import.meta.dirname, '../..');

/** time in milliseconds to build and pack all packages next to other tests */
const INSTALL_TIMEOUT = 300_000;

/** entry point behind a pattern, which the manifests don't spell out */
const MEMORY_STORE = '@coremcp/core/session/store/memory';

/**
 * lists every specifier the packages can be imported by
 * @param project project with the packages installed
 * @returns specifiers such as `@coremcp/client/connector`
 */
function listEntryPoints(project: InstalledProject): string[] {
  const named = project.packages.flatMap(({ name, published }) =>
    Object.keys(published.exports)
      .filter((path) => !path.includes('*'))
      .map((path) => `${name}${path.slice(1)}`),
  );

  return [...named, MEMORY_STORE];
}

/**
 * lists every path a manifest maps to a file
 * @param manifest manifest of a package
 * @returns sorted paths, each with the name of the package
 */
function listPaths(manifest: Manifest): string[] {
  const { name, exports, imports } = manifest;

  return [...Object.keys(exports), ...Object.keys(imports)]
    .map((path) => `${name} ${path}`)
    .sort();
}

describe('published-packages / installed', () => {
  let project: InstalledProject | undefined;

  beforeAll(async () => {
    project = await installPackages();
  }, INSTALL_TIMEOUT);

  afterAll(async () => {
    await project?.remove();
  });

  it('should publish every path the sources have', () => {
    const { packages } = project!;

    expect(packages.map(({ published }) => listPaths(published))).toEqual(
      packages.map(({ source }) => listPaths(source)),
    );
  });

  it('should declare every package that is imported', () => {
    const undeclared = project!.packages.flatMap(
      ({ name, published, importedPackages }) => {
        const declared = new Set(Object.keys(published.dependencies ?? {}));

        return importedPackages
          .filter((imported) => !declared.has(imported))
          .map((imported) => `${name} imports ${imported}`);
      },
    );

    expect(undeclared).toEqual([]);
  });

  it('should load every entry point', async () => {
    const entryPoints = listEntryPoints(project!);
    const program = `
      const failures = [];
      for (const entryPoint of ${JSON.stringify(entryPoints)}) {
        await import(entryPoint).catch((error) => failures.push(entryPoint + ': ' + error.message));
      }
      console.log(JSON.stringify(failures));
    `;

    const output = await project!.node([
      '--input-type=module',
      '--eval',
      program,
    ]);

    expect(entryPoints).toContain('@coremcp/server');
    expect(JSON.parse(output)).toEqual([]);
  });

  it.each([
    ['nodenext', 'nodenext'],
    ['esnext', 'bundler'],
  ])(
    'should come with types for module %s resolved by %s',
    async (module, moduleResolution) => {
      const require = createRequire(join(REPOSITORY_ROOT, 'package.json'));
      const file = `types-${moduleResolution}.ts`;
      await writeFile(
        join(project!.directory, file),
        listEntryPoints(project!)
          .map((path, index) => `export * as m${index} from '${path}';`)
          .join('\n'),
      );

      // fails with the errors of the compiler
      const output = await run(
        process.execPath,
        [
          join(require.resolve('typescript/package.json'), '../bin/tsc6'),
          '--noEmit',
          '--strict',
          '--target',
          'es2024',
          '--module',
          module,
          '--moduleResolution',
          moduleResolution,
          '--typeRoots',
          join(REPOSITORY_ROOT, 'node_modules/@types'),
          '--types',
          'node',
          file,
        ],
        project!.directory,
      );

      expect(output).toBe('');
    },
  );

  it.each([
    ['http', 'session', '2025-11-25'],
    ['http', 'stateless', '2026-07-28'],
    ['stdio', 'session', '2025-11-25'],
    ['stdio', 'stateless', '2026-07-28'],
  ])(
    'should call a tool over %s with protocol %s',
    async (transport, protocol, protocolVersion) => {
      const output = await project!.node(['consumer.js', transport, protocol]);

      expect(JSON.parse(output.trim().split('\n').at(-1)!)).toMatchObject({
        protocolVersion,
        result: { content: [{ type: 'text', text: '{"text":"hello"}' }] },
      });
    },
  );
});
