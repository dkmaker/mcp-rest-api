import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { TokenProvider } from '../build/token-provider.js';

const serverPath = fileURLToPath(new URL('../build/index.js', import.meta.url));
const jwt = (secondsLeft, id) => [
  'e30',
  Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + secondsLeft, id })).toString('base64url'),
  'signature',
].join('.');

let dir, api, other, apiUrl, otherUrl;
let logins, requests, otherRequests, otherStatus, issueToken, accepts;

const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1', () => resolve(server));
});

const writeModule = async (name, source) => {
  const file = path.join(dir, name);
  await writeFile(file, source);
  return file;
};

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'token-module-'));
  other = await listen((req, res) => {
    otherRequests.push(req.headers.authorization);
    res.statusCode = otherStatus;
    res.end('{}');
  });
  otherUrl = `http://127.0.0.1:${other.address().port}`;
  api = await listen((req, res) => {
    if (req.url === '/login') {
      const token = issueToken(++logins);
      res.statusCode = token ? 200 : 403;
      return res.end(JSON.stringify({ token }));
    }
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const token = req.headers.authorization?.replace('Bearer ', '');
      requests.push({ token, body, method: req.method, url: req.url });
      if (req.url === '/leave') res.writeHead(302, { location: otherUrl });
      else if (req.url === '/created') res.writeHead(303, { location: '/result' });
      else if (!accepts(token)) res.statusCode = 401;
      res.end('{}');
    });
  });
  apiUrl = `http://127.0.0.1:${api.address().port}`;
});

after(async () => {
  api.close();
  other.close();
  await rm(dir, { recursive: true });
});

beforeEach(() => {
  logins = 0;
  requests = [];
  otherRequests = [];
  otherStatus = 200;
  issueToken = (n) => `token-${n}`;
  accepts = () => true;
});

const LOGIN = `export default async ({ axios, env }) => {
  const response = await axios.post('/login');
  if (response.status !== 200) throw new Error('login failed for ' + env.LOGIN_PASSWORD);
  return response.data.token;
};`;

async function withClient(fn, { source = LOGIN, env = {} } = {}) {
  const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities: {} });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: {
      REST_BASE_URL: apiUrl,
      AUTH_TOKEN_MODULE: await writeModule(`module-${Math.random()}.mjs`, source),
      LOGIN_PASSWORD: 'fake-password',
      ...env,
    },
    stderr: 'pipe',
  });
  let log = '';
  transport.stderr.on('data', (chunk) => { log += chunk; });
  await client.connect(transport);
  const call = async (args = {}) => {
    const result = await client.callTool({
      name: 'test_request',
      arguments: { method: 'GET', endpoint: '/x', ...args },
    });
    return JSON.parse(result.content[0].text);
  };
  try {
    await fn(call, () => log);
  } finally {
    await client.close();
  }
}

const sentTokens = () => requests.map(({ token }) => token);

test('a token is fetched once, reused and hidden from the model', async () => {
  await withClient(async (call) => {
    const results = await Promise.all([call(), call()]);
    results.push(await call());
    assert.equal(logins, 1);
    assert.deepEqual(sentTokens(), ['token-1', 'token-1', 'token-1']);
    assert.equal(results[0].request.authMethod, 'token-module');
    assert.ok(!JSON.stringify(results).includes('token-1'));
  });
});

test('a rejected cached token is renewed and the request is sent again with its body', async () => {
  await withClient(async (call) => {
    await call();
    accepts = (token) => token === 'token-2';
    const result = await call({ method: 'POST', body: { a: 1 } });
    assert.equal(result.response.statusCode, 200);
    assert.deepEqual(sentTokens(), ['token-1', 'token-1', 'token-2']);
    assert.deepEqual(requests.slice(1).map(({ body }) => body), ['{"a":1}', '{"a":1}']);
  });
});

test('a rejected new token is not retried', async () => {
  accepts = () => false;
  await withClient(async (call) => {
    assert.equal((await call()).response.statusCode, 401);
    assert.equal(logins, 1);
    assert.equal(requests.length, 1);
    await call();
    assert.equal(logins, 2);
    assert.equal(requests.length, 2);
  });
});

