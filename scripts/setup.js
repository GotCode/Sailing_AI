#!/usr/bin/env node
/**
 * Dependency setup for the app (repo root) and the backend (backend/), with an offline package
 * store in setup/.
 *
 *   node scripts/setup.js pack     Download every package in both lockfiles into setup/npm-cache
 *                                  (all platforms' optional native packages too, so a pack made on
 *                                  Linux also installs on Windows and macOS). Writes setup/manifest.json.
 *   node scripts/setup.js install  (npm run setup) Install both projects. Uses setup/ when its
 *                                  manifest matches the current lockfiles (offline, no registry
 *                                  access), otherwise installs from the npm registry.
 *   node scripts/setup.js check    (run before the app starts) Installs a project only when its
 *                                  node_modules is missing or does not match its lockfile.
 *
 * Options: --only root|backend, --online (ignore setup/), --offline (fail rather than download).
 * Installs use `npm ci`, so they match the lockfiles exactly.
 */
const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SETUP_DIR = path.join(ROOT, 'setup');
const CACHE_DIR = path.join(SETUP_DIR, 'npm-cache');
const MANIFEST = path.join(SETUP_DIR, 'manifest.json');
const STAMP = '.sailing-setup.json'; // written into each node_modules after a successful install

const PROJECTS = [
  { name: 'root', label: 'app', dir: ROOT, ciArgs: ['--legacy-peer-deps'] },
  {
    name: 'backend',
    label: 'backend',
    dir: path.join(ROOT, 'backend'),
    ciArgs: [],
  },
];

const args = process.argv.slice(2);
const command = args.find((a) => !a.startsWith('--') && !PROJECTS.some((p) => p.name === a)) || 'install';
const onlyIdx = args.indexOf('--only');
const only = onlyIdx >= 0 ? args[onlyIdx + 1] : null;
const forceOnline = args.includes('--online');
const forceOffline = args.includes('--offline');

const log = (msg) => console.log(`[setup] ${msg}`);
const quote = (s) => `"${s}"`;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function lockHash(project) {
  const lock = path.join(project.dir, 'package-lock.json');
  return crypto.createHash('sha256').update(fs.readFileSync(lock)).digest('hex');
}

/** Run npm with a fixed command string (a shell is needed for npm.cmd on Windows). */
function npm(argString, cwd) {
  const result = spawnSync(`npm ${argString}`, {
    cwd,
    stdio: 'inherit',
    shell: true,
  });
  return result.status === 0;
}

function selectedProjects() {
  if (!only) return PROJECTS;
  const p = PROJECTS.filter((x) => x.name === only);
  if (p.length === 0) {
    console.error(`[setup] --only must be one of: ${PROJECTS.map((x) => x.name).join(', ')}`);
    process.exit(2);
  }
  return p;
}

/** True when setup/ holds a pack made from this project's current lockfile. */
function packMatches(project, setupDir = SETUP_DIR) {
  const manifest = readJson(path.join(setupDir, 'manifest.json'));
  return Boolean(
    manifest &&
    manifest.projects &&
    manifest.projects[project.name] &&
    manifest.projects[project.name].lockHash === lockHash(project) &&
    fs.existsSync(path.join(setupDir, 'npm-cache')),
  );
}

/** Every package tarball the lockfile can install, on any platform (optional native builds too). */
function packageUrls(lock) {
  return [
    ...new Set(
      Object.entries(lock.packages || {})
        .filter(([key, pkg]) => key && pkg.resolved && !pkg.link)
        .map(([, pkg]) => pkg.resolved),
    ),
  ];
}

// ---------------------------------------------------------------------------------------------
// pack
// ---------------------------------------------------------------------------------------------

