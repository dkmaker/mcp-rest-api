import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const serverPath = fileURLToPath(new URL('../build/index.js', import.meta.url));
const AUTH = {
  bearer: [{ AUTH_BEARER: 'fake' }, 'authorization'],
  basic: [{ AUTH_BASIC_USERNAME: 'u', AUTH_BASIC_PASSWORD: 'p' }, 'authorization'],
  apikey: [{ AUTH_APIKEY_HEADER_NAME: 'X-API-Key', AUTH_APIKEY_VALUE: 'fake' }, 'x-api-key'],
};

let base, other, baseUrl, otherUrl;
let baseHits = [], otherHits = [];

const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1', () => resolve(server));
});

before(async () => {
  other = await listen((req, res) => { otherHits.push(req); res.end('{}'); });
  otherUrl = `http://127.0.0.1:${other.address().port}`;
  base = await listen((req, res) => {
    baseHits.push(req);
    const location = { '/leave': `${otherUrl}/landed`, '/stay': '/landed' }[req.url];
    if (location) res.writeHead(302, { location });
    res.end('{}');
  });
  baseUrl = `http://127.0.0.1:${base.address().port}`;
});

after(() => { base.close(); other.close(); });

async function withClient(env, fn) {
  baseHits = [];
  otherHits = [];
  const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities: {} });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: { REST_BASE_URL: baseUrl, 'HEADER_X-Secret': 'fake', ...env },
    stderr: 'ignore',
  }));
  try {
    await fn(client);
  } finally {
    await client.close();
  }
}

const call = async (client, args) => {
  const result = await client.callTool({ name: 'test_request', arguments: { method: 'GET', ...args } });
  return JSON.parse(result.content[0].text);
};

for (const [name, [env, header]] of Object.entries(AUTH)) {
  test(`${name}: credentials stay on the base origin`, async () => {
    await withClient({ ...env, REST_ALLOWED_HOSTS: otherUrl }, async (client) => {
      const own = await call(client, { endpoint: '/x', host: `${baseUrl}/v1/` });
      assert.equal(baseHits[0].url, '/v1/x');
      assert.ok(baseHits[0].headers[header]);
      assert.equal(baseHits[0].headers['x-secret'], 'fake');
      assert.equal(own.request.authMethod, name);

      const foreign = await call(client, { endpoint: '/x', host: otherUrl, headers: { 'X-Mine': '1' } });
      assert.equal(otherHits[0].url, '/x');
      assert.equal(otherHits[0].headers[header], undefined);
      assert.equal(otherHits[0].headers['x-secret'], undefined);
      assert.equal(otherHits[0].headers['x-mine'], '1');
      assert.equal(foreign.request.authMethod, 'none');
    });
  });

  test(`${name}: credentials are dropped when a redirect leaves the base origin`, async () => {
    await withClient(env, async (client) => {
      await call(client, { endpoint: '/leave' });
      assert.equal(otherHits.length, 1);
      assert.equal(otherHits[0].headers[header], undefined);
      assert.equal(otherHits[0].headers['x-secret'], undefined);

      await call(client, { endpoint: '/stay' });
      const landed = baseHits.at(-1);
      assert.equal(landed.url, '/landed');
      assert.ok(landed.headers[header]);
      assert.equal(landed.headers['x-secret'], 'fake');
    });
  });
}

test('credentials in REST_BASE_URL are dropped when a redirect leaves the base origin', async () => {
  await withClient({ REST_BASE_URL: baseUrl.replace('//', '//u:p@') }, async (client) => {
    await call(client, { endpoint: '/leave' });
    assert.ok(baseHits[0].headers.authorization);
    assert.equal(otherHits.length, 1);
    assert.equal(otherHits[0].headers.authorization, undefined);
  });
});

test('hosts that are not allowed are refused', async () => {
  await withClient({}, async (client) => {
    await assert.rejects(call(client, { endpoint: '/x', host: otherUrl }), /Host not allowed/);
    assert.equal(otherHits.length, 0);
  });
});

test('host is part of the input schema', async () => {
  await withClient({}, async (client) => {
    const { tools } = await client.listTools();
    assert.ok(tools[0].inputSchema.properties.host);
  });
});

test('only the listed resources can be read', async () => {
  await withClient({}, async (client) => {
    const { resources } = await client.listResources();
    assert.equal(resources.length, 3);
    for (const { uri } of resources) {
      assert.ok((await client.readResource({ uri })).contents[0].text);
    }
    const prefix = resources[0].uri.split('://')[0];
    await assert.rejects(client.readResource({ uri: `${prefix}://../../README` }), /Resource not found/);
  });
});
