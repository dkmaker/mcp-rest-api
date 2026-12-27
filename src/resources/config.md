# REST API Tester Configuration

This document describes all available configuration options for the REST API testing tool.

## Core Configuration

### REST_BASE_URL (Required)
- Description: The base URL that all endpoint paths will be resolved against
- Example: `http://localhost:3000` or `https://api.example.com`
- Usage: All endpoint paths will be appended to this URL. For example, if REST_BASE_URL is `http://localhost:3000` and you use the endpoint `/api/users`, the full URL will be `http://localhost:3000/api/users`

### REST_ALLOWED_HOSTS (Optional)
- Description: Comma-separated list of extra origins that the `host` argument may use
- Default: empty (only the origin of `REST_BASE_URL` is allowed)
- Example: `https://staging.example.com,http://localhost:3001`
- Usage: Only the origin (protocol, host and port) is compared; paths are ignored. Requests to any other origin are refused
- Security: Configured authentication and custom headers are only sent to the origin of `REST_BASE_URL`, never to these hosts. They are also removed when a redirect leaves that origin (except an http to https upgrade on the same host with default ports)

### REST_RESPONSE_SIZE_LIMIT (Optional)
- Description: Maximum size in bytes for response data
- Default: 10000 (10KB)
- Example: `50000` for 50KB limit
- Usage: Helps prevent memory issues with large responses. If a response exceeds this size, it will be truncated and a warning message will be included

### REST_ENABLE_SSL_VERIFY (Optional)
- Description: Controls SSL certificate verification
- Default: `true`
- Values: Set to `false` to disable SSL verification for self-signed certificates
- Usage: Disable when testing APIs with self-signed certificates in development environments

## Custom Headers Configuration

### Custom Headers (Optional)
- Description: Add custom headers to all requests using environment variables
- Pattern: `HEADER_<HeaderName>=<Value>` (prefix is case-insensitive)
- Examples:
  ```bash
  HEADER_X-API-Version=2.0
  header_Custom-Client=my-client
  HeAdEr_Accept=application/json
  ```
- Usage: Headers are added to all requests. The header name after `HEADER_` preserves its exact case
- Limitation: On Debian and Ubuntu, `HEADER_*` variables with a hyphen in the name do not reach the server when it is started with `npx`, because the `dash` shell removes them. Use `REST_HEADERS` instead

### REST_HEADERS (Optional)
- Description: Custom headers as one JSON object with string values
- Example: `REST_HEADERS={"X-API-Version":"2.0","Custom-Client":"my-client"}`
- Usage: Works like `HEADER_*` and can be used together with it. If both set the same header, `REST_HEADERS` is used. The server does not start if the value is invalid
- Priority: Per-request headers > Authentication headers > Custom global headers

## Authentication Configuration

The tool supports four authentication methods. Configure one based on your API's requirements.

### Basic Authentication
- AUTH_BASIC_USERNAME: Username for Basic Auth
- AUTH_BASIC_PASSWORD: Password for Basic Auth
- Usage: When both are set, requests will include Basic Auth header

### Bearer Token
- AUTH_BEARER: Bearer token value
- Usage: When set, requests will include `Authorization: Bearer <token>` header

### API Key
- AUTH_APIKEY_HEADER_NAME: Name of the header for API key
- AUTH_APIKEY_VALUE: Value of the API key
- Example:
  ```
  AUTH_APIKEY_HEADER_NAME=X-API-Key
  AUTH_APIKEY_VALUE=your-api-key-here
  ```
- Usage: When both are set, requests will include the specified header with the API key

### Token Module
- AUTH_TOKEN_MODULE: Path to a local JavaScript module that default-exports a function returning a bearer token. Use an absolute path; a relative path is resolved from the directory the server is started in
- Usage: For APIs where tokens expire. Only used when no other authentication method is configured
- The function is called with `{ axios, env }` and returns a token string, or a promise of one:
  - `axios`: Axios instance with REST_BASE_URL as base URL and the configured SSL setting. It does not reject on HTTP error codes, so check `status` yourself
  - `env`: The environment variables of the server
- Example (`/path/to/get-token.mjs`):
  ```js
  export default async function getToken({ axios, env }) {
    const response = await axios.post('/auth/login', {
      email: env.LOGIN_EMAIL,
      password: env.LOGIN_PASSWORD
    });
    if (response.status !== 200) throw new Error(`Login failed with status ${response.status}`);
    return response.data.token;
  }
  ```
- Renewal: The token is reused between requests. A JWT is renewed 60 seconds before its `exp` time. If the API answers 401 to a reused token, a new token is fetched and the request is sent once more. A request other than GET is not sent again if it was redirected
- Changes: Restart the server after you edit the module
- Errors: If no token is received within 30 seconds, or the function fails, the request is not sent. The cause is written to the server log and not to the model
- Security: The module runs with the same access as the server, so only use code you trust. Do not write to stdout (`console.log`), because the MCP connection uses it; use `console.error` instead

## Configuration Examples

### Local Development
```bash
REST_BASE_URL=http://localhost:3000
REST_ENABLE_SSL_VERIFY=false
REST_RESPONSE_SIZE_LIMIT=50000
```

### Production API with Bearer Token
```bash
REST_BASE_URL=https://api.example.com
AUTH_BEARER=your-bearer-token
```

### API with Basic Auth
```bash
REST_BASE_URL=https://api.example.com
AUTH_BASIC_USERNAME=admin
AUTH_BASIC_PASSWORD=secret
```

### API with API Key
```bash
REST_BASE_URL=https://api.example.com
AUTH_APIKEY_HEADER_NAME=X-API-Key
AUTH_APIKEY_VALUE=your-api-key
```

### API with Custom Headers
```bash
REST_BASE_URL=https://api.example.com
HEADER_X-API-Version=2.0
HEADER_Custom-Client=my-client
HEADER_Accept=application/json
```

## Changing Configuration

Configuration can be updated by:
1. Setting environment variables before starting the server
2. Modifying the MCP server configuration file
3. Using environment variable commands in your terminal

Remember to restart the server after changing configuration for the changes to take effect.
