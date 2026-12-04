const { spawn, execSync } = require('child_process');
const http = require('http');

// Start Expo with full stdio inheritance so it stays interactive.
// On Windows, Node >= 18.20.2 / 20.12.2 (CVE-2024-27980) refuses to spawn
// .cmd files without a shell (spawn EINVAL), so run npx through the shell there.
// The arguments are fixed literals, so using the shell is safe.
const isWindows = process.platform === 'win32';
const child = spawn('npx', ['expo', 'start', '--web'],
  { stdio: 'inherit', shell: isWindows });

child.on('error', (err) => {
  console.error(`Failed to start Expo: ${err.message}`);
  process.exit(1);
});

let opened = false;

function checkPort(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://localhost:${port}`, () => resolve(true));
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => { req.destroy(); resolve(false); });
  });
}

async function pollAndOpen() {
  const ports = [8081, 8082, 8083, 8084, 8085, 19006];
  for (let i = 0; i < 60 && !opened; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    for (const port of ports) {
      if (await checkPort(port) && !opened) {
        opened = true;
        const url = `http://localhost:${port}`;
        if (process.platform === 'win32') execSync(`start "" "${url}"`);
        else if (process.platform === 'darwin') execSync(`open "${url}"`);
        else execSync(`xdg-open "${url}"`);
        return;
      }
    }
  }
}

pollAndOpen();

child.on('exit', (code) => process.exit(code ?? 1));
