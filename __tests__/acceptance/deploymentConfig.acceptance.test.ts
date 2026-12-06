/**
 * Feature: deployment configuration stays complete (FEATURE_GAP_REVIEW.md section 6, C-05, C-06,
 * C-07, C-11, C-14).
 *
 * Every setting the API reads must be settable in each way the server is installed: passed through
 * by the Docker stack, listed in deploy/.env.example, written to the .env the native installers
 * create, and documented. These tests read the settings straight from the backend source, so a new
 * setting that is not wired into the deployment files fails here instead of being silently missing
 * on a server. They also cover container log rotation and the Android push (FCM) build setting.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const REPO = path.resolve(__dirname, '../..');
const read = (rel: string) => fs.readFileSync(path.join(REPO, rel), 'utf8');

/** Settings used only by the test harness, never on a server. */
const TEST_ONLY = new Set(['ENABLE_RATE_LIMIT_IN_TESTS', 'MONGODB_URI_TEST']);

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) && entry.name !== 'setupTests.ts'
      ? [full]
      : [];
  });
}

/** Names of the settings the API reads: process.env.X, and env.X / e.X on a process.env alias. */
function backendSettings(): string[] {
  const names = new Set<string>();
  for (const file of sourceFiles(path.join(REPO, 'backend/src'))) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\b(?:process\.env|env|e)\.([A-Z][A-Z0-9_]+)\b/g)) names.add(m[1]);
  }
  return [...names].filter((n) => !TEST_ONLY.has(n)).sort();
}

/** Lines of one top-level service in a compose file. */
function composeService(text: string, service: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l === `  ${service}:`);
  if (start < 0) throw new Error(`service ${service} not found`);
  let end = start + 1;
  while (end < lines.length && !/^ {0,2}\S/.test(lines[end])) end++;
  return lines.slice(start, end).join('\n');
}

/** Names of the services under the top-level `services:` key. */
function composeServices(text: string): string[] {
  const lines = text.split('\n');
  const names: string[] = [];
  for (let i = lines.indexOf('services:') + 1; i > 0 && i < lines.length; i++) {
    if (/^\S/.test(lines[i])) break; // next top-level key (volumes:, ...)
    const m = /^ {2}([a-z][\w-]*):\s*$/.exec(lines[i]);
    if (m) names.push(m[1]);
  }
  return names;
}

/** A KEY= line, set or commented out (# KEY=...). */
const hasSetting = (text: string, name: string) => new RegExp(`^#?\\s*${name}=`, 'm').test(text);

