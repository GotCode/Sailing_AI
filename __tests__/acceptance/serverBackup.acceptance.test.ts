/**
 * Feature: database backup and restore for the Docker server (deploy/server.sh, deploy/server.ps1;
 * FEATURE_GAP_REVIEW.md C-10).
 *
 * The real deploy/server.sh runs against a stand-in `docker` (and `curl`) on PATH that records
 * every call and plays MongoDB's part, so these tests check what the script does (what it dumps,
 * when it writes a file, what it deletes, the order of a restore) without Docker. Like the real
 * `docker compose exec`, the stand-in reads its stdin, so a prompt answer swallowed by an earlier
 * command fails the restore tests. The full round trip against a real MongoDB 7 container was
 * checked by hand (see docs/ACCEPTANCE_TESTS.md). server.ps1 can't run here, so its safety rules
 * are checked in the script text.
 */
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const REPO = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(REPO, rel), 'utf8');
const BACKUP_NAME = /^sailing-ai-\d{8}-\d{6}\.archive\.gz$/;

const FAKE_DOCKER = `#!/usr/bin/env bash
# Stand-in for docker: logs each call, plays the mongo container.
echo "$*" >> "$FAKE_LOG"
[[ "$1" == "info" ]] && exit 0
[[ "$1" == "compose" && "$2" == "version" ]] && exit 0
shift # compose
while [[ "$1" == "--env-file" || "$1" == "-f" ]]; do shift 2; done
case "$1" in
  ps) [[ -n "$FAKE_MONGO_DOWN" ]] || echo mongo; exit 0 ;;
  cp)
    # Like docker compose cp: relative paths are relative to its working folder; fails if a path is wrong
    if [[ "$2" == mongo:* ]]; then printf 'ARCHIVE' > "$3" || exit 1; else cat "$2" > "$FAKE_STATE/uploaded" || exit 1; fi
    exit 0 ;;
  exec)
    cat > /dev/null   # like docker compose exec: consumes stdin
    args="$*"
    if [[ "$args" == *mongodump* ]]; then exit "\${FAKE_DUMP_EXIT:-0}"; fi
    if [[ "$args" == *--dryRun* ]]; then
      [[ -f "$FAKE_STATE/uploaded" && "$(cat "$FAKE_STATE/uploaded")" == "garbage" ]] && exit 1
      exit "\${FAKE_VERIFY_EXIT:-0}"
    fi
    exit 0 ;;
  stop|start) exit 0 ;;
esac
exit 0
`;
const FAKE_CURL = `#!/usr/bin/env bash
echo '{"status":"healthy"}'
`;

interface Run {
  status: number | null;
  out: string;
  calls: string[];
  backups: string[];
  dir: string;
}

const canRunBash = process.platform !== 'win32' && spawnSync('bash', ['--version']).status === 0;
const describeBash = canRunBash ? describe : describe.skip;

const tempDirs: string[] = [];
afterAll(() => tempDirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sailing-backup-'));
  tempDirs.push(root);
  const deploy = path.join(root, 'deploy');
  const bin = path.join(root, 'bin');
  const state = path.join(root, 'state');
  [deploy, bin, state].forEach((d) => fs.mkdirSync(d));
  fs.copyFileSync(path.join(REPO, 'deploy/server.sh'), path.join(deploy, 'server.sh'));
  fs.writeFileSync(path.join(deploy, '.env'), 'JWT_SECRET=x\nWEB_PORT=18080\n');
  fs.writeFileSync(path.join(bin, 'docker'), FAKE_DOCKER, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'curl'), FAKE_CURL, { mode: 0o755 });
  return { root, deploy, bin, state, log: path.join(root, 'calls.log') };
}

