/**
 * Feature: the code used by both the app and the server lives once, in the npm workspace
 * package @sailing-ai/shared (packages/shared): GRIB decoder and NOAA GRIB filter.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import * as shared from '@sailing-ai/shared';

const REPO = path.resolve(__dirname, '../../../..');
const read = (p: string) => fs.readFileSync(path.join(REPO, p), 'utf8');

describe('Feature: @sailing-ai/shared package', () => {
  it('AT-SHARED-01 the package exports the GRIB decoder and NOAA filter, and no NWS rules (removed in 3.1.2)', () => {
    expect(typeof shared.decodeGrib).toBe('function');
    expect(typeof shared.planNoaaGrib).toBe('function');
    expect((shared as Record<string, unknown>).stormAlertsFromResponses).toBeUndefined();
    expect(shared.NOAA_GRIBFILTER_PAGE).toContain('gribfilter.php');
  });

  it('AT-SHARED-02 there is one copy: no duplicates in the app or the backend', () => {
    expect(fs.existsSync(path.join(REPO, 'packages/shared/src/nwsAlerts.ts'))).toBe(false);
    for (const f of ['grib.ts', 'noaaGribFilter.ts']) {
      expect(fs.existsSync(path.join(REPO, 'packages/shared/src', f))).toBe(true);
      expect(fs.existsSync(path.join(REPO, 'src/utils', f))).toBe(false);
      expect(fs.existsSync(path.join(REPO, 'backend/src/shared', f))).toBe(false);
    }
  });

  it('AT-SHARED-03 app and backend both use the package by name', () => {
    expect(JSON.parse(read('package.json')).workspaces).toContain('packages/*');
    expect(JSON.parse(read('backend/package.json')).dependencies['@sailing-ai/shared']).toBe('file:../packages/shared');
    expect(read('metro.config.js')).toContain('@sailing-ai/shared');
    expect(read('jest.config.js')).toContain('@sailing-ai/shared');
    expect(JSON.parse(read('tsconfig.json')).compilerOptions.paths['@sailing-ai/shared']).toBeDefined();
    for (const f of ['src/routes/agent.ts', 'src/services/gfsGrib.ts', 'src/services/passageAgent.ts']) {
      expect(read(`backend/${f}`)).toContain("from '@sailing-ai/shared'");
    }
  });

  it('AT-SHARED-04 the shared package version matches the app', () => {
    expect(JSON.parse(read('packages/shared/package.json')).version).toBe(JSON.parse(read('app.json')).expo.version);
  });

  describe('deploying backend/ on its own (bundle-shared.js)', () => {
    let tmp: string;
    const make = () => {
      tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-shared-'));
      const sharedDir = path.join(tmp, 'packages/shared');
      fs.mkdirSync(path.join(sharedDir, 'dist'), { recursive: true });
      fs.writeFileSync(path.join(sharedDir, 'package.json'), JSON.stringify({ name: '@sailing-ai/shared', version: '1.0.0', main: 'dist/index.js' }));
      fs.writeFileSync(path.join(sharedDir, 'dist/index.js'), 'exports.ok = 42;\n');
      fs.mkdirSync(path.join(sharedDir, 'src'));
      fs.writeFileSync(path.join(sharedDir, 'src/index.ts'), 'export const ok = 42;\n');
      const backend = path.join(tmp, 'backend');
      fs.mkdirSync(path.join(backend, 'scripts'), { recursive: true });
      fs.mkdirSync(path.join(backend, 'node_modules/@sailing-ai'), { recursive: true });
      fs.copyFileSync(path.join(REPO, 'backend/scripts/bundle-shared.js'), path.join(backend, 'scripts/bundle-shared.js'));
      fs.writeFileSync(path.join(backend, 'package.json'), JSON.stringify({ name: 'b', dependencies: { '@sailing-ai/shared': 'file:../packages/shared' } }));
      fs.writeFileSync(
        path.join(backend, 'package-lock.json'),
        JSON.stringify({
          packages: {
            '': { dependencies: { '@sailing-ai/shared': 'file:../packages/shared' } },
            '../packages/shared': { name: '@sailing-ai/shared', version: '1.0.0' },
            'node_modules/@sailing-ai/shared': { resolved: '../packages/shared', link: true },
          },
        })
      );
      // what npm ci creates: a link (a junction on Windows)
      fs.symlinkSync(sharedDir, path.join(backend, 'node_modules/@sailing-ai/shared'), 'junction');
      return backend;
    };
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

    it('AT-SHARED-05 the link becomes a real copy, package.json points inside backend/, the source is untouched', () => {
      const backend = make();
      execFileSync(process.execPath, ['scripts/bundle-shared.js', '--deploy'], { cwd: backend, stdio: 'pipe' });
      const installed = path.join(backend, 'node_modules/@sailing-ai/shared');
      expect(fs.lstatSync(installed).isSymbolicLink()).toBe(false);
      expect(fs.readFileSync(path.join(installed, 'dist/index.js'), 'utf8')).toContain('42');
      expect(fs.existsSync(path.join(backend, 'vendor/shared/dist/index.js'))).toBe(true);
      expect(JSON.parse(fs.readFileSync(path.join(backend, 'package.json'), 'utf8')).dependencies['@sailing-ai/shared']).toBe('file:vendor/shared');
      const lock = JSON.parse(fs.readFileSync(path.join(backend, 'package-lock.json'), 'utf8'));
      expect(lock.packages['node_modules/@sailing-ai/shared']).toEqual({ resolved: 'vendor/shared', link: true });
      expect(lock.packages['vendor/shared']).toBeDefined();
      expect(lock.packages['../packages/shared']).toBeUndefined();
      // Removing the link must not delete what it pointed to
      expect(fs.existsSync(path.join(tmp, 'packages/shared/src/index.ts'))).toBe(true);
      expect(fs.existsSync(path.join(tmp, 'packages/shared/dist/index.js'))).toBe(true);
    });

    it('AT-SHARED-06 it refuses to run without --deploy (it rewrites package.json)', () => {
      const backend = make();
      expect(() => execFileSync(process.execPath, ['scripts/bundle-shared.js'], { cwd: backend, stdio: 'pipe' })).toThrow();
      expect(JSON.parse(fs.readFileSync(path.join(backend, 'package.json'), 'utf8')).dependencies['@sailing-ai/shared']).toBe('file:../packages/shared');
    });
  });
});
