import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const pkg = JSON.parse(await read('package.json'));
const plugin = JSON.parse(await read('claude-plugin/.claude-plugin/plugin.json'));
const { args, env } = plugin.mcpServers['rest-api'];

test('the plugin starts the npm version of this release', () => {
  assert.equal(plugin.version, pkg.version);
  assert.equal(args.at(-1), `${pkg.name}@${pkg.version}`);
});

test('the plugin only uses declared options and variables the server reads', async () => {
  const source = await read('src/index.ts');
  const used = Object.values(env).map((value) => value.match(/^\$\{user_config\.(\w+)\}$/)?.[1]);
  assert.deepEqual(used.sort(), Object.keys(plugin.userConfig).sort());
  for (const name of Object.keys(env)) assert.ok(source.includes(`process.env.${name}`), name);
});