describe('AT-CONFIG: deployment configuration', () => {
  const settings = backendSettings();

  test('AT-CONFIG-01 the settings scan finds the API settings (guards the scan itself)', () => {
    for (const known of [
      'JWT_SECRET',
      'MONGODB_URI',
      'SMTP_HOST',
      'MAIL_FROM',
      'ZERNIO_WHATSAPP_TEMPLATE_LANGUAGE',
      'META_WHATSAPP_TEMPLATE_LANGUAGE',
      'ZERNIO_API_URL',
      'PASSKEY_RATE_LIMIT_MAX',
      'IOS_BUNDLE_ID',
    ]) {
      expect(settings).toContain(known);
    }
    expect(settings).not.toContain('MONGODB_URI_TEST');
  });

  test('AT-CONFIG-02 the Docker stack passes every API setting through to the api container', () => {
    const api = composeService(read('deploy/docker-compose.yml'), 'api');
    const missing = settings.filter((n) => !new RegExp(`^\\s+${n}:`, 'm').test(api));
    expect(missing).toEqual([]);
  });

  test('AT-CONFIG-03 deploy/.env.example lists every setting an operator can change in Docker', () => {
    const example = read('deploy/.env.example');
    // Fixed by the stack itself (database inside the compose network, production mode, port 3000).
    const fixedByStack = new Set(['MONGODB_URI', 'NODE_ENV', 'PORT', 'TRUST_PROXY']);
    const missing = settings.filter((n) => !fixedByStack.has(n) && !hasSetting(example, n));
    expect(missing).toEqual([]);
  });

  test.each(['installers/backend/install.sh', 'installers/backend/install.ps1'])(
    'AT-CONFIG-04 %s writes every API setting (incl. SMTP email) to the generated .env',
    (installer) => {
      const text = read(installer);
      const missing = settings.filter((n) => !hasSetting(text, n));
      expect(missing).toEqual([]);
    }
  );

  test('AT-CONFIG-05 every API setting is documented in backend/.env.example or the configuration reference', () => {
    const example = read('backend/.env.example');
    const reference = read('docs/INSTALLATION.md');
    const documented = (n: string) =>
      hasSetting(example, n) ||
      reference.includes(`\`${n}\``) ||
      // Families such as `ZERNIO_*` / `SMTP_*` in the reference table
      reference.includes(`\`${n.split('_')[0]}_*\``);
    expect(settings.filter((n) => !documented(n))).toEqual([]);
  });

  test.each(['deploy/docker-compose.yml', 'deploy/docker-compose.https.yml'])(
    'AT-CONFIG-06 every container in %s has log rotation',
    (file) => {
      const text = read(file);
      const services = composeServices(text);
      expect(services.length).toBeGreaterThan(0);
      for (const service of services) {
        const block = composeService(text, service);
        const rotated =
          /logging: \*default-logging/.test(block) || (/max-size:/.test(block) && /max-file:/.test(block));
        expect({ service, rotated }).toEqual({ service, rotated: true });
      }
      if (/\*default-logging/.test(text)) {
        expect(text).toMatch(/max-size: "10m"/);
        expect(text).toMatch(/max-file: "3"/);
      }
    }
  );

  test('AT-CONFIG-08 no unused server settings: everything the deployment files set is read by the API', () => {
    const read_by_api = new Set([...settings, ...TEST_ONLY]);
    const compose = read('deploy/docker-compose.yml') + read('deploy/docker-compose.https.yml');
    const usedByCompose = (n: string) => compose.includes(`\${${n}:`) || compose.includes(`\${${n}}`);
    const keys = (text: string) => [...text.matchAll(/^#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]);
    const apiEnv = [...composeService(read('deploy/docker-compose.yml'), 'api').matchAll(/^ {6}([A-Z][A-Z0-9_]+):/gm)].map(
      (m) => m[1]
    );

    const unused = [
      ...keys(read('backend/.env.example')).filter((n) => !read_by_api.has(n)).map((n) => `backend/.env.example: ${n}`),
      ...apiEnv.filter((n) => !read_by_api.has(n)).map((n) => `docker-compose api: ${n}`),
      // deploy/.env.example also feeds the compose file itself (ports, domain, web build args)
      ...keys(read('deploy/.env.example'))
        .filter((n) => !read_by_api.has(n) && !usedByCompose(n))
        .map((n) => `deploy/.env.example: ${n}`),
      ...['installers/backend/install.sh', 'installers/backend/install.ps1'].flatMap((f) =>
        keys(read(f).slice(read(f).indexOf('NODE_ENV=production')))
          .filter((n) => !read_by_api.has(n))
          .map((n) => `${f}: ${n}`)
      ),
    ];
    expect(unused).toEqual([]);
  });

  describe('AT-CONFIG-07 Android push (FCM) build setting in app.config.js', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const appConfig = require('../../app.config.js');
    const baseConfig = () => JSON.parse(read('app.json')).expo;
    const saved = process.env.GOOGLE_SERVICES_JSON;
    afterEach(() => {
      if (saved === undefined) delete process.env.GOOGLE_SERVICES_JSON;
      else process.env.GOOGLE_SERVICES_JSON = saved;
    });

    test('a GOOGLE_SERVICES_JSON path (EAS file variable) becomes android.googleServicesFile', () => {
      process.env.GOOGLE_SERVICES_JSON = '/eas/build/google-services.json';
      const config = appConfig({ config: baseConfig() });
      expect(config.android.googleServicesFile).toBe('/eas/build/google-services.json');
      // The rest of the Android config is kept
      expect(config.android.package).toBe('com.sailing.lagoon440');
      expect(config.android.permissions).toEqual(expect.arrayContaining(['ACCESS_FINE_LOCATION']));
    });

    test('a google-services.json in the project root is used when the variable is unset', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sailing-fcm-'));
      try {
        expect(appConfig.resolveGoogleServicesFile({}, dir)).toBeNull();
        fs.writeFileSync(path.join(dir, 'google-services.json'), '{}');
        expect(appConfig.resolveGoogleServicesFile({}, dir)).toBe('./google-services.json');
        expect(appConfig.resolveGoogleServicesFile({ GOOGLE_SERVICES_JSON: '  ' }, dir)).toBe(
          './google-services.json'
        );
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    test('without Firebase config the build is unchanged (no googleServicesFile)', () => {
      delete process.env.GOOGLE_SERVICES_JSON;
      const hasLocalFile = fs.existsSync(path.join(REPO, 'google-services.json'));
      const config = appConfig({ config: baseConfig() });
      if (!hasLocalFile) expect(config.android.googleServicesFile).toBeUndefined();
      expect(config.android.package).toBe('com.sailing.lagoon440');
    });

    test('Firebase config files are never committed', () => {
      const gitignore = read('.gitignore');
      expect(gitignore).toMatch(/^google-services\.json$/m);
      expect(gitignore).toMatch(/^GoogleService-Info\.plist$/m);
    });
  });
});
