#!/usr/bin/env node
/* elwansh - local sandbox server   (branch: sandbox-local)
 *
 * Why this file exists
 * --------------------
 * The deployed Mainnet build sets `var SANDBOX = false;` in index.html, so the
 * Pi sandbox cannot run it. This server serves this folder on
 * http://localhost:3000 (the Development URL saved in the Pi Developer Portal)
 * and flips that one line to `true` while it streams index.html.
 *
 * index.html on disk is never modified, and Vercel never runs this file, so the
 * deployed app keeps sandbox:false and behaves exactly as before.
 *
 * The /api/pi/* endpoints do not exist on localhost, so they are answered here
 * by small local stubs. If PI_SECRET_KEY is set in the environment, approve and
 * complete are forwarded to Pi instead of stubbed. No key is stored in the repo.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const INDEX = path.join(ROOT, 'index.html');
const OPEN_BROWSER = process.env.NO_OPEN !== '1';

const SANDBOX_OFF = 'var SANDBOX = false;';
const SANDBOX_ON = 'var SANDBOX = true; /* local sandbox build, served by server.js */';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

/* index.html with the sandbox flag turned on, or null if the line moved. */
function sandboxHtml() {
  const html = fs.readFileSync(INDEX, 'utf8');
  if (html.indexOf(SANDBOX_OFF) === -1) return null;
  return html.replace(SANDBOX_OFF, SANDBOX_ON);
}

function sendJSON(res, code, obj) {
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise(function (resolve) {
    let data = '';
    req.on('data', function (c) {
      data += c;
      if (data.length > 1e6) req.destroy();
    });
    req.on('end', function () {
      try { resolve(JSON.parse(data || '{}')); } catch (e) { resolve({}); }
    });
  });
}

function serverKey() {
  return String(process.env.PI_SECRET_KEY || '').replace(/[^\x20-\x7E]/g, '').trim();
}

async function callPi(pathname, payload) {
  const r = await fetch('https://api.minepi.com' + pathname, {
    method: 'POST',
    headers: { Authorization: 'Key ' + serverKey(), 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {})
  });
  const text = await r.text();
  let json;
  try { json = JSON.parse(text); } catch (e) { json = { raw: text.slice(0, 300) }; }
  return { ok: r.ok, status: r.status, json: json };
}

async function handleApi(url, req, res) {
  if (req.method !== 'POST') return sendJSON(res, 405, { error: 'Method Not Allowed' });
  const body = await readBody(req);

  if (url === '/api/pi/signin') {
    // Real endpoint checks the token with Pi and records the pioneer in Vercel
    // Blob. There is no store on a laptop, so just answer ok and let the page
    // show the Pi username it already has from Pi.authenticate.
    console.log('[api] signin stub -> ok' + (body.accessToken ? ' (token received)' : ' (no token)'));
    return sendJSON(res, 200, { recorded: true, username: null, isNew: false, localDev: true });
  }

  if (url === '/api/pi/approve') {
    if (!body.paymentId) return sendJSON(res, 400, { error: 'Missing paymentId' });
    if (!serverKey()) {
      console.log('[api] approve stub (PI_SECRET_KEY not set) ->', body.paymentId);
      return sendJSON(res, 200, { approved: true, localDev: true, note: 'stubbed, Pi was not called' });
    }
    const out = await callPi('/v2/payments/' + encodeURIComponent(body.paymentId) + '/approve', {});
    return sendJSON(res, out.ok ? 200 : out.status, out.ok ? { approved: true, pi: out.json } : { error: out.json });
  }

  if (url === '/api/pi/complete') {
    if (!body.paymentId || !body.txid) return sendJSON(res, 400, { error: 'Missing paymentId or txid' });
    if (!serverKey()) {
      console.log('[api] complete stub (PI_SECRET_KEY not set) ->', body.paymentId);
      return sendJSON(res, 200, { completed: true, localDev: true, note: 'stubbed, Pi was not called' });
    }
    const out = await callPi('/v2/payments/' + encodeURIComponent(body.paymentId) + '/complete', { txid: body.txid });
    return sendJSON(res, out.ok ? 200 : out.status, out.ok ? { completed: true, pi: out.json } : { error: out.json });
  }

  return sendJSON(res, 404, { error: 'Not found (local dev server)' });
}

function sendFile(res, file) {
  fs.readFile(file, function (err, buf) {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store'
    });
    res.end(buf);
  });
}

const server = http.createServer(async function (req, res) {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);

  if (url.indexOf('/api/') === 0) {
    try {
      return await handleApi(url, req, res);
    } catch (e) {
      console.error('[api] error', e);
      return sendJSON(res, 500, { error: String((e && e.message) || e) });
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJSON(res, 405, { error: 'Method Not Allowed' });
  }

  if (url === '/' || url === '/index.html') {
    const html = sandboxHtml();
    if (html === null) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('index.html changed: the "' + SANDBOX_OFF + '" line was not found, so sandbox stays off. See the terminal.');
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(html);
  }

  let file = path.resolve(ROOT, url.replace(/^\/+/, ''));
  if (file !== ROOT && file.indexOf(ROOT + path.sep) !== 0) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  } catch (e) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }
  if (file === INDEX) {
    const html = sandboxHtml();
    if (html !== null) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(html);
    }
  }
  sendFile(res, file);
});

server.on('error', function (err) {
  if (err && err.code === 'EADDRINUSE') {
    console.error('');
    console.error('  Port ' + PORT + ' is already in use.');
    console.error('  Close the other window running the server, then start again.');
    console.error('  Or use another port:  set PORT=3001  (Windows)  /  PORT=3001 node server.js');
    console.error('');
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, function () {
  const ok = sandboxHtml() !== null;
  console.log('');
  console.log('  elwansh - local sandbox server');
  console.log('  folder   ' + ROOT);
  console.log('  url      http://localhost:' + PORT);
  console.log('  sandbox  ' + (ok ? 'ON  (Pi.init sandbox: true)' : 'NOT APPLIED'));
  console.log('  api      /api/pi/signin, /api/pi/approve, /api/pi/complete  (local stubs)');
  console.log('');
  if (!ok) {
    console.error('  ERROR: the line "' + SANDBOX_OFF + '" was not found in index.html.');
    console.error('  The page will load with sandbox off. Tell whoever sent you this folder.');
    console.error('');
  }
  console.log('  Leave this window open while you test the sandbox.');
  console.log('  Stop it with Ctrl+C.');
  console.log('');
  if (OPEN_BROWSER) openBrowser('http://localhost:' + PORT);
});

function openBrowser(u) {
  try {
    if (process.platform === 'win32') execFile('cmd', ['/c', 'start', '', u], function () {});
    else if (process.platform === 'darwin') execFile('open', [u], function () {});
    else execFile('xdg-open', [u], function () {});
  } catch (e) { /* opening a browser is a convenience, never fatal */ }
}
