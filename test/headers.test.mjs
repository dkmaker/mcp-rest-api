import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const serverPath = fileURLToPath(new URL('../build/index.js', import.meta.url));

async function request(env, otherHost = false) {
  let received;
  const api = http.createServer((req, res) => { received = req.headers; res.end('{}'); });
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${api.address().port}`;
  const client = new Client({ name: 'test', version: '1.0.0' }, { capabilities: {} });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: [serverPath],
      env: { REST_BASE_URL: otherHost ? 'http://127.0.0.1:1' : url, REST_ALLOWED_HOSTS: url, ...env },
      stderr: 'ignore',
    }));
    const result = await client.callTool({
      name: 'test_request',
      arguments: { method: 'GET', endpoint: '/x', ...(otherHost && { host: url }) },
    });
    return { received, output: result.content[0].text };
  } finally {
    await client.close();
    api.close();
  }
}

test('REST_HEADERS are sent, hidden from the model and combined with HEADER_*', async () => {
  const { received, output } = await request({
    REST_HEADERS: '{"X-API-Version":"2.0","X-Secret":"fake-secret"}',
    HEADER_XOther: '1',
    'HEADER_x-api-version': '1.0',
  });
  assert.equal(received['x-api-version'], '2.0');
  assert.equal(received['x-secret'], 'fake-secret');
  assert.equal(received.xother, '1');
  assert.ok(!output.includes('fake-secret'));
});

test('REST_HEADERS are not sent to other hosts', async () => {
  const { received } = await request({ REST_HEADERS: '{"X-Secret":"fake"}' }, true);
  assert.equal(received['x-secret'], undefined);
});

test('an empty REST_HEADERS is ignored', async () => {
  assert.ok((await request({ REST_HEADERS: '' })).received);
});

for (const value of ['fake-secret', '["fake-secret"]', '{"X-A":{"b":"fake-secret"}}', '{"X A":"fake-secret"}', '{"Authorization: fake-secret":""}', '{"X-A":"fake-secret\\n"}']) {
  test(`the server does not start with REST_HEADERS=${value}`, () => {
    const { status, stderr } = spawnSync(process.execPath, [serverPath], {
      env: { REST_BASE_URL: 'http://localhost', REST_HEADERS: value },
      encoding: 'utf8',
      input: '',
    });
    assert.equal(status, 1);
    assert.match(stderr, /REST_HEADERS/);
    assert.ok(!stderr.includes('fake-secret'));
  });
}