function pack() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const manifest = readJson(MANIFEST) || { projects: {} };
  manifest.projects = manifest.projects || {};

  for (const project of selectedProjects()) {
    const lock = readJson(path.join(project.dir, 'package-lock.json'));
    if (!lock || !lock.packages) {
      console.error(`[setup] ${project.label}: package-lock.json missing or unreadable`);
      process.exit(1);
    }
    const urls = packageUrls(lock);
    log(`${project.label}: adding ${urls.length} packages to setup/npm-cache ...`);
    // Batches keep each command under the Windows command-line limit (8191 characters)
    const BATCH = 40;
    for (let i = 0; i < urls.length; i += BATCH) {
      const batch = urls
        .slice(i, i + BATCH)
        .map(quote)
        .join(' ');
      if (!npm(`cache add ${batch} --cache ${quote(CACHE_DIR)} --loglevel=error`, project.dir)) {
        console.error(`[setup] ${project.label}: downloading packages failed (check the network and retry)`);
        process.exit(1);
      }
      process.stdout.write(`\r[setup] ${project.label}: ${Math.min(i + BATCH, urls.length)}/${urls.length}`);
    }
    process.stdout.write('\n');
    manifest.projects[project.name] = {
      lockHash: lockHash(project),
      packages: urls.length,
    };
  }

  manifest.createdAt = new Date().toISOString();
  manifest.node = process.version;
  manifest.npm = spawnSync('npm --version', {
    shell: true,
    encoding: 'utf8',
  }).stdout.trim();
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
  log(`Pack ready in ${path.relative(ROOT, SETUP_DIR)}${path.sep}. Install from it with: npm run setup`);
}

// ---------------------------------------------------------------------------------------------
// install / check
// ---------------------------------------------------------------------------------------------

/** Whether node_modules already matches the lockfile. */
function upToDate(project) {
  const nm = path.join(project.dir, 'node_modules');
  if (!fs.existsSync(nm)) return false;

  const stamp = readJson(path.join(nm, STAMP));
  if (stamp) return stamp.lockHash === lockHash(project);

  // Installed before this script existed: compare with npm's own record of what is installed
  // (node_modules/.package-lock.json). Every required package must be there at the locked version.
  const lock = readJson(path.join(project.dir, 'package-lock.json'));
  const installed = readJson(path.join(nm, '.package-lock.json'));
  if (!lock || !installed || !installed.packages) return false;
  for (const [key, pkg] of Object.entries(lock.packages)) {
    if (!key || pkg.optional || pkg.link) continue;
    const have = installed.packages[key];
    if (!have || have.version !== pkg.version) return false;
  }
  writeStamp(project, 'existing');
  return true;
}

function writeStamp(project, source) {
  const file = path.join(project.dir, 'node_modules', STAMP);
  fs.writeFileSync(
    file,
    JSON.stringify(
      {
        lockHash: lockHash(project),
        source,
        installedAt: new Date().toISOString(),
      },
      null,
      2,
    ) + '\n',
  );
}

function installProject(project) {
  const extra = project.ciArgs.join(' ');
  const useOffline = !forceOnline && packMatches(project);

  if (useOffline) {
    log(`${project.label}: installing from setup/ (offline) ...`);
    if (npm(`ci --offline --cache ${quote(CACHE_DIR)} --no-audit --no-fund ${extra}`, project.dir)) {
      writeStamp(project, 'setup-pack');
      return true;
    }
    if (forceOffline) return false;
    log(`${project.label}: the offline install failed; trying the npm registry instead.`);
  } else if (forceOffline) {
    console.error(
      `[setup] ${project.label}: setup/ has no pack for the current package-lock.json. ` +
        'Make one with "npm run setup:pack" (needs the internet once).',
    );
    return false;
  } else if (fs.existsSync(MANIFEST) && !forceOnline) {
    log(
      `${project.label}: setup/ was packed for a different package-lock.json; installing from the npm registry.`,
    );
    log('Refresh the pack afterwards with: npm run setup:pack');
  }

  log(`${project.label}: installing from the npm registry ...`);
  if (npm(`ci --no-audit --no-fund ${extra}`, project.dir)) {
    writeStamp(project, 'registry');
    return true;
  }
  return false;
}

function install() {
  for (const project of selectedProjects()) {
    if (!installProject(project)) {
      console.error(`[setup] ${project.label}: install failed.`);
      process.exit(1);
    }
  }
  log('Dependencies installed.');
}

function check() {
  for (const project of selectedProjects()) {
    if (upToDate(project)) continue;
    log(`${project.label}: dependencies missing or out of date; installing ...`);
    if (!installProject(project)) {
      console.error(
        `[setup] ${project.label}: could not install dependencies. Run "npm run setup" and check the messages.`,
      );
      process.exit(1);
    }
  }
}

module.exports = {
  PROJECTS,
  lockHash,
  packMatches,
  packageUrls,
  upToDate,
  writeStamp,
};

if (require.main === module) {
  switch (command) {
    case 'pack':
      pack();
      break;
    case 'install':
      install();
      break;
    case 'check':
      check();
      break;
    default:
      console.error(
        'Usage: node scripts/setup.js [pack|install|check] [--only root|backend] [--online|--offline]',
      );
      process.exit(2);
  }
}
