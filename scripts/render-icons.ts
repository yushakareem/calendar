/**
 * Renders the PNG icons in public/ from icons/app-icon.svg with an installed
 * Chrome or Chromium: `node scripts/render-icons.ts`. Set CHROME to its path if
 * it is not found. public/icon.svg, for the browser tab, is drawn by hand.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const chrome = process.env.CHROME ?? [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((path) => existsSync(path));
if (!chrome) throw new Error('Chrome was not found. Set CHROME to the path of its program.');

// iOS and maskable icons are opaque squares, which the system cuts to shape. The
// others are shown as they are, so their corners are rounded.
const icons = [
  { file: 'apple-touch-icon.png', size: 180, radius: 0 },
  { file: 'icon-192.png', size: 192, radius: 36 },
  { file: 'icon-512.png', size: 512, radius: 96 },
  { file: 'icon-maskable-512.png', size: 512, radius: 0 },
];

const master = readFileSync(join(root, 'icons/app-icon.svg')).toString('base64');
const work = mkdtempSync(join(tmpdir(), 'icons-'));
try {
  for (const { file, size, radius } of icons) {
    const page = join(work, 'icon.html');
    writeFileSync(page, `<!doctype html><style>html,body{margin:0;background:transparent}
      img{display:block;width:${size}px;height:${size}px;border-radius:${radius}px}</style>
      <img src="data:image/svg+xml;base64,${master}">`);
    execFileSync(chrome, [
      '--headless',
      `--user-data-dir=${join(work, 'profile')}`,
      '--force-device-scale-factor=1',
      '--default-background-color=00000000',
      `--window-size=${size},${size}`,
      `--screenshot=${join(root, 'public', file)}`,
      pathToFileURL(page).href,
    ], { stdio: 'ignore', timeout: 15_000 });
    console.log(`public/${file}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
