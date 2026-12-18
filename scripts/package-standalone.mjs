import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { URL, fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const html = readFileSync(join(dist, 'index.html'), 'utf8');
if (!/<script\b[^>]+src="\/assets\/[^"]+\.js"/.test(html)) {
  throw new Error('Build with npm run build using the default base / before packaging.');
}
const output = process.argv[2] ? resolve(process.argv[2]) : join(root, 'dist-standalone');
const work = mkdtempSync(join(tmpdir(), 'rlspect-standalone-'));
const go = process.env.GO_BINARY || 'go';

function runGo(args, env) {
  const result = spawnSync(go, args, { cwd: work, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Go failed with status ${result.status}`);
}

try {
  for (const name of ['launcher.go', 'launcher_test.go']) {
    cpSync(join(root, 'standalone', name), join(work, name));
  }
  cpSync(dist, join(work, 'web'), { recursive: true });
  const env = { ...process.env, CGO_ENABLED: '0', GOTOOLCHAIN: 'local' };
  runGo(['test', 'launcher.go', 'launcher_test.go'], env);
  mkdirSync(output, { recursive: true });
  const binary = join(output, 'RLSpect-Studio-x64.exe');
  runGo(['build', '-trimpath', '-o', binary, 'launcher.go'], {
    ...env,
    GOOS: 'windows',
    GOARCH: 'amd64',
  });
  console.log(binary);
} finally {
  rmSync(work, { recursive: true, force: true });
}
