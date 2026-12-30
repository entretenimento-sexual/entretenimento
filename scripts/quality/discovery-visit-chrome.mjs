import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

export async function withChrome(run) {
  // Native Chrome pipe avoids the persistent focus override of automation drivers.
  // No debugging port, existing browser profile or user pages.
  const dir = await mkdtemp(join(tmpdir(), 'exposure-'));
  const chrome = spawn('google-chrome', ['--user-data-dir=' + dir, '--remote-debugging-pipe',
    '--no-first-run', '--no-default-browser-check', '--disable-background-networking', 'about:blank'],
    { stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'pipe'] });
  const exited = once(chrome, 'exit');
  const pending = new Map();
  let seq = 0, buffer = '';
  chrome.stdio[4].setEncoding('utf8').on('data', chunk => {
    const parts = (buffer + chunk).split('\0');
    buffer = parts.pop();
    for (const part of parts) {
      const msg = JSON.parse(part);
      pending.get(msg.id)?.(msg);
    }
  });
  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      // R4.17: allow cold startup only, preserving all scenario deadlines.
      const limit = method === 'Browser.getVersion' ? 45000 : 10000;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(method + ' timed out after ' + limit + 'ms'));
      }, limit);
      pending.set(id, msg => {
        pending.delete(id);
        clearTimeout(timer);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      });
      chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
  try {
    const version = (await send('Browser.getVersion')).product;
    return await run(send, version);
  } finally {
    // Wait for profile writes on graceful shutdown before removing the fixture.
    if (chrome.exitCode === null && !chrome.signalCode) {
      const fallback = setTimeout(() => chrome.kill(), 5000);
      try {
        await Promise.race([send('Browser.close').then(() => exited), exited]);
      } finally {
        clearTimeout(fallback);
      }
    }
    await exited;
    await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }
}
