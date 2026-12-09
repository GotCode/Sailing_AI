/**
 * Feature: offline package pack (setup/) and the dependency check before the app starts
 * (scripts/setup.js). These tests cover the decisions (which packages go in the pack, when the
 * pack may be used, when node_modules counts as up to date) on temporary folders, without running
 * npm. The full pack -> offline install round trip was checked by hand with the registry
 * unreachable (see docs/ACCEPTANCE_TESTS.md).
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const setup = require('../../scripts/setup.js');

const REPO = path.resolve(__dirname, '../..');

const tempDirs: string[] = [];
afterAll(() => tempDirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function tempProject(lock: object) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sailing-setup-'));
  tempDirs.push(dir);
  fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify(lock));
  return { name: 'root', label: 'app', dir, ciArgs: [] as string[] };
}

const lockfile = (extra: Record<string, object> = {}) => ({
  name: 'x',
  lockfileVersion: 3,
  packages: {
    '': { name: 'x', version: '1.0.0' },
    'node_modules/a': { version: '1.0.0', resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz' },
    'node_modules/b': { version: '2.0.0', resolved: 'https://registry.npmjs.org/b/-/b-2.0.0.tgz' },
    'node_modules/c/node_modules/a': { version: '1.0.0', resolved: 'https://registry.npmjs.org/a/-/a-1.0.0.tgz' },
    'node_modules/native-win32-x64': {
      version: '1.0.0',
      resolved: 'https://registry.npmjs.org/native-win32-x64/-/native-win32-x64-1.0.0.tgz',
      optional: true,
      os: ['win32'],
    },
    'node_modules/local': { resolved: 'packages/local', link: true },
    ...extra,
  },
});

function installedTree(project: { dir: string }, packages: Record<string, object>) {
  const nm = path.join(project.dir, 'node_modules');
  fs.mkdirSync(nm, { recursive: true });
  fs.writeFileSync(path.join(nm, '.package-lock.json'), JSON.stringify({ packages }));
}

describe('Feature: Offline package pack', () => {
  it('AT-SETUP-01 the pack takes every package once, including other platforms’ native builds', () => {
    const urls: string[] = setup.packageUrls(lockfile());
    expect(urls).toHaveLength(3); // a (deduplicated), b, native-win32-x64; no root, no workspace link
    expect(urls).toContain('https://registry.npmjs.org/native-win32-x64/-/native-win32-x64-1.0.0.tgz');
    expect(urls.some((u) => u.includes('packages/local'))).toBe(false);
  });

  it('AT-SETUP-02 the pack is used only when it was made from the current lockfile', () => {
    const project = tempProject(lockfile());
    const setupDir = path.join(project.dir, 'setup');
    fs.mkdirSync(path.join(setupDir, 'npm-cache'), { recursive: true });
    const writeManifest = (hash: string) =>
      fs.writeFileSync(
        path.join(setupDir, 'manifest.json'),
        JSON.stringify({ projects: { root: { lockHash: hash } } }),
      );

    writeManifest(setup.lockHash(project));
    expect(setup.packMatches(project, setupDir)).toBe(true);

    // Dependencies changed after packing
    fs.writeFileSync(
      path.join(project.dir, 'package-lock.json'),
      JSON.stringify(lockfile({ 'node_modules/d': { version: '1.0.0' } })),
    );
    expect(setup.packMatches(project, setupDir)).toBe(false);

    // Manifest without the package store
    writeManifest(setup.lockHash(project));
    fs.rmSync(path.join(setupDir, 'npm-cache'), { recursive: true });
    expect(setup.packMatches(project, setupDir)).toBe(false);
  });
});

describe('Feature: Dependency check before the app starts', () => {
  it('AT-SETUP-03 missing node_modules, or one installed for an older lockfile, triggers an install', () => {
    const project = tempProject(lockfile());
    expect(setup.upToDate(project)).toBe(false);

    fs.mkdirSync(path.join(project.dir, 'node_modules'));
    setup.writeStamp(project, 'setup-pack');
    expect(setup.upToDate(project)).toBe(true);

    fs.writeFileSync(
      path.join(project.dir, 'package-lock.json'),
      JSON.stringify(lockfile({ 'node_modules/d': { version: '1.0.0' } })),
    );
    expect(setup.upToDate(project)).toBe(false);
  });

  it('AT-SETUP-04 an install made before the check existed is accepted when it matches the lockfile', () => {
    const project = tempProject(lockfile());
    // npm's record of the installed tree; the Windows-only optional package is absent on this machine
    installedTree(project, {
      'node_modules/a': { version: '1.0.0' },
      'node_modules/b': { version: '2.0.0' },
      'node_modules/c/node_modules/a': { version: '1.0.0' },
    });
    expect(setup.upToDate(project)).toBe(true);
    // ...and it is stamped, so later checks are instant
    const stamp = JSON.parse(fs.readFileSync(path.join(project.dir, 'node_modules', '.sailing-setup.json'), 'utf8'));
    expect(stamp).toMatchObject({ lockHash: setup.lockHash(project), source: 'existing' });
  });

  it('AT-SETUP-05 an install with a package at the wrong version or missing is not accepted', () => {
    const wrong = tempProject(lockfile());
    installedTree(wrong, {
      'node_modules/a': { version: '1.0.0' },
      'node_modules/b': { version: '1.9.0' },
      'node_modules/c/node_modules/a': { version: '1.0.0' },
    });
    expect(setup.upToDate(wrong)).toBe(false);

    const missing = tempProject(lockfile());
    installedTree(missing, { 'node_modules/a': { version: '1.0.0' } });
    expect(setup.upToDate(missing)).toBe(false);
  });

  it('AT-SETUP-06 both real lockfiles can be packed: every package comes from the npm registry with an integrity hash', () => {
    for (const project of setup.PROJECTS) {
      const lock = JSON.parse(fs.readFileSync(path.join(project.dir, 'package-lock.json'), 'utf8'));
      const all = Object.entries(lock.packages as Record<string, any>).filter(([k, p]) => k && !p.link);
      // Installed packages; the others are this repository's own folders (the shared workspace
      // package packages/shared), which need no download
      const entries = all.filter(([k]) => k.startsWith('node_modules/'));
      expect(all.filter(([k]) => !k.startsWith('node_modules/')).map(([k]) => k)).toEqual(
        project.name === 'backend' ? ['../packages/shared'] : ['packages/shared']
      );
      expect(entries.length).toBeGreaterThan(100);
      for (const [key, pkg] of entries) {
        expect({ key, resolved: pkg.resolved?.startsWith('https://registry.npmjs.org/') }).toEqual({
          key,
          resolved: true,
        });
        expect({ key, integrity: Boolean(pkg.integrity) }).toEqual({ key, integrity: true });
      }
    }
    expect(setup.PROJECTS.map((p: { dir: string }) => path.relative(REPO, p.dir))).toEqual(['', 'backend']);
  });
});
