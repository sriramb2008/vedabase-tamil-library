import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const tsxCli = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const viteCli = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

const children: ChildProcess[] = [];
let stopping = false;

function killChild(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    // Kill the whole tree (tsx watch spawns the server process) without leaving orphans.
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else if (!child.killed) {
    child.kill('SIGTERM');
  }
}

function stopAll(exitCode: number): void {
  if (stopping) return;
  stopping = true;
  for (const child of children) killChild(child);
  setTimeout(() => process.exit(exitCode), 200).unref();
}

console.log('[dev] starting API server (http://127.0.0.1:8787) and Vite dev server (http://127.0.0.1:5173)…');
console.log('[dev] open http://127.0.0.1:5173 — API requests are proxied to :8787');

const api = spawn(process.execPath, [tsxCli, 'watch', 'src/server/index.ts'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env },
});
const client = spawn(process.execPath, [viteCli], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env },
});
children.push(api, client);

for (const child of children) {
  child.on('exit', (code, signal) => {
    if (stopping) return;
    console.log(`[dev] a child process exited (code=${code ?? 'null'}, signal=${signal ?? 'none'}); stopping both.`);
    stopAll(code && code !== 0 ? code : 0);
  });
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));