test('a redirected write is not sent again after a 401', async () => {
  await withClient(async (call) => {
    await call();
    accepts = () => false;
    assert.equal((await call({ method: 'POST', endpoint: '/created' })).response.statusCode, 401);
    assert.equal(requests.filter(({ method }) => method === 'POST').length, 1);
    assert.equal(logins, 1);
  });
});

test('a redirected GET is sent again after a 401', async () => {
  await withClient(async (call) => {
    await call();
    accepts = (token) => token === 'token-2';
    assert.equal((await call({ endpoint: '/created' })).response.statusCode, 200);
  });
});

test('a 401 from another origin does not renew the token', async () => {
  otherStatus = 401;
  await withClient(async (call) => {
    await call();
    await call({ method: 'POST', endpoint: '/leave' });
    await call();
    assert.equal(logins, 1);
    assert.equal(requests.length, 3);
  });
});

test('concurrent requests with a rejected token share one renewal', async () => {
  await withClient(async (call) => {
    await call();
    accepts = (token) => token === 'token-2';
    const results = await Promise.all([call(), call()]);
    assert.deepEqual(results.map(({ response }) => response.statusCode), [200, 200]);
    assert.equal(logins, 2);
  });
});

test('the module cannot change the axios instance of the server', async () => {
  const source = `export default ({ axios }) => {
    axios.defaults.headers.common['X-Leak'] = 'fake';
    axios.defaults.headers.common.Authorization = 'Bearer leaked';
    axios.interceptors.request.use(() => { throw new Error('interceptor'); });
    return 'token';
  };`;
  await withClient(async (call) => {
    await call();
    await call({ host: otherUrl });
    assert.deepEqual(otherRequests, [undefined]);
  }, { source, env: { REST_ALLOWED_HOSTS: otherUrl } });
});

test('a JWT is renewed shortly before it expires', async () => {
  issueToken = (n) => jwt(n === 1 ? 30 : 3600, n);
  await withClient(async (call) => {
    await call();
    await call();
    await call();
    assert.equal(logins, 2);
  });
});

test('a failing login does not stop the server or reach the model', async () => {
  issueToken = () => undefined;
  await withClient(async (call, log) => {
    await assert.rejects(Promise.all([call(), call()]), (error) => {
      assert.match(error.message, /Could not get a token/);
      assert.ok(!error.message.includes('fake-password'));
      return true;
    });
    assert.equal(requests.length, 0);
    assert.match(log(), /login failed/);

    issueToken = (n) => `token-${n}`;
    assert.equal((await call()).response.statusCode, 200);
  });
});

for (const [name, source] of Object.entries({
  'no function': 'export default 1;',
  'no token': 'export default () => undefined;',
  'an invalid token': "export default () => 'a\\nb';",
})) {
  test(`a module with ${name} is refused`, async () => {
    await withClient(async (call) => {
      await assert.rejects(call(), /Could not get a token/);
      assert.equal(requests.length, 0);
    }, { source });
  });
}

test('the token stays on the base origin', async () => {
  await withClient(async (call) => {
    const result = await call({ host: otherUrl });
    assert.equal(result.request.authMethod, 'none');
    assert.equal(logins, 0);
    await call({ endpoint: '/leave' });
    assert.deepEqual(otherRequests, [undefined, undefined]);
  }, { env: { REST_ALLOWED_HOSTS: otherUrl } });
});

test('other authentication methods take priority', async () => {
  await withClient(async (call) => {
    assert.equal((await call()).request.authMethod, 'bearer');
    assert.equal(logins, 0);
    assert.deepEqual(sentTokens(), ['static']);
  }, { env: { AUTH_BEARER: 'static' } });
});

test('a module that never answers times out', async () => {
  const provider = new TokenProvider(await writeModule('hang.mjs', 'export default () => new Promise(() => {});'), 50);
  await assert.rejects(provider.getToken({ env: {} }), /No token received/);
});
