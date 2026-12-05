/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The tests and the build run in the time zone of the users (DST reference case, §14.1).
process.env.TZ = 'Europe/Zurich';

const root = import.meta.dirname;
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { version: string };

/** The app icon as a data URL: metadata and whitespace removed, only the necessary characters encoded. */
function iconDataUrl(): string {
  const svg = readFileSync(resolve(root, 'assets/chronos-icon.svg'), 'utf8')
    .replace(/<title[^>]*>[\s\S]*?<\/title>/, '')
    .replace(/<desc[^>]*>[\s\S]*?<\/desc>/, '')
    .replace(/ role="[^"]*"/, '')
    .replace(/ aria-labelledby="[^"]*"/, '')
    .replace(/>\s+</g, '><')
    .trim()
    .replaceAll('"', "'");
  return `data:image/svg+xml,${svg.replace(/[%#<>{}\r\n\t]/g, (char) => encodeURIComponent(char))}`;
}

/** Inserts the favicon after `</title>` (dev and build). */
function favicon(): Plugin {
  return {
    name: 'chronos-favicon',
    transformIndexHtml(html) {
      if (!html.includes('</title>')) throw new Error('favicon: </title> not found in index.html');
      return html.replace('</title>', `</title>\n    <link rel="icon" type="image/svg+xml" href="${iconDataUrl()}">`);
    },
  };
}

function sha256(text: string): string {
  return `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;
}

function inlineHashes(html: string, tag: 'script' | 'style'): string {
  const hashes = [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))].map((match) =>
    sha256(match[1] ?? ''),
  );
  if (hashes.length === 0) throw new Error(`finish: no inline <${tag}> found`);
  return hashes.join(' ');
}

/** Adds the CSP with the hashes of the inlined script and styles, writes dist/chronos.html (build only). */
function finish(): Plugin {
  return {
    name: 'chronos-finish',
    apply: 'build',
    closeBundle() {
      const source = resolve(root, 'dist/index.html');
      const html = readFileSync(source, 'utf8');
      const csp = [
        "default-src 'none'",
        `script-src ${inlineHashes(html, 'script')}`,
        `style-src ${inlineHashes(html, 'style')}`,
        'img-src data:',
        "connect-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
      ].join('; ');
      const marker = '<meta charset="utf-8">';
      if (!html.includes(marker)) throw new Error(`finish: ${marker} not found`);
      const result = html.replace(
        marker,
        `${marker}\n    <meta http-equiv="Content-Security-Policy" content="${csp}">`,
      );
      writeFileSync(resolve(root, 'dist/chronos.html'), result);
      rmSync(source);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [favicon(), viteSingleFile(), finish()],
  define: { __CHRONOS_VERSION__: JSON.stringify(version) },
  build: {
    target: ['chrome129', 'edge129'],
    modulePreload: { polyfill: false },
    outDir: 'dist',
    emptyOutDir: true,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/gui/**'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/domain/**', 'src/export/**', 'src/storage/serialization.ts', 'src/app/**'],
      thresholds: {
        'src/domain/**': { lines: 90, statements: 90, functions: 90, branches: 85 },
        'src/export/**': { lines: 80, statements: 80, functions: 80, branches: 70 },
      },
    },
  },
});
