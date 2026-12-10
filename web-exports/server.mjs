import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dataDir = resolve(process.env.AIRZK_WEB_DATA_DIR || 'data');
mkdirSync(dataDir, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(join(dataDir, 'web.sqlite'));
db.exec(`
  CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, collection TEXT NOT NULL,
    request_key TEXT NOT NULL, value TEXT NOT NULL,
    UNIQUE (owner, collection, request_key)
  )
`);
const list = db.prepare('SELECT id, value FROM records WHERE owner = ? AND collection = ? ORDER BY rowid DESC LIMIT 100');
const find = db.prepare('SELECT id FROM records WHERE owner = ? AND collection = ? AND request_key = ?');
const insert = db.prepare('INSERT INTO records VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING');
const replace = db.prepare('UPDATE records SET value = ? WHERE owner = ? AND collection = ? AND id = ?');

function json(response, status, payload) {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  response.end(JSON.stringify(payload));
}

function session(request, response) {
  const existing = request.headers.cookie?.match(/(?:^|;\s*)airzk_session=([a-f0-9-]{36})(?:;|$)/)?.[1];
  const owner = existing || randomUUID();
  if (!existing) response.setHeader('set-cookie', `airzk_session=${owner}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
  return owner;
}

async function actions(request, response, collection) {
  if (!request.headers['content-type']?.startsWith('application/json')) {
    return json(response, 415, { error: 'Send JSON' });
  }
  const origin = request.headers.origin;
  if (origin && origin !== `http://${request.headers.host}` && origin !== `https://${request.headers.host}`) {
    return json(response, 403, { error: 'Cross-origin requests are disabled' });
  }
  let body = '';
  for await (const chunk of request.setEncoding('utf8')) {
    body += chunk;
    if (Buffer.byteLength(body) > 16_384) return json(response, 413, { error: 'Request too large' });
  }
  let payload;
  try { payload = JSON.parse(body); }
  catch { return json(response, 400, { error: 'Invalid JSON' }); }
  const { action, args } = payload || {};
  if (args?.collection !== collection) return json(response, 400, { error: 'Unknown collection' });
  const owner = session(request, response);
  if (action === 'records.list') {
    const records = list.all(owner, collection).map(row => ({ id: row.id, value: JSON.parse(row.value) }));
    return json(response, 200, { data: { records } });
  }
  if (!args.value || typeof args.value !== 'object' || Array.isArray(args.value)) {
    return json(response, 400, { error: 'A record object is required' });
  }
  if (action === 'records.create' && typeof args.idempotency_key === 'string' && args.idempotency_key.length <= 128) {
    insert.run(randomUUID(), owner, collection, args.idempotency_key, JSON.stringify(args.value));
    const { id } = find.get(owner, collection, args.idempotency_key);
    return json(response, 200, { data: { id } });
  }
  if (action === 'records.replace' && collection === 'airzk_settings' && typeof args.id === 'string') {
    const result = replace.run(JSON.stringify(args.value), owner, collection, args.id);
    return result.changes
      ? json(response, 200, { data: { id: args.id } })
      : json(response, 404, { error: 'Record not found' });
  }
  return json(response, 400, { error: 'Unsupported action' });
}

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/app.css', ['app.css', 'text/css']],
  ['/terminal/', ['terminal/index.html', 'text/html']],
  ['/terminal/app.js', ['terminal/app.js', 'text/javascript']],
  ['/terminal/app.css', ['terminal/app.css', 'text/css']],
]);
const collections = new Map([['/actions', 'contact_messages'], ['/terminal/actions', 'airzk_settings']]);
const dist = new URL('./dist/', import.meta.url);

createServer(async (request, response) => {
  try {
    const { pathname } = new URL(request.url, 'http://localhost');
    if (request.method === 'POST' && collections.has(pathname)) {
      return await actions(request, response, collections.get(pathname));
    }
    if (request.method === 'GET' && pathname === '/terminal') {
      response.writeHead(308, { location: '/terminal/' }).end();
      return;
    }
    const asset = request.method === 'GET' && assets.get(pathname);
    if (!asset) return json(response, 404, { error: 'Page not found' });
    const bytes = await readFile(new URL(asset[0], dist));
    if (asset[1] === 'text/html') {
      session(request, response);
      response.setHeader('cache-control', 'no-store');
    }
    response.writeHead(200, { 'content-type': `${asset[1]}; charset=utf-8`, 'x-content-type-options': 'nosniff' });
    response.end(bytes);
  } catch {
    if (!response.headersSent) json(response, 500, { error: 'Request failed' });
    else response.end();
  }
}).listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1');
