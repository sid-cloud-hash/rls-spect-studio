import { defineConfig, type Plugin } from 'vitest/config';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/**
 * Adds a Content-Security-Policy to the built index.html only: the dev server
 * injects inline HMR scripts that a strict policy would block. The inline
 * theme script is allowed by its exact SHA-256, computed at build time.
 */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'rls-spect-csp',
    apply: 'build',
    async transformIndexHtml(html) {
      const hashes = await Promise.all(
        Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), async (match) => {
          const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(match[1]));
          return `'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`;
        }),
      );
      const policy = [
        "default-src 'self'",
        `script-src 'self' ${hashes.join(' ')}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'none'",
      ].join('; ');
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
      );
    },
  };
}

export default defineConfig({
  // GitHub Pages serves the demo from /<repo>/; local builds and tests keep '/'.
  base: process.env.RLSPECT_BASE ?? '/',
  plugins: [react(), contentSecurityPolicy()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text-summary', 'html'],
      // Slightly below measured src/lib coverage (85.2 / 79.3 / 96.5 / 88.5) to catch regressions.
      thresholds: {
        'src/lib/**': { statements: 85, branches: 79, functions: 96, lines: 88 },
      },
    },
  },
});
