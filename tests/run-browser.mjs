// Serve the already-built production app. Await startup and propagate every failure.
import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { once } from 'node:events';
import { preview } from 'vite';

const scripts = (await readdir('tests')).filter(name => name.endsWith('_browser.py')).sort();
if (!scripts.length) throw new Error('No browser checks found');

const server = await preview({
  preview: { host: '127.0.0.1', port: Number(process.env.PREVIEW_PORT ?? 4173), strictPort: true },
});
try {
  const port = server.httpServer.address().port;
  for (const script of scripts) {
    console.log(`Running ${script} on port ${port}`);
    const child = spawn('python', ['-B', '-u', `tests/${script}`], {
      stdio: 'inherit',
      env: { ...process.env, PREVIEW_PORT: String(port) },
    });
    const [code, signal] = await once(child, 'exit');
    if (code !== 0) throw new Error(`${script} failed (${signal ?? code})`);
  }
} finally {
  await server.close();
}
