#!/usr/bin/env node

// tools/server.js — serves the built pages over HTTP
const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./config');
const { version } = require('../package.json');

// Factor XI: Structured JSON logs
function log(fields) {
  console.log(JSON.stringify({
    time: new Date().toISOString(),
    ...fields
  }));
}

// Create HTTP server
function createServer(config) {
  return http.createServer((req, res) => {
    const started = Date.now();

    res.on('finish', () => log({
      method: req.method,
      path: req.url,
      status: res.statusCode,
      ms: Date.now() - started,
    }));

    const { pathname } = new URL(req.url, 'http://localhost');

    // Health endpoint
    if (pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        status: 'ok',
        version,
        env: config.appEnv
      }));
      return;
    }

    // Home page
    if (pathname === '/') {
      fs.readdir(config.siteDir, (err, names) => {
        const pages = (names || []).filter((n) => n.endsWith('.html'));
        const links = pages.map(
          (p) => `<p><a href="/${p}">${p}</a></p>`
        );
        sendHtml(res, links.join('\n'));
      });
      return;
    }

    // Serve HTML files safely
    const name = path.basename(pathname);

    fs.readFile(path.join(config.siteDir, name), (err, body) => {
      if (err || !name.endsWith('.html')) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('not found\n');
        return;
      }

      sendHtml(res, body);
    });
  });
}

// Send HTML response
function sendHtml(res, body) {
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8'
  });
  res.end(body);
}

// Start server
function start(config) {
  const server = createServer(config);

  server.listen(config.port, () => log({
    msg: 'listening',
    port: server.address().port,
    env: config.appEnv,
    startup_ms: Math.round(process.uptime() * 1000),
  }));

  return server;
}

// Graceful shutdown
function shutdown(server, signal) {
  log({ msg: 'shutting down', signal });
  server.close(() => log({ msg: 'stopped' }));
}

module.exports = { createServer, start, shutdown };

// Run only when started directly
if (require.main === module) {
  let config;

  try {
    config = loadConfig();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  const server = start(config);

  process.on('SIGTERM', () => shutdown(server, 'SIGTERM'));
  process.on('SIGINT', () => shutdown(server, 'SIGINT'));
}
