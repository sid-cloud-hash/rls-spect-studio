import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';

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
  plugins: [react(), contentSecurityPolicy()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text-summary', 'html'],
      // Slightly below measured src/lib coverage (v1.0.0: 84.2 / 77.9 / 95.4 / 87.6) to catch regressions.
      thresholds: {
        'src/lib/**': { statements: 83, branches: 76, functions: 94, lines: 86 },
      },
    },
  },
});
