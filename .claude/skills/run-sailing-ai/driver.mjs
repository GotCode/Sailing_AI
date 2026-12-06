// Drive the running web app: register/sign in a test user, open tabs, screenshot each.
// Usage (from repo root): node .claude/skills/run-sailing-ai/driver.mjs [outDir] [Tab ...]
// Tabs default to all six. Exits 1 if any uncaught page error occurred.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright'); // preinstalled globally in cloud containers

const OUT = process.argv[2] || '.run-logs/shots';
const TABS = process.argv.length > 3 ? process.argv.slice(3)
  : ['Sailing', 'Route', 'Polar', 'Weather Monitor', 'Profile', 'Settings'];
const API = 'http://localhost:3000/api', WEB = 'http://localhost:8081';
const USER = { email: 'review@example.com', password: 'Review-harbour-2026', name: 'Reviewer' };

const fs = await import('fs'); fs.mkdirSync(OUT, { recursive: true });
// Register; 400 "already exists" on later runs is fine.
await fetch(`${API}/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(USER) }).catch(() => {});

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
await page.goto(WEB, { waitUntil: 'networkidle', timeout: 180000 }); // first load bundles: slow
await page.locator('input[placeholder*="mail" i]').first().fill(USER.email);
await page.locator('input[type=password]').first().fill(USER.password);
// The backend allows 5 logins per 15 min per IP (in memory). Fail fast with the fix instead of timing out.
const loginResp = page.waitForResponse(r => r.url().endsWith('/auth/login'), { timeout: 30000 });
await page.getByText(/^sign in$/i).last().click();
const status = (await loginResp).status();
if (status === 429) {
  console.log('LOGIN RATE-LIMITED (429). Restart the backend to reset it:\n' +
    "  pkill -f 'ts-node-dev.*src/index.ts'; .claude/skills/run-sailing-ai/start.sh");
  await browser.close(); process.exit(2);
}
if (status !== 200) { console.log(`login failed: HTTP ${status}`); await browser.close(); process.exit(2); }
await page.getByText('Sailing Mode').first().waitFor({ timeout: 20000 });
await page.screenshot({ path: `${OUT}/00-signed-in.png` });

for (const [i, tab] of TABS.entries()) {
  const before = errors.length;
  await page.getByText(tab, { exact: true }).last().click();
  await page.waitForTimeout(2500);
  const file = `${OUT}/${String(i + 1).padStart(2, '0')}-${tab.toLowerCase().replace(/ /g, '-')}.png`;
  await page.screenshot({ path: file, fullPage: true });
  console.log(file, errors.length > before ? `ERROR: ${errors.slice(before).join(' | ')}` : 'ok');
  if (errors.length > before) break; // a page error blanks the whole app; later tabs can't be clicked
}
await browser.close();
if (errors.length) { console.log('page errors:', errors); process.exit(1); }
