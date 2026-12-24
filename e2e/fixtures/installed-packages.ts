/**
 * installs the packages of this repository the way a user gets them
 *
 * the other tests run the sources, which resolve through other paths than the
 * published files do. here every package is built, packed and unpacked into an
 * empty folder, next to nothing but the dependencies its manifest declares.
 */

import { execFile } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

// CONSTANTS //

/** absolute path to the root of the repository */
const REPOSITORY_ROOT = resolve(import.meta.dirname, '../..');

/** absolute path to the folder that holds the packages */
const PACKAGES_ROOT = join(REPOSITORY_ROOT, 'packages');

/** absolute path to the program that uses the installed packages */
const CONSUMER_PATH = join(import.meta.dirname, 'installed-consumer.ts');

// TYPES //

/** fields read from the manifest of a packed package */
interface PackedManifest {
  /** name the package is published under */
  name: string;
  /** paths the package can be imported by */
  exports: Record<string, unknown>;
  /** packages installed along with it */
  dependencies?: Record<string, string>;
}

/** folder with all packages installed */
export interface InstalledPackages {
  /**
   * runs a program in the folder with plain node
   * @param args arguments for node
   * @returns what the program wrote to standard output
   */
  node: (args: string[]) => Promise<string>;
  /** absolute path to the folder */
  directory: string;
  /** every specifier the packages can be imported by, patterns left out */
  entryPoints: string[];
  /** deletes the folder */
  remove: () => Promise<void>;
}

// FUNCTIONS //

/**
 * builds, packs and installs all packages into a new folder
 * @returns the folder and what can be done with it
 */
export async function installPackages(): Promise<InstalledPackages> {
  const directory = await mkdtemp(join(tmpdir(), 'coremcp-installed-'));

  await run('pnpm', ['run', 'build'], { cwd: REPOSITORY_ROOT });
  await writeFile(
    join(directory, 'consumer.js'),
    stripTypeScriptTypes(await readFile(CONSUMER_PATH, 'utf8')),
  );
  await writeFile(join(directory, 'package.json'), '{ "type": "module" }');

  const folders = await readdir(PACKAGES_ROOT);
  const manifests = await Promise.all(
    folders.map(async (folder) =>
      installPackage(join(PACKAGES_ROOT, folder), directory),
    ),
  );

  return {
    directory,
    entryPoints: manifests.flatMap(listEntryPoints),
    node: async (args) => {
      const { stdout } = await run(process.execPath, args, { cwd: directory });

      return stdout;
    },
    remove: async () => rm(directory, { recursive: true, force: true }),
  };
}

/**
 * packs one package and unpacks it as an installed dependency
 * @param source folder of the package in this repository
 * @param directory folder to install the package into
 * @returns manifest of the package as published
 */
async function installPackage(
  source: string,
  directory: string,
): Promise<PackedManifest> {
  const tarball = join(directory, `${basename(source)}.tgz`);
  await run(
    'pnpm',
    ['--config.ignore-scripts=true', 'pack', '--out', tarball],
    {
      cwd: source,
    },
  );

  const { name } = await readManifest(source);
  const target = join(directory, 'node_modules', name);
  await mkdir(target, { recursive: true });
  await run('tar', ['-xzf', tarball, '-C', target, '--strip-components=1']);

  // packages of this repository find each other in the shared folder, while
  // the others are only reachable for those that declare them
  const manifest = await readManifest(target);
  const external = Object.keys(manifest.dependencies ?? {}).filter(
    (dependency) => !dependency.startsWith('@coremcp/'),
  );
  await Promise.all(
    external.map(async (dependency) => {
      const link = join(target, 'node_modules', dependency);
      await mkdir(dirname(link), { recursive: true });
      await symlink(join(source, 'node_modules', dependency), link, 'junction');
    }),
  );

  return manifest;
}

/**
 * reads the manifest of a package
 * @param folder folder of the package
 * @returns parsed manifest
 */
async function readManifest(folder: string): Promise<PackedManifest> {
  return JSON.parse(
    await readFile(join(folder, 'package.json'), 'utf8'),
  ) as PackedManifest;
}

/**
 * lists the specifiers a package can be imported by
 * @param manifest manifest of the package as published
 * @returns specifiers such as `@coremcp/client/connector`
 */
function listEntryPoints(manifest: PackedManifest): string[] {
  const { name, exports } = manifest;

  return Object.keys(exports)
    .filter((path) => !path.includes('*'))
    .map((path) => `${name}${path.slice(1)}`);
}
