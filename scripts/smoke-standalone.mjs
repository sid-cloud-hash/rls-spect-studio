import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const origin = 'http://127.0.0.1:41731';
const binary = resolve(process.argv[2] ?? 'dist-standalone/RLSpect-Studio-x64.exe');
const child = spawn(binary, [], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
const ready = `RLSpect Studio is running at ${origin}`;
let stdout = '';
let stderr = '';
let spawnError;
child.stdout.setEncoding('utf8').on('data', chunk => { stdout = (stdout + chunk).slice(-4096); });
child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-4096); });
child.on('error', error => { spawnError = error; });
const closed = new Promise(resolveClose => child.once('close', resolveClose));

function get(path, options) {
  return globalThis.fetch(origin + path, { signal: globalThis.AbortSignal.timeout(2000), ...options });
}

try {
  const deadline = Date.now() + 12000;
  while (!stdout.includes(ready) && Date.now() < deadline) {
    if (spawnError) throw spawnError;
    if (child.exitCode !== null || child.signalCode !== null) break;
    await delay(50);
  }
  if (spawnError) throw spawnError;
  assert.ok(stdout.includes(ready), `Launcher did not start. ${stderr}`);
  const index = await get('/');
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-type') ?? '', /text\/html/);
  const html = await index.text();
  const entry = html.match(/<script\b[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(entry, 'Embedded HTML must reference an embedded JS entry');
  const javascript = await get(entry);
  assert.equal(javascript.status, 200);
  assert.match(javascript.headers.get('content-type') ?? '', /^text\/javascript(?:;|$)/);
  assert.ok((await javascript.arrayBuffer()).byteLength > 0);
  const deepLink = await get('/app/reports');
  assert.equal(deepLink.status, 200);
  assert.equal(await deepLink.text(), html);
  assert.equal((await get('/assets/not-a-built-file.js')).status, 404);
  assert.equal(child.exitCode, null);
  console.log('Standalone process served the embedded app, JavaScript, and deep link.');
} finally {
  if (child.pid && child.exitCode === null && child.signalCode === null) child.kill();
  const result = await Promise.race([
    closed.then(() => 'closed'),
    delay(3000, 'timeout', { ref: false }),
  ]);
  assert.equal(result, 'closed', 'Standalone process did not stop');
}
