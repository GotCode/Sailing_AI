#!/usr/bin/env node
/**
 * Make backend/ deployable on its own, with the shared package inside it.
 *
 * In the repository the backend depends on "@sailing-ai/shared": "file:../packages/shared", a
 * link to a folder outside backend/. The Docker image and the Azure deployment ship backend/
 * only, where that link would point nowhere. Run after `npm run build` (which builds the
 * shared package) and `npm prune --omit=dev`:
 *
 *   node scripts/bundle-shared.js --deploy
 *
 * It:
 *  1. copies the built package (package.json + dist/) to backend/vendor/shared;
 *  2. replaces the link node_modules/@sailing-ai/shared with a real copy of it;
 *  3. points package.json and package-lock.json at "file:vendor/shared", so an `npm install`
 *     on the server (Azure's build during deployment, if switched on) finds it too.
 *
 * Step 3 changes package.json and package-lock.json, so this is for a deployment copy (the
 * Docker build, the CI checkout), not for a working copy: --deploy is required.
 */
const fs = require('fs');
const path = require('path');

const BACKEND = path.resolve(__dirname, '..');
const NAME = '@sailing-ai/shared';
const REPO_SPEC = 'file:../packages/shared';
const VENDOR_REL = 'vendor/shared';
const SOURCE = path.resolve(BACKEND, '..', 'packages', 'shared');
const VENDOR = path.join(BACKEND, 'vendor', 'shared');
const LINK = path.join(BACKEND, 'node_modules', '@sailing-ai', 'shared');

function fail(message) {
  console.error(`[bundle-shared] ${message}`);
  process.exit(1);
}

if (!process.argv.includes('--deploy')) {
  fail('This rewrites package.json and package-lock.json for a deployment copy. Run it with --deploy (Docker build, CI).');
}

const builtIndex = path.join(SOURCE, 'dist', 'index.js');
if (!fs.existsSync(builtIndex)) {
  fail(`${path.relative(BACKEND, builtIndex)} is missing: run "npm run build" (or "npm run build:shared") first.`);
}

/** Copy the parts of the package that run: package.json and dist/ */
function copyPackage(to) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  fs.copyFileSync(path.join(SOURCE, 'package.json'), path.join(to, 'package.json'));
  fs.cpSync(path.join(SOURCE, 'dist'), path.join(to, 'dist'), { recursive: true });
}

// 1. vendor/shared
copyPackage(VENDOR);

// 2. node_modules/@sailing-ai/shared: remove the link (not what it points to), then copy
let stat = null;
try {
  stat = fs.lstatSync(LINK);
} catch {
  // not installed: npm ci has not run, or the dependency was pruned
}
if (!stat) fail(`${path.relative(BACKEND, LINK)} is missing: run "npm ci" first.`);
if (stat.isSymbolicLink()) {
  fs.unlinkSync(LINK); // a symlink (or a Windows junction): only the link goes
}
copyPackage(LINK);

// 3. package.json and package-lock.json point at vendor/shared
const pkgFile = path.join(BACKEND, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
if (pkg.dependencies?.[NAME] !== REPO_SPEC && pkg.dependencies?.[NAME] !== `file:${VENDOR_REL}`) {
  fail(`package.json: expected "${NAME}": "${REPO_SPEC}", found ${JSON.stringify(pkg.dependencies?.[NAME])}`);
}
pkg.dependencies[NAME] = `file:${VENDOR_REL}`;
fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');

const lockFile = path.join(BACKEND, 'package-lock.json');
if (fs.existsSync(lockFile)) {
  const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
  const packages = lock.packages || {};
  if (packages['']?.dependencies?.[NAME]) packages[''].dependencies[NAME] = `file:${VENDOR_REL}`;
  if (packages['../packages/shared']) {
    packages[VENDOR_REL] = packages['../packages/shared'];
    delete packages['../packages/shared'];
  }
  if (packages[`node_modules/${NAME}`]) packages[`node_modules/${NAME}`] = { resolved: VENDOR_REL, link: true };
  fs.writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n');
}

console.log(`[bundle-shared] ${NAME} is now inside backend/ (vendor/shared and node_modules); package.json points at file:${VENDOR_REL}.`);
