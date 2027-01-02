import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url));

/** From the PNG header. Colour type 2 has no alpha channel. */
function png(name: string) {
  const data = file(`public/${name}`);
  return { size: `${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`, opaque: data[25] === 2 };
}

const html = file('index.html').toString();
const linked = (rel: string) => new RegExp(`<link rel="${rel}" href="/([^"]+)"`).exec(html)![1]!;
const manifest = JSON.parse(file('public/manifest.webmanifest').toString()) as {
  name: string;
  short_name: string;
  display: string;
  icons: { src: string; sizes: string; purpose: string }[];
};

describe('home screen shortcut', () => {
  it('is named "Calendar" and opens without the address bar', () => {
    expect(manifest).toMatchObject({ name: 'Calendar', short_name: 'Calendar', display: 'standalone' });
  });

  it('has every manifest icon at the stated size', () => {
    for (const { src, sizes } of manifest.icons) expect(png(src).size, src).toBe(sizes);
    const stated = manifest.icons.map(({ sizes, purpose }) => `${sizes} ${purpose}`);
    expect(stated).toEqual(expect.arrayContaining(['192x192 any', '512x512 any', '512x512 maskable']));
  });

  it('has opaque icons where the system cuts the shape', () => {
    expect(png(linked('apple-touch-icon'))).toEqual({ size: '180x180', opaque: true });
    for (const { src } of manifest.icons.filter(({ purpose }) => purpose === 'maskable')) {
      expect(png(src).opaque, src).toBe(true);
    }
  });

  it('has the tab icon and the manifest that index.html links to', () => {
    expect(file(`public/${linked('icon')}`).toString()).toContain('<svg');
    expect(linked('manifest')).toBe('manifest.webmanifest');
  });
});
