# REST API Tester plugin for Claude Code

Adds the [dkmaker-mcp-rest-api](https://github.com/dkmaker/mcp-rest-api) MCP server to Claude Code, so Claude can call and test your REST API. Requires Node.js 18 or later.

## Install

In Claude Code:

```
/plugin marketplace add dkmaker/my-claude-plugins
/plugin install mcp-rest-api@my-claude-plugins
```

Claude Code asks for the base URL and the optional settings. Tokens and passwords are saved in Claude Code's credential store, not in `settings.json`. Use only one authentication method.

The settings apply to all your projects. To change them later:

```
/plugin configure mcp-rest-api@my-claude-plugins
```

Then ask Claude, for example: "Test the GET /users endpoint".

## Custom headers

To send extra headers with every request, add them to `env` in `~/.claude/settings.json` and restart Claude Code:

```json
{
  "env": {
    "HEADER_X-API-Version": "2.0"
  }
}
```

Do not put secrets here, because this file is plain text.

On Debian and Ubuntu, headers with a hyphen in the name do not reach the server this way, because `npx` starts it through `dash`, which removes such variables. Install the package globally there and add the server without the plugin:

```bash
npm install -g dkmaker-mcp-rest-api
claude mcp add rest-api --env REST_BASE_URL=http://localhost:3000 --env HEADER_X-API-Version=2.0 -- dkmaker-mcp-rest-api
```

## Tokens that expire

Set "Token module" to a local JavaScript file that returns a token. See [the configuration guide](https://github.com/dkmaker/mcp-rest-api/blob/main/src/resources/config.md#token-module).

## Troubleshooting

- The server is not listed in `/mcp`: the base URL is not set. Run the configure command above.
- The server fails to start: the base URL must begin with `http://` or `https://`.
- To allow the tool without a prompt, use the permission rule `mcp__plugin_mcp-rest-api_rest-api__test_request`. This also allows requests that change data.
- To get a new version, run `/plugin marketplace update my-claude-plugins` and then `claude plugin update mcp-rest-api@my-claude-plugins` in your shell.
