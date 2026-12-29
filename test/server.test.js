// test/server.test.js — starts the real server and talks HTTP to it.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const { start, shutdown } = require('../tools/server');

let server, base;

before(async () => {
  const siteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-'));
  fs.writeFileSync(path.join(siteDir, 'hello.html'), '<h1>Hello</h1>');
  // port 0: the operating system picks any free port
  server = start({ port: 0, siteDir, appEnv: 'test' });
  await once(server, 'listening');
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  shutdown(server, 'test');
  await once(server, 'close');
});

test('/health reports ok and the environment', async () => {
  const res = await fetch(`${base}/health`);
  assert.strictEqual(res.status, 200);
  const body = await res.json();
  assert.strictEqual(body.status, 'ok');
  assert.strictEqual(body.env, 'test');
});

test('a built page is served as HTML', async () => {
  const res = await fetch(`${base}/hello.html`);
  assert.strictEqual(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /<h1>Hello<\/h1>/);
});

test('the home page links to every page', async () => {
  const res = await fetch(`${base}/`);
  assert.match(await res.text(), /<a href="\/hello.html">/);
});

test('a missing page is a 404', async () => {
  const res = await fetch(`${base}/nope.html`);
  assert.strictEqual(res.status, 404);
});

test('only .html files are served', async () => {
  const res = await fetch(`${base}/package.json`);
  assert.strictEqual(res.status, 404);
});


test('/visits without a database is a 503', async () => {
  const res = await fetch(`${base}/visits`);
  assert.strictEqual(res.status, 503);
});

test('/visits returns the count from the counter', async () => {
  const counter = { hit: async () => 5 };
  const s = start(
    { port: 0, siteDir: os.tmpdir(), appEnv: 'test' },
    counter
  );

  await once(s, 'listening');

  const res = await fetch(`http://localhost:${s.address().port}/visits`);
  const body = await res.json();

  assert.strictEqual(body.visits, 5);
  assert.strictEqual(body.served_by, os.hostname());

  shutdown(s, 'test');
  await once(s, 'close');
});

test('a database error is a 500, not a crash', async () => {
  const counter = {
    hit: async () => { throw new Error('gone'); }
  };

  const s = start(
    { port: 0, siteDir: os.tmpdir(), appEnv: 'test' },
    counter
  );

  await once(s, 'listening');

  const res = await fetch(`http://localhost:${s.address().port}/visits`);
  assert.strictEqual(res.status, 500);

  shutdown(s, 'test');
  await once(s, 'close');
});

test('shutdown closes the database counter pool when provided', () => {
  const { shutdown: closeServer } = require('../tools/server');
  let closed = false;
  let ended = false;
  const fakeServer = { close: (cb) => { closed = true; cb(); } };
  closeServer(fakeServer, 'SIGTERM', { end: () => { ended = true; } });
  assert.strictEqual(closed, true);
  assert.strictEqual(ended, true);
});

test('server entrypoint exits 1 when DB_URL is unreachable', () => {
  const { spawnSync } = require('node:child_process');
  const res = spawnSync(process.execPath, [require.resolve('../tools/server.js')], {
    env: { ...process.env, PORT: '0', DB_URL: 'postgres://site:x@127.0.0.1:1/site' },
    encoding: 'utf8',
  });
  assert.strictEqual(res.status, 1);
  assert.match(res.stderr, /cannot reach the database/);
});

test('server entrypoint starts without DB_URL and stops on SIGTERM', async () => {
  const { spawn } = require('node:child_process');
  const env = { ...process.env, PORT: '0' };
  delete env.DB_URL;
  const child = spawn(process.execPath, [require.resolve('../tools/server.js')], { env });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('"listening"')) resolve();
    });
    child.on('error', reject);
  });
  child.kill('SIGTERM');
  const [code] = await once(child, 'exit');
  assert.strictEqual(code, 0);
});

test('home page renders escaped BANNER when set', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banner-'));
  fs.writeFileSync(path.join(dir, 'hello.html'), '<h1>Hello</h1>');
  const srv = start({
    port: 0,
    siteDir: dir,
    appEnv: 'test',
    banner: 'A & B <script>'
  });
  await once(srv, 'listening');
  const url = `http://localhost:${srv.address().port}/`;
  try {
    const res = await fetch(url);
    const body = await res.text();
    assert.ok(body.includes('<p><strong>A &amp; B &lt;script></strong></p>'));
    assert.ok(!body.includes('<script>'));
  } finally {
    shutdown(srv, 'test');
    await once(srv, 'close');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
