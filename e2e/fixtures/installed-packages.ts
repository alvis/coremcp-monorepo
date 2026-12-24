/**
 * installs the packages of this repository the way a user gets them
 *
 * the other tests run the sources, which resolve through other paths than the
 * published files do. here every package is built, packed and unpacked, and
 * reaches nothing but the dependencies its manifest declares.
 */

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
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
import { dirname, join, resolve } from 'node:path';

// CONSTANTS //

/** absolute path to the root of the repository */
const REPOSITORY_ROOT = resolve(import.meta.dirname, '../..');

/** absolute path to the folder that holds the packages */
const PACKAGES_ROOT = join(REPOSITORY_ROOT, 'packages');

/** absolute path to the program that uses the installed packages */
const CONSUMER_PATH = join(import.meta.dirname, 'installed-consumer.ts');

/** block comments, whose examples may import anything */
const COMMENT_PATTERN = /\/\*[\s\S]*?\*\//g;

/** imports of built files that lead out of their package */
const IMPORT_PATTERN = /(?:from |import |import\()['"]([^'"#.][^'"]*)['"]/g;

// TYPES //

/** fields read from the manifest of a package */
export interface Manifest {
  /** name the package is published under */
  name: string;
  /** paths the package can be imported by */
  exports: Record<string, unknown>;
  /** short paths used within the package */
  imports: Record<string, unknown>;
  /** packages installed along with it */
  dependencies?: Record<string, string>;
}

/** a package as it is in this repository and as users get it */
export interface InstalledPackage {
  /** name the package is published under */
  name: string;
  /** manifest used within this repository */
  source: Manifest;
  /** manifest users get */
  published: Manifest;
  /** names of the packages its published files import */
  importedPackages: string[];
}

/** project with all packages installed */
export interface InstalledProject {
  /** absolute path to the project */
  directory: string;
  /** every package of this repository, ready to be imported */
  packages: InstalledPackage[];
  /**
   * runs a program in the project with plain node
   * @param args arguments for node
   * @returns what the program wrote to standard output
   */
  node: (args: string[]) => Promise<string>;
  /** deletes the project */
  remove: () => Promise<void>;
}

// FUNCTIONS //

/**
 * builds, packs and installs all packages into a new project
 * @returns the project and what can be done with it
 */
export async function installPackages(): Promise<InstalledProject> {
  const root = await mkdtemp(join(tmpdir(), 'coremcp-installed-'));
  const remove = async (): Promise<void> =>
    rm(root, { recursive: true, force: true });

  try {
    // unpacked outside of the project, a package can't reach another one
    // through the project when it forgot to declare it
    const store = join(root, 'store');
    const directory = join(root, 'project');
    await run('pnpm', ['run', 'build'], REPOSITORY_ROOT);

    const folders = await readdir(PACKAGES_ROOT);
    const unpacking = folders
      .filter((folder) =>
        existsSync(join(PACKAGES_ROOT, folder, 'package.json')),
      )
      .map(async (folder) => unpackPackage(folder, store));
    // when one fails, the others must not write into a folder being deleted
    await Promise.allSettled(unpacking);
    const packages = await Promise.all(unpacking);

    for (const { name, published } of packages) {
      await link(join(store, name), join(directory, 'node_modules', name));
      await linkDependencies(published, store);
    }

    await writeFile(join(directory, 'package.json'), '{ "type": "module" }');
    await writeFile(
      join(directory, 'consumer.js'),
      stripTypeScriptTypes(await readFile(CONSUMER_PATH, 'utf8')),
    );

    return {
      directory,
      packages,
      node: async (args) => run(process.execPath, args, directory),
      remove,
    };
  } catch (error) {
    await remove();

    throw error;
  }
}

/**
 * packs one package and unpacks it into the store
 * @param folder name of the folder of the package in this repository
 * @param store folder that holds the unpacked packages by name
 * @returns the package before and after packing
 */
async function unpackPackage(
  folder: string,
  store: string,
): Promise<InstalledPackage> {
  const directory = join(PACKAGES_ROOT, folder);
  const source = await readManifest(directory);
  const target = join(store, source.name);
  const tarball = join(target, 'package.tgz');

  await mkdir(target, { recursive: true });
  await run(
    'pnpm',
    ['--config.ignore-scripts=true', 'pack', '--out', tarball],
    directory,
  );
  await run('tar', ['-xzf', tarball, '--strip-components=1'], target);

  return {
    name: source.name,
    source,
    published: await readManifest(target),
    importedPackages: await listImportedPackages(join(target, 'lib')),
  };
}

/**
 * gives an unpacked package access to the dependencies it declares
 * @param manifest manifest of the package as published
 * @param store folder that holds the unpacked packages by name
 */
async function linkDependencies(
  manifest: Manifest,
  store: string,
): Promise<void> {
  const folder = manifest.name.replace('@coremcp/', '');

  for (const dependency of Object.keys(manifest.dependencies ?? {})) {
    const target = dependency.startsWith('@coremcp/')
      ? join(store, dependency)
      : join(PACKAGES_ROOT, folder, 'node_modules', dependency);

    await link(target, join(store, manifest.name, 'node_modules', dependency));
  }
}

/**
 * links a folder, creating the folders above the link
 * @param target folder to link to
 * @param path where the link is created
 */
async function link(target: string, path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await symlink(target, path, 'junction');
}

/**
 * finds the packages that published files import, even those loaded on demand
 * @param directory folder with the published files
 * @returns sorted names without duplicates
 */
async function listImportedPackages(directory: string): Promise<string[]> {
  const files = await readdir(directory, { recursive: true });
  const contents = await Promise.all(
    files
      .filter((file) => /\.(?:js|d\.ts)$/.test(file))
      .map(async (file) => readFile(join(directory, file), 'utf8')),
  );
  const names = contents
    .flatMap((content) => [
      ...content.replace(COMMENT_PATTERN, '').matchAll(IMPORT_PATTERN),
    ])
    .map((match) => match[1]!)
    .filter((specifier) => !specifier.startsWith('node:'))
    .map((specifier) =>
      specifier
        .split('/')
        .slice(0, specifier.startsWith('@') ? 2 : 1)
        .join('/'),
    );

  return [...new Set(names)].sort();
}

/**
 * reads the manifest of a package
 * @param directory folder of the package
 * @returns parsed manifest
 */
async function readManifest(directory: string): Promise<Manifest> {
  return JSON.parse(
    await readFile(join(directory, 'package.json'), 'utf8'),
  ) as Manifest;
}

/**
 * runs a program to its end
 * @param command program to run
 * @param args arguments for the program
 * @param cwd folder to run the program in
 * @returns what the program wrote to standard output
 * @throws {Error} with everything the program wrote when it fails
 */
export async function run(
  command: string,
  args: string[],
  cwd: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`${error.message}\n${stdout}\n${stderr}`));
      } else {
        resolve(stdout);
      }
    });
  });
}