function run(env: ReturnType<typeof setup>, args: string[], opts: { input?: string; extraEnv?: object } = {}): Run {
  const res = spawnSync('bash', [path.join(env.deploy, 'server.sh'), ...args], {
    cwd: env.root,
    input: opts.input ?? '',
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${env.bin}:${process.env.PATH}`,
      FAKE_LOG: env.log,
      FAKE_STATE: env.state,
      ...opts.extraEnv,
    },
  });
  const backupDir = path.join(env.deploy, 'backups');
  return {
    status: res.status,
    out: `${res.stdout}${res.stderr}`,
    calls: fs.existsSync(env.log) ? fs.readFileSync(env.log, 'utf8').trim().split('\n') : [],
    backups: fs.existsSync(backupDir) ? fs.readdirSync(backupDir).sort() : [],
    dir: backupDir,
  };
}

const indexOfCall = (calls: string[], part: string) => calls.findIndex((c) => c.includes(part));

describeBash('AT-BACKUP: server.sh backup and restore', () => {
  test('AT-BACKUP-01 backup dumps the database to a checked, owner-only archive', () => {
    const env = setup();
    const r = run(env, ['backup']);
    expect(r.status).toBe(0);
    expect(r.backups).toHaveLength(1);
    expect(r.backups[0]).toMatch(BACKUP_NAME);
    expect(fs.readFileSync(path.join(r.dir, r.backups[0]), 'utf8')).toBe('ARCHIVE');
    expect(fs.statSync(path.join(r.dir, r.backups[0])).mode & 0o777).toBe(0o600);
    expect(fs.statSync(r.dir).mode & 0o777).toBe(0o700);

    const dump = r.calls.find((c) => c.includes('mongodump'))!;
    expect(dump).toMatch(/exec -T mongo mongodump .*--db=lagoon440 .*--archive=\S+ --gzip/);
    // Read back (dry-run restore) before it is copied out and named
    const verify = indexOfCall(r.calls, '--dryRun');
    expect(verify).toBeGreaterThan(indexOfCall(r.calls, 'mongodump'));
    expect(verify).toBeLessThan(indexOfCall(r.calls, 'cp mongo:'));
    // Temporary archive removed from the container afterwards
    expect(r.calls[r.calls.length - 1]).toMatch(/exec -T mongo rm -f \/tmp\/sailing-ai-backup\.archive\.gz/);
  });

  test.each([
    ['mongodump fails', { FAKE_DUMP_EXIT: '1' }, /mongodump failed/],
    ['the archive cannot be read back', { FAKE_VERIFY_EXIT: '1' }, /could not be read back/],
    ['the database container is not running', { FAKE_MONGO_DOWN: '1' }, /not running/],
  ])('AT-BACKUP-02 no backup file is left when %s', (_name, extraEnv, message) => {
    const env = setup();
    const r = run(env, ['backup'], { extraEnv });
    expect(r.status).not.toBe(0);
    expect(r.out).toMatch(message);
    expect(r.backups).toEqual([]); // no archive, no .partial
  });

  test('AT-BACKUP-03 old backups are deleted only with --keep, newest kept, other files untouched', () => {
    const env = setup();
    const dir = path.join(env.deploy, 'backups');
    fs.mkdirSync(dir);
    const old = ['sailing-ai-20250101-000000.archive.gz', 'sailing-ai-20250102-000000.archive.gz', 'sailing-ai-20250103-000000.archive.gz'];
    [...old, 'my-notes.txt', 'sailing-ai-manual-copy.archive.gz'].forEach((f) => fs.writeFileSync(path.join(dir, f), 'x'));

    const noKeep = run(env, ['backup']);
    expect(noKeep.backups).toEqual(expect.arrayContaining(old)); // nothing deleted by default
    expect(noKeep.backups).toHaveLength(6);

    const kept = run(env, ['backup', '--keep', '2']);
    expect(kept.status).toBe(0);
    const remaining = kept.backups.filter((f) => BACKUP_NAME.test(f));
    expect(remaining).toHaveLength(2);
    expect(remaining.some((f) => old.includes(f))).toBe(false); // the two newest are today's
    expect(kept.backups).toEqual(expect.arrayContaining(['my-notes.txt', 'sailing-ai-manual-copy.archive.gz']));

    for (const bad of ['0', '-1', 'all']) {
      const r = run(env, ['backup', '--keep', bad]);
      expect(r.status).not.toBe(0);
      expect(r.out).toMatch(/--keep must be a whole number/);
    }
  });

  test('AT-BACKUP-04 restore changes nothing unless "restore" is typed', () => {
    const env = setup();
    fs.writeFileSync(path.join(env.root, 'good.archive.gz'), 'ARCHIVE');
    for (const input of ['no\n', '\n', 'yes\n', '']) {
      fs.rmSync(env.log, { force: true });
      const r = run(env, ['restore', path.join(env.root, 'good.archive.gz')], { input });
      expect(r.status).not.toBe(0);
      expect(r.out).toMatch(/Restore cancelled; nothing was changed/);
      expect(r.calls.some((c) => c.includes('--drop'))).toBe(false);
      expect(r.calls.some((c) => / stop api$/.test(c))).toBe(false);
      expect(r.calls.some((c) => c.includes('mongodump'))).toBe(false);
    }
  });

  test.each([
    ['typed confirmation', [] as string[], 'restore\n'],
    ['--yes', ['--yes'], ''],
  ])('AT-BACKUP-05 restore (%s): safety backup, API stopped, database replaced, API started', (_n, flags, input) => {
    const env = setup();
    fs.writeFileSync(path.join(env.root, 'good.archive.gz'), 'ARCHIVE');
    const r = run(env, ['restore', path.join(env.root, 'good.archive.gz'), ...flags], { input });
    expect(r.out).toMatch(/Restored from/);
    expect(r.status).toBe(0);

    const order = ['--dryRun', 'mongodump', ' stop api', '--drop', ' start api'].map((p) => indexOfCall(r.calls, p));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(r.calls.find((c) => c.includes('--drop'))).toMatch(/mongorestore .*--gzip --nsInclude=lagoon440\.\* --drop/);
    // The safety backup of the current data is on disk
    expect(r.backups.filter((f) => BACKUP_NAME.test(f))).toHaveLength(1);
  });

  test('AT-BACKUP-06 restore refuses a missing or unreadable file without touching the database', () => {
    const env = setup();
    fs.writeFileSync(path.join(env.root, 'bad.archive.gz'), 'garbage');
    const bad = run(env, ['restore', path.join(env.root, 'bad.archive.gz'), '--yes']);
    expect(bad.status).not.toBe(0);
    expect(bad.out).toMatch(/not a readable Sailing AI backup; nothing was changed/);
    expect(bad.calls.some((c) => c.includes('--drop') || c.includes('mongodump') || / stop api$/.test(c))).toBe(false);

    const missing = run(env, ['restore', path.join(env.root, 'nope.archive.gz'), '--yes']);
    expect(missing.status).not.toBe(0);
    expect(missing.out).toMatch(/not found or empty/);
    const none = run(env, ['restore']);
    expect(none.status).not.toBe(0);
    expect(none.out).toMatch(/Name the backup to restore/);
  });

  test('AT-BACKUP-09 relative paths work as documented (docker compose runs in deploy/)', () => {
    const env = setup();
    // From the repository root, as in the help text: --dir and the restore file relative to it
    const b = run(env, ['backup', '--dir', 'my-backups']);
    expect(b.status).toBe(0);
    const saved = fs.readdirSync(path.join(env.root, 'my-backups'));
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatch(BACKUP_NAME);

    fs.writeFileSync(path.join(env.root, 'good.archive.gz'), 'ARCHIVE');
    const r = run(env, ['restore', 'good.archive.gz', '--yes']);
    expect(r.status).toBe(0);
    expect(fs.readFileSync(path.join(env.state, 'uploaded'), 'utf8')).toBe('ARCHIVE');
    expect(r.calls.find((c) => c.includes('--drop'))).toBeDefined();
  });
});

describe('AT-BACKUP: backups stay private, and server.ps1 follows the same rules', () => {
  test('AT-BACKUP-07 backups are never committed or copied into Docker images', () => {
    expect(read('.gitignore')).toMatch(/^deploy\/backups\/$/m);
    expect(read('.dockerignore')).toMatch(/^deploy\/backups$/m);
  });

  test('AT-BACKUP-08 server.ps1 offers backup/restore with the same safety rules', () => {
    const ps = read('deploy/server.ps1');
    expect(ps).toMatch(/ValidateSet\([^)]*'backup', 'restore'\)/);
    // Relative -BackupDir / -File are made absolute before compose runs in deploy\ (AT-BACKUP-09)
    expect(ps).toMatch(/\$BackupDir = \$ExecutionContext\.SessionState\.Path\.GetUnresolvedProviderPathFromPSPath\(\$BackupDir\)/);
    expect(ps).toMatch(/\$File = \$ExecutionContext\.SessionState\.Path\.GetUnresolvedProviderPathFromPSPath\(\$File\)/);
    const backup = ps.slice(ps.indexOf('function Invoke-Backup'), ps.indexOf('function Invoke-Restore'));
    const restore = ps.slice(ps.indexOf('function Invoke-Restore'), ps.indexOf('function Wait-Healthy'));
    // Archives move only with `docker compose cp` (a PowerShell redirect would corrupt binary data)
    expect(backup).toMatch(/Invoke-ComposeQuiet @\('cp', "mongo:\$ContainerTmp", \$partial\)/);
    expect(backup + restore).not.toMatch(/mongodump[^\n]*>/);
    // Written under a temporary name, checked first; pruning only with -Keep > 0 and only matching names
    expect(backup.indexOf('Test-ContainerArchive')).toBeLessThan(backup.indexOf("'cp'"));
    expect(backup).toMatch(/Move-Item \$partial \$target/);
    expect(backup).toMatch(/if \(\$KeepCount -gt 0\)/);
    expect(backup).toMatch(/Where-Object \{ \$_\.Name -match \$BackupPattern \}/);
    // Restore: confirmation unless -Yes, then safety backup, stop API, --drop, start API
    expect(restore).toMatch(/if \(-not \$Yes\)[\s\S]*Read-Host[\s\S]*-ne 'restore'/);
    const steps = ['Test-ContainerArchive', 'Invoke-Backup 0', "@('stop', 'api')", "'--drop'", "@('start', 'api')"].map((s) =>
      restore.indexOf(s)
    );
    expect(steps.every((i) => i >= 0)).toBe(true);
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
  });
});
