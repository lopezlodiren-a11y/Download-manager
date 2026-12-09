'use strict';

/**
 * End-to-end smoke test for the King backend.
 * Runs against a throwaway server + temp DATA_DIR, so it never touches
 * your real Upstash database or cloud buckets.
 *
 *   npm run smoke
 */

const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const PORT = 4500 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'king-smoke-'));

let cookie = '';
let child = null;
let passed = 0;

function log(message) {
  process.stdout.write(`${message}\n`);
}

function ok(name, condition, detail) {
  if (!condition) {
    throw new Error(`FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
  passed += 1;
  log(`  ✓ ${name}`);
}

function captureCookies(response) {
  const raw = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie')].filter(Boolean);
  for (const line of raw) {
    const pair = String(line).split(';')[0];
    if (!pair || pair.endsWith('=')) continue;
    const name = pair.split('=')[0];
    const current = cookie.split('; ').filter((part) => part && !part.startsWith(`${name}=`));
    current.push(pair);
    cookie = current.join('; ');
  }
}

async function request(pathname, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (cookie) headers.Cookie = cookie;
  if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.json);
  }
  const response = await fetch(BASE + pathname, { ...options, headers, redirect: 'manual' });
  captureCookies(response);
  return response;
}

async function waitForServer() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/healthz`);
      if (response.ok) return;
    } catch (err) {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('Server did not start within 15 seconds');
}

async function main() {
  log(`Starting test server on ${BASE} (data: ${DATA_DIR})`);

  child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      NODE_ENV: 'test',
      DATA_DIR,
      LOCAL_QUOTA_BYTES: '150000',
      UPSTASH_REDIS_REST_URL: '',
      UPSTASH_REDIS_REST_TOKEN: '',
      B2_KEY_ID: '',
      B2_APP_KEY: '',
      B2_BUCKET: '',
      B2_ENDPOINT: '',
      TIGRIS_ACCESS_KEY_ID: '',
      TIGRIS_SECRET_ACCESS_KEY: '',
      TIGRIS_BUCKET: '',
      LOGIN_MAX_ATTEMPTS: '100',
      REGISTER_MAX_ATTEMPTS: '100'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  child.stdout.on('data', (chunk) => process.stdout.write(`  [server] ${chunk}`));
  child.stderr.on('data', (chunk) => process.stdout.write(`  [server:err] ${chunk}`));

  await waitForServer();
  ok('health check responds', (await fetch(`${BASE}/healthz`)).ok);

  log('\nAuth + pages');
  const root = await request('/');
  ok('signed-out app redirects to login', root.status === 302 && root.headers.get('location') === '/login.html');

  const loginPage = await request('/login.html');
  const loginHtml = await loginPage.text();
  ok('login page renders', loginPage.ok && loginHtml.includes('id="authForm"'));

  const email = `smoke_${Date.now()}_${crypto.randomBytes(3).toString('hex')}@example.com`;
  const password = 'correct-horse-battery';
  const register = await request('/api/auth/register', {
    method: 'POST',
    json: { email, password }
  });
  const registerBody = await register.json().catch(() => null);
  ok('register creates a session', register.status === 201 && registerBody && registerBody.user.email === email);

  const me = await request('/api/auth/me');
  const meBody = await me.json();
  ok('session reads back the user', me.ok && meBody.user.email === email);

  const appHome = await request('/');
  ok('signed-in app is served', appHome.status === 200 && (await appHome.text()).includes('id="addForm"'));

  const files0 = await request('/api/cloud/files');
  const files0Body = await files0.json();
  ok('new account has an empty vault', files0.ok && Array.isArray(files0Body.files) && files0Body.files.length === 0);

  log('\nUpload → list → download → delete');
  const payload = crypto.randomBytes(96 * 1024);
  const upload = await request('/api/cloud/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent('smoke test.bin'),
      'X-File-Type': 'application/octet-stream',
      'X-Cloud-Provider': 'auto'
    },
    body: payload
  });
  const uploadBody = await upload.json().catch(() => null);
  ok('upload succeeds', upload.status === 201 && uploadBody && uploadBody.file, JSON.stringify(uploadBody));
  ok('upload stores the real filename', uploadBody.file.name === 'smoke test.bin');
  ok('upload reports a provider', typeof uploadBody.file.provider === 'string' && uploadBody.file.provider.length > 0);

  const files1 = await request('/api/cloud/files');
  const files1Body = await files1.json();
  ok('file appears in the vault', files1Body.files.length === 1 && files1Body.files[0].id === uploadBody.file.id);

  const overflow = await request('/api/cloud/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent('overflow.bin'),
      'X-File-Type': 'application/octet-stream',
      'X-Cloud-Provider': 'auto'
    },
    body: payload
  });
  const overflowBody = await overflow.json().catch(() => null);
  ok('quota rejects an upload that does not fit', overflow.status === 507 && overflowBody && overflowBody.error);
  const filesStillOne = await (await request('/api/cloud/files')).json();
  ok('rejected upload leaves no metadata', filesStillOne.files.length === 1);
  const storageAfterReject = await (await request('/api/cloud/storage')).json();
  ok('rejected upload releases its reservation', Number(storageAfterReject.totalUsed) === payload.length);

  const download = await request(`/api/cloud/files/${uploadBody.file.id}/download`);
  const downloaded = Buffer.from(await download.arrayBuffer());
  ok('download returns the same bytes', download.ok && downloaded.equals(payload));
  ok('download sets an attachment filename', /attachment;/.test(download.headers.get('content-disposition') || ''));

  const otherEmail = `smoke_other_${Date.now()}@example.com`;
  const savedCookie = cookie;
  cookie = '';
  await request('/api/auth/register', { method: 'POST', json: { email: otherEmail, password } });
  const foreign = await request(`/api/cloud/files/${uploadBody.file.id}/download`);
  ok('another account cannot download the file', foreign.status === 404);
  cookie = savedCookie;

  const increment = await request('/api/stats/increment', { method: 'POST', json: {} });
  const statsBody = await increment.json();
  ok('download stats increment', increment.ok && statsBody.total === 1);

  const remove = await request(`/api/cloud/files/${uploadBody.file.id}`, { method: 'DELETE' });
  const removeBody = await remove.json();
  ok('delete removes the file', remove.ok && removeBody.ok);

  const files2 = await request('/api/cloud/files');
  ok('vault is empty again', (await files2.json()).files.length === 0);
  const storageAfter = await (await request('/api/cloud/storage')).json();
  ok('delete releases reserved quota', Number(storageAfter.totalUsed) === 0);

  log('\nFilename repair');
  const videoPayload = crypto.randomBytes(2048);
  const videoUpload = await request('/api/cloud/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent('JCLynrdDzq53426.bin'),
      'X-File-Type': 'video/mp4',
      'X-Cloud-Provider': 'auto'
    },
    body: videoPayload
  });
  const videoBody = await videoUpload.json().catch(() => null);
  ok('MIME type changes a .bin name to .mp4', videoUpload.status === 201 && videoBody && videoBody.file.name === 'JCLynrdDzq53426.mp4', JSON.stringify(videoBody));
  const videoDownload = await request(`/api/cloud/files/${videoBody.file.id}/download`);
  const disposition = videoDownload.headers.get('content-disposition') || '';
  ok('download sends the repaired .mp4 filename', disposition.includes('JCLynrdDzq53426.mp4'));
  await request(`/api/cloud/files/${videoBody.file.id}`, { method: 'DELETE' });

  log('\nLogout');
  const logout = await request('/api/auth/logout', { method: 'POST' });
  ok('logout succeeds', logout.ok);
  cookie = '';
  const afterLogout = await request('/api/auth/me');
  ok('session is gone after logout', afterLogout.status === 401);

  log(`\n${passed} checks passed.`);
}

main()
  .catch((err) => {
    console.error(`\n${err && err.stack ? err.stack : err}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (child) {
      child.kill('SIGTERM');
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  });
