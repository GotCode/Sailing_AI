/**
 * Feature: the Windows PowerShell scripts report their own error messages (deploy/server.ps1,
 * installers/**.ps1).
 *
 * The scripts set $ErrorActionPreference = 'Stop'. In Windows PowerShell 5.1 (the PowerShell that
 * ships with Windows), redirecting the error output of a native command (`& docker info *> $null`,
 * `2>$null`, `2>&1`) under 'Stop' turns any error text into a terminating NativeCommandError. A
 * check like "is Docker running?" then crashes with Docker's raw message instead of the script's
 * own advice ("Start Docker Desktop and try again"). This was found when server.ps1 was run on
 * Windows with Docker Desktop stopped.
 *
 * PowerShell isn't available in CI, so the rule is checked in the script text: every native
 * command whose error output is redirected must run where $ErrorActionPreference is 'Continue',
 * set earlier in the same function (or at script level, for script-level code).
 */
import * as fs from 'fs';
import * as path from 'path';

const REPO = path.resolve(__dirname, '../..');

function ps1Files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return ps1Files(full);
    return e.name.endsWith('.ps1') ? [full] : [];
  });
}

/** A native command call (`& name ...`) whose error stream is redirected. */
const REDIRECTED_NATIVE = /&\s*[A-Za-z][\w.-]*\b[^#\n]*(\*>|2>)/;
const EAP = /^\s*\$ErrorActionPreference\s*=\s*'(\w+)'/;

/**
 * Lines that share a scope with line `i`: the same function body (the scripts write `function X {`
 * and its closing `}` at column 0), or script level outside every function.
 */
function scopeLinesBefore(lines: string[], i: number): string[] {
  const blocks: Array<[number, number]> = [];
  for (let start = 0; start < lines.length; start++) {
    if (!/^function\s/.test(lines[start])) continue;
    let end = start + 1;
    while (end < lines.length && !/^\}/.test(lines[end])) end++;
    blocks.push([start, end]);
  }
  const own = blocks.find(([s, e]) => i > s && i < e);
  if (own) return lines.slice(own[0] + 1, i);
  return lines.slice(0, i).filter((_, n) => !blocks.some(([s, e]) => n >= s && n <= e));
}

function unsafeRedirects(file: string): string[] {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const problems: string[] = [];
  lines.forEach((line, i) => {
    if (/^\s*#/.test(line) || !REDIRECTED_NATIVE.test(line)) return;
    const settings = scopeLinesBefore(lines, i)
      .map((l) => EAP.exec(l)?.[1])
      .filter(Boolean);
    const current = settings[settings.length - 1];
    if (current !== 'Continue') {
      problems.push(`${path.relative(REPO, file)}:${i + 1}: ${line.trim()} (ErrorActionPreference: ${current ?? 'inherited'})`);
    }
  });
  return problems;
}

describe('AT-PWSH: PowerShell scripts show their own error messages', () => {
  const files = [...ps1Files(path.join(REPO, 'deploy')), ...ps1Files(path.join(REPO, 'installers'))];

  test('AT-PWSH-01 the scripts are found, and the check sees their redirected native commands', () => {
    expect(files.map((f) => path.relative(REPO, f))).toEqual(
      expect.arrayContaining(['deploy/server.ps1', 'installers/frontend/build-mobile.ps1'])
    );
    const server = fs.readFileSync(path.join(REPO, 'deploy/server.ps1'), 'utf8');
    expect(server.split('\n').filter((l) => REDIRECTED_NATIVE.test(l)).length).toBeGreaterThanOrEqual(3);
  });

  test('AT-PWSH-02 every redirected native command runs with $ErrorActionPreference = Continue', () => {
    expect(files.flatMap(unsafeRedirects)).toEqual([]);
  });

  test('AT-PWSH-03 server.ps1 still stops with its own message when Docker is missing or not running', () => {
    const server = fs.readFileSync(path.join(REPO, 'deploy/server.ps1'), 'utf8');
    const assertDocker = server.slice(server.indexOf('function Assert-Docker'), server.indexOf('function Get-ComposeFiles'));
    expect(assertDocker).toMatch(/\$ErrorActionPreference = 'Continue'/);
    expect(assertDocker).toMatch(/& docker info \*> \$null\s+if \(\$LASTEXITCODE -ne 0\) \{ throw 'Docker is installed but not running\. Start Docker Desktop/);
    expect(assertDocker).toMatch(/throw 'Docker Compose v2 is required/);
    // The rest of the script keeps stopping on errors
    expect(server).toMatch(/^\$ErrorActionPreference = 'Stop'$/m);
  });
});
