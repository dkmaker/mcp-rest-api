#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import axios, { AxiosInstance, AxiosRequestConfig, Method } from 'axios';
import { validateHeaderName, validateHeaderValue } from 'http';
import { TokenProvider } from './token-provider.js';
import { VERSION, SERVER_NAME } from './version.js';

if (!process.env.REST_BASE_URL) {
  throw new Error('REST_BASE_URL environment variable is required');
}

// Default response size limit: 10KB (10000 bytes)
const RESPONSE_SIZE_LIMIT = process.env.REST_RESPONSE_SIZE_LIMIT 
  ? parseInt(process.env.REST_RESPONSE_SIZE_LIMIT, 10)
  : 10000;

if (isNaN(RESPONSE_SIZE_LIMIT) || RESPONSE_SIZE_LIMIT <= 0) {
  throw new Error('REST_RESPONSE_SIZE_LIMIT must be a positive number');
}
const AUTH_BASIC_USERNAME = process.env.AUTH_BASIC_USERNAME;
const AUTH_BASIC_PASSWORD = process.env.AUTH_BASIC_PASSWORD;
const AUTH_BEARER = process.env.AUTH_BEARER;
const AUTH_APIKEY_HEADER_NAME = process.env.AUTH_APIKEY_HEADER_NAME;
const AUTH_APIKEY_VALUE = process.env.AUTH_APIKEY_VALUE;
const AUTH_TOKEN_MODULE = process.env.AUTH_TOKEN_MODULE;
const REST_ENABLE_SSL_VERIFY = process.env.REST_ENABLE_SSL_VERIFY !== 'false';

const parseHttpUrl = (value: string, variable: string): URL => {
  let url: URL | undefined;
  try {
    url = new URL(value);
  } catch {
    // Reported below
  }
  if (!url || !/^https?:$/.test(url.protocol)) {
    throw new Error(`${variable} must contain valid http:// or https:// URLs`);
  }
  return url;
};

const BASE_URL = parseHttpUrl(process.env.REST_BASE_URL, 'REST_BASE_URL');

// Origins the 'host' argument may use in addition to the origin of REST_BASE_URL.
// Configured credentials and custom headers are never sent to these.
const ALLOWED_ORIGINS = new Set(
  (process.env.REST_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => parseHttpUrl(entry, 'REST_ALLOWED_HOSTS').origin)
);

// Headers from REST_HEADERS. Errors give the position and not the content, because
// it can be a secret.
const parseHeaders = (json: string | undefined): Record<string, string> => {
  if (!json?.trim()) return {};
  let headers: unknown;
  try {
    headers = JSON.parse(json);
  } catch {
    // Reported below
  }
  if (typeof headers !== 'object' || headers === null || Array.isArray(headers)) {
    throw new Error('REST_HEADERS must be a JSON object, for example {"X-API-Version":"2.0"}');
  }
  for (const [index, [name, value]] of Object.entries(headers).entries()) {
    try {
      if (typeof value !== 'string') throw new Error();
      validateHeaderName(name);
      validateHeaderValue(name, value);
    } catch {
      throw new Error(`Header number ${index + 1} in REST_HEADERS has an invalid name or value. Values must be strings`);
    }
  }
  return headers as Record<string, string>;
};

const REST_HEADERS = parseHeaders(process.env.REST_HEADERS);

const RESOURCE_NAMES = new Set(['examples', 'response-format', 'config']);

interface EndpointArgs {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  endpoint: string;
  body?: any;
  headers?: Record<string, string>;
  host?: string;
}

interface ValidationResult {
  isError: boolean;
  messages: string[];
  truncated?: {
    originalSize: number;
    returnedSize: number;
    truncationPoint: number;
    sizeLimit: number;
  };
}

// Function to sanitize headers by removing sensitive values and non-approved headers
const sanitizeHeaders = (
  headers: Record<string, any>,
  isFromOptionalParams: boolean = false
): Record<string, any> => {
  const sanitized: Record<string, any> = {};
  
  for (const [key, value] of Object.entries(headers)) {
    const lowerKey = key.toLowerCase();
    
    // Always include headers from optional parameters
    if (isFromOptionalParams) {
      sanitized[key] = value;
      continue;
    }
    
    // Handle authentication headers
    if (
      lowerKey === 'authorization' ||
      (AUTH_APIKEY_HEADER_NAME && lowerKey === AUTH_APIKEY_HEADER_NAME.toLowerCase())
    ) {
      sanitized[key] = '[REDACTED]';
      continue;
    }
    
    // For headers from config/env
    const customHeaders = getCustomHeaders();
    if (key in customHeaders) {
      // Show value only for headers that are in the approved list
      const safeHeaders = new Set([
        'accept',
        'accept-language',
        'content-type',
        'user-agent',
        'cache-control',
        'if-match',
        'if-none-match',
        'if-modified-since',
        'if-unmodified-since'
      ]);
      const lowerKey = key.toLowerCase();
      sanitized[key] = safeHeaders.has(lowerKey) ? value : '[REDACTED]';
    }
  }
  
  return sanitized;
};

interface ResponseObject {
  request: {
    url: string;
    method: string;
    headers: Record<string, string | undefined>;
    body: any;
    authMethod: string;
  };
  response: {
    statusCode: number;
    statusText: string;
    timing: string;
    headers: Record<string, any>;
    body: any;
  };
  validation: ValidationResult;
}

const normalizeBaseUrl = (url: string): string => url.replace(/\/+$/, '');

const isValidEndpointArgs = (args: any): args is EndpointArgs => {
  if (typeof args !== 'object' || args === null) return false;
  if (!['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].includes(args.method)) return false;
  if (typeof args.endpoint !== 'string') return false;
  if (args.headers !== undefined && (typeof args.headers !== 'object' || args.headers === null)) return false;
  
  // Check if endpoint contains a full URL
  const urlPattern = /^(https?:\/\/|www\.)/i;
  if (urlPattern.test(args.endpoint)) {
    throw new McpError(
      ErrorCode.InvalidParams,
      `Invalid endpoint format. Do not include full URLs. Instead of "${args.endpoint}", use just the path (e.g. "/api/users"). ` +
      `Your path will be resolved to: ${process.env.REST_BASE_URL}${args.endpoint.replace(/^\/+|\/+$/g, '')}. ` +
      `To test a different base URL, update the REST_BASE_URL environment variable.`
    );
  }
  // Validate .host if present
  if (args.host !== undefined) {
    try {
      const url = new URL(args.host);
      if (!/^https?:$/.test(url.protocol)) {
        throw new Error();
      }
      // Remove trailing slashes if present
      args.host = url.origin + url.pathname.replace(/\/+$/, '');
    } catch (e) {
      throw new McpError(ErrorCode.InvalidParams, `Invalid host format. The 'host' argument must be a valid URL starting with http:// or https://, e.g. "https://example.com" or "http://localhost:3001/api/v1". Received: "${args.host}"`);
    }
  }
  
  return true;
};

const hasBasicAuth = () => AUTH_BASIC_USERNAME && AUTH_BASIC_PASSWORD;
const hasBearerAuth = () => !!AUTH_BEARER;
const hasApiKeyAuth = () => AUTH_APIKEY_HEADER_NAME && AUTH_APIKEY_VALUE;

// Used only when no other authentication method is configured
const tokenProvider = AUTH_TOKEN_MODULE && !hasBasicAuth() && !hasBearerAuth() && !hasApiKeyAuth()
  ? new TokenProvider(AUTH_TOKEN_MODULE)
  : undefined;
if (AUTH_TOKEN_MODULE && !tokenProvider) {
  console.error('AUTH_TOKEN_MODULE is ignored because another authentication method is configured');
}

// Collect custom headers from environment variables
const getCustomHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {};
  const headerPrefix = /^header_/i;  // Case-insensitive match for 'header_'
  
  for (const [key, value] of Object.entries(process.env)) {
    if (headerPrefix.test(key) && value !== undefined) {
      // Extract header name after the prefix, preserving case
      const headerName = key.replace(headerPrefix, '');
      headers[headerName] = value;
    }
  }

  // REST_HEADERS replaces HEADER_* values with the same name, whatever the case
  const replaced = new Set(Object.keys(REST_HEADERS).map((name) => name.toLowerCase()));
  for (const name of Object.keys(headers)) {
    if (replaced.has(name.toLowerCase())) delete headers[name];
  }

  return { ...headers, ...REST_HEADERS };
};

// Names (lowercase) of all headers whose values come from the server configuration
const getConfiguredHeaderNames = (): Set<string> => {
  const names = Object.keys(getCustomHeaders());
  if (hasBasicAuth() || hasBearerAuth() || tokenProvider) names.push('Authorization');
  if (hasApiKeyAuth()) names.push(AUTH_APIKEY_HEADER_NAME as string);
  return new Set(names.map((name) => name.toLowerCase()));
};

// A redirect keeps the configured headers only on the base origin, or when the
// same host upgrades from http to https on the default ports.
const isTrustedRedirect = (href: unknown): boolean => {
  if (typeof href !== 'string') return false;
  try {
    const target = new URL(href);
    if (target.origin === BASE_URL.origin) return true;
    return BASE_URL.protocol === 'http:' && target.protocol === 'https:' &&
      BASE_URL.port === '' && target.port === '' &&
      target.hostname === BASE_URL.hostname;
  } catch {
    return false;
  }
};

const dropConfiguredHeadersOnRedirect = (options: Record<string, any>): void => {
  if (isTrustedRedirect(options.href)) return;
  delete options.auth; // Set by axios when REST_BASE_URL contains user:password@
  const configured = getConfiguredHeaderNames();
  for (const name of Object.keys(options.headers ?? {})) {
    if (configured.has(name.toLowerCase())) delete options.headers[name];
  }
};

class RestTester {
  private server!: Server;
  private axiosInstance!: AxiosInstance;

  constructor() {
    this.setupServer();
  }

  private async setupServer() {
    this.server = new Server(
      {
        name: SERVER_NAME,
        version: VERSION,
      },
      {
        capabilities: {
          tools: {},
          resources: {},
        },
      }
    );

    const https = await import('https');
    this.axiosInstance = axios.create({
      baseURL: normalizeBaseUrl(process.env.REST_BASE_URL!),
      validateStatus: () => true, // Allow any status code
      httpsAgent: REST_ENABLE_SSL_VERIFY ? undefined : new https.Agent({ // Disable SSL verification only when explicitly set to false
        rejectUnauthorized: false
      })
    });

    this.setupToolHandlers();
    this.setupResourceHandlers();
    
    this.server.onerror = (error) => console.error('[MCP Error]', error);
    process.on('SIGINT', async () => {
      await this.server.close();
      process.exit(0);
    });
  }

  private setupResourceHandlers() {
    this.server.setRequestHandler(ListResourcesRequestSchema, async () => ({
      resources: [
        {
          uri: `${SERVER_NAME}://examples`,
          name: 'REST API Usage Examples',
          description: 'Detailed examples of using the REST API testing tool',
          mimeType: 'text/markdown'
        },
        {
          uri: `${SERVER_NAME}://response-format`,
          name: 'Response Format Documentation',
          description: 'Documentation of the response format and structure',
          mimeType: 'text/markdown'
        },
        {
          uri: `${SERVER_NAME}://config`,
          name: 'Configuration Documentation',
          description: 'Documentation of all configuration options and how to use them',
          mimeType: 'text/markdown'
        }
      ]
    }));

    this.server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      const uriPattern = new RegExp(`^${SERVER_NAME}://(.+)$`);
      const match = request.params.uri.match(uriPattern);
      
      if (!match) {
        throw new McpError(
          ErrorCode.InvalidRequest,
          `Invalid resource URI format: ${request.params.uri}`
        );
      }

      const resource = match[1];
      if (!RESOURCE_NAMES.has(resource)) {
        throw new McpError(
          ErrorCode.InvalidRequest,
          `Resource not found: ${resource}`
        );
      }

      const fs = await import('fs');
      const path = await import('path');

      try {
        const url = await import('url');
        const __filename = url.fileURLToPath(import.meta.url);
        const __dirname = path.dirname(__filename);
        
        // In the built app, resources are in build/resources
        // In development, they're in src/resources
        const resourcePath = path.join(__dirname, 'resources', `${resource}.md`);
        const content = await fs.promises.readFile(resourcePath, 'utf8');

        return {
          contents: [{
            uri: request.params.uri,
            mimeType: 'text/markdown',
            text: content
          }]
        };
      } catch (error) {
        throw new McpError(
          ErrorCode.InvalidRequest,
          `Resource not found: ${resource}`
        );
      }
    });
  }

  private setupToolHandlers() {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'test_request',
          description: `Test a REST API endpoint and get detailed response information. Base URL: ${normalizeBaseUrl(process.env.REST_BASE_URL!)} | SSL Verification ${REST_ENABLE_SSL_VERIFY ? 'enabled' : 'disabled'} (see config resource for SSL settings) | Authentication: ${
  hasBasicAuth() ? 
    `Basic Auth with username: ${AUTH_BASIC_USERNAME}` :
  hasBearerAuth() ? 
    'Bearer token authentication configured' :
  hasApiKeyAuth() ? 
    `API Key using header: ${AUTH_APIKEY_HEADER_NAME}` :
  tokenProvider ?
    'Bearer token from AUTH_TOKEN_MODULE, renewed automatically' :
    'No authentication configured'
} | ${(() => {
  const customHeaders = getCustomHeaders();
  if (Object.keys(customHeaders).length === 0) {
    return 'No custom headers defined (see config resource for headers)';
  }
  
  // List of common headers that are safe to show values for
  const safeHeaders = new Set([
    'accept',
    'accept-language',
    'content-type',
    'user-agent',
    'cache-control',
    'if-match',
    'if-none-match',
    'if-modified-since',
    'if-unmodified-since'
  ]);
  
  const headerList = Object.entries(customHeaders).map(([name, value]) => {
    const lowerName = name.toLowerCase();
    return safeHeaders.has(lowerName) ? 
      `${name}(${value})` : 
      name;
  }).join(', ');
  
  return `Custom headers defined: ${headerList} (see config resource for headers)`;
})()} | The tool automatically: - Normalizes endpoints (adds leading slash, removes trailing slashes) - Handles authentication header injection - Applies custom headers from the server configuration - Accepts any HTTP status code as valid - Limits response size to ${RESPONSE_SIZE_LIMIT} bytes (see config resource for size limit settings) - Returns detailed response information including: * Full URL called * Status code and text * Response headers * Response body * Request details (method, headers, body) * Response timing * Validation messages | Error Handling: - Network errors are caught and returned with descriptive messages - Invalid status codes are still returned with full response details - Authentication errors include the attempted auth method | See the config resource for all configuration options, including header configuration.
`,
          inputSchema: {
            type: 'object',
            properties: {
              method: {
                type: 'string',
                enum: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
                description: 'HTTP method to use',
              },
              endpoint: {
                type: 'string',
                description: `Endpoint path (e.g. "/users"). Do not include full URLs - only the path. Example: "/api/users" will resolve to "${normalizeBaseUrl(process.env.REST_BASE_URL!)}/api/users"`,
              },
              host: {
                type: 'string',
                description: `Optional base URL that replaces ${normalizeBaseUrl(process.env.REST_BASE_URL!)} for this request. Allowed origins: ${[BASE_URL.origin, ...ALLOWED_ORIGINS].join(', ')}. Configured authentication and custom headers are only sent to ${BASE_URL.origin}.`,
              },
              body: {
                type: 'object',
                description: 'Optional request body for POST/PUT requests',
              },
              headers: {
                type: 'object',
                description: 'Optional request headers for one-time use. IMPORTANT: Do not use for sensitive data like API keys - those should be configured via environment variables. This parameter is intended for dynamic, non-sensitive headers that may be needed for specific requests.',
                additionalProperties: {
                  type: 'string'
                }
              }
            },
            required: ['method', 'endpoint'],
          },
        },
      ],
    }));

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      if (request.params.name !== 'test_request') {
        throw new McpError(
          ErrorCode.MethodNotFound,
          `Unknown tool: ${request.params.name}`
        );
      }

      if (!isValidEndpointArgs(request.params.arguments)) {
        throw new McpError(
          ErrorCode.InvalidParams,
          'Invalid test endpoint arguments'
        );
      }

      // Ensure endpoint starts with / and remove any trailing slashes
      const normalizedEndpoint = `/${request.params.arguments.endpoint.replace(/^\/+|\/+$/g, '')}`;
      
      const fullUrl = `${request.params.arguments.host || process.env.REST_BASE_URL}${normalizedEndpoint}`;
      const targetOrigin = new URL(fullUrl).origin;
      const isBaseOrigin = targetOrigin === BASE_URL.origin;
      if (!isBaseOrigin && !ALLOWED_ORIGINS.has(targetOrigin)) {
        throw new McpError(
          ErrorCode.InvalidParams,
          `Host not allowed: ${targetOrigin}. Only the origin of REST_BASE_URL and origins listed in the REST_ALLOWED_HOSTS environment variable can be used.`
        );
      }

      let redirected = false;
      let leftBaseOrigin = false;

      // Initialize request config
      const config: AxiosRequestConfig = {
          method: request.params.arguments.method as Method,
          url: fullUrl,
          headers: {},
          beforeRedirect: (options) => {
            redirected = true;
            if (!isTrustedRedirect(options.href)) leftBaseOrigin = true;
            dropConfiguredHeadersOnRedirect(options);
          },
        };

      // Add request body for POST/PUT/PATCH
      if (['POST', 'PUT', 'PATCH'].includes(request.params.arguments.method) && request.params.arguments.body) {
        config.data = request.params.arguments.body;
      }

      // Apply headers in order of priority (lowest to highest)
      
      // 1. Custom global headers (lowest priority), only for the base origin
      const customHeaders = isBaseOrigin ? getCustomHeaders() : {};
      config.headers = {
        ...customHeaders,
        ...config.headers,
        ...(request.params.arguments.headers || {}) // Request-specific headers (middle priority)
      };

      // 3. Authentication headers (highest priority), only for the base origin
      let authMethod = 'none';
      if (isBaseOrigin && hasBasicAuth()) {
        authMethod = 'basic';
        const base64Credentials = Buffer.from(`${AUTH_BASIC_USERNAME}:${AUTH_BASIC_PASSWORD}`).toString('base64');
        config.headers = {
          ...config.headers,
          'Authorization': `Basic ${base64Credentials}`
        };
      } else if (isBaseOrigin && hasBearerAuth()) {
        authMethod = 'bearer';
        config.headers = {
          ...config.headers,
          'Authorization': `Bearer ${AUTH_BEARER}`
        };
      } else if (isBaseOrigin && hasApiKeyAuth()) {
        authMethod = 'apikey';
        config.headers = {
          ...config.headers,
          [AUTH_APIKEY_HEADER_NAME as string]: AUTH_APIKEY_VALUE
        };
      }

      // Bearer token from AUTH_TOKEN_MODULE, only for the base origin
      const applyModuleToken = async (provider: TokenProvider) => {
        const result = await provider
          // A copy, so the module cannot change the instance that sends the requests
          .getToken({ axios: axios.create(this.axiosInstance.defaults), env: process.env })
          .catch((error: unknown) => {
            // The cause can contain secrets, so it only goes to the server log
            console.error('AUTH_TOKEN_MODULE failed:', error instanceof Error ? error.message : 'unknown error');
            throw new McpError(
              ErrorCode.InternalError,
              'Could not get a token from AUTH_TOKEN_MODULE. The cause is in the MCP server log.'
            );
          });
        config.headers = {
          ...config.headers,
          'Authorization': `Bearer ${result.token}`
        };
        return result;
      };

      try {
        let moduleToken: Awaited<ReturnType<TokenProvider['getToken']>> | undefined;
        if (isBaseOrigin && tokenProvider) {
          authMethod = 'token-module';
          moduleToken = await applyModuleToken(tokenProvider);
        }

        let startTime = Date.now();
        let response = await this.axiosInstance.request(config);

        // A 401 from another origin says nothing about the token
        if (response.status === 401 && tokenProvider && moduleToken && !leftBaseOrigin) {
          tokenProvider.invalidate(moduleToken.token);
          // Retry once if the rejected token could be outdated. A redirected write is
          // not sent again, because the API may already have processed it.
          if (moduleToken.cached && (!redirected || config.method === 'GET')) {
            await applyModuleToken(tokenProvider);
            startTime = Date.now();
            response = await this.axiosInstance.request(config);
          }
        }
        const endTime = Date.now();

        // Prepare response object
        const responseObj: ResponseObject = {
          request: {
            url: fullUrl,
            method: config.method || 'GET',
            headers: {
              ...sanitizeHeaders(config.headers as Record<string, string | undefined>, false),
              ...sanitizeHeaders(request.params.arguments.headers || {}, true)
            },
            body: config.data,
            authMethod
          },
          response: {
            statusCode: response.status,
            statusText: response.statusText,
            timing: `${endTime - startTime}ms`,
            headers: sanitizeHeaders(response.headers as Record<string, any>, false),
            body: response.data,
          },
          validation: {
            isError: response.status >= 400,
            messages: response.status >= 400 ? 
              [`Request failed with status ${response.status}`] : 
              ['Request completed successfully']
          }
        };

        // Check response body size independently
        const bodyStr = typeof response.data === 'string' 
          ? response.data 
          : JSON.stringify(response.data);
        const bodySize = Buffer.from(bodyStr).length;

        if (bodySize > RESPONSE_SIZE_LIMIT) {
          // Simply truncate to the size limit
          responseObj.response.body = bodyStr.slice(0, RESPONSE_SIZE_LIMIT);
          responseObj.validation.messages.push(
            `Response truncated: ${RESPONSE_SIZE_LIMIT} of ${bodySize} bytes returned due to size limit (${RESPONSE_SIZE_LIMIT} bytes)`
          );
          responseObj.validation.truncated = {
            originalSize: bodySize,
            returnedSize: RESPONSE_SIZE_LIMIT,
            truncationPoint: RESPONSE_SIZE_LIMIT,
            sizeLimit: RESPONSE_SIZE_LIMIT
          };
        }

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(responseObj, null, 2),
            },
          ],
        };
      } catch (error) {
        if (axios.isAxiosError(error)) {
          return {
            content: [
              {
                type: 'text',
              text: JSON.stringify({
                error: {
                  message: error.message,
                  code: error.code,
                  request: {
                    url: fullUrl,
                    method: config.method,
                    headers: {
                      ...sanitizeHeaders(config.headers as Record<string, string | undefined>, false),
                      ...sanitizeHeaders(request.params.arguments.headers || {}, true)
                    },
                    body: config.data
                  }
                }
              }, null, 2),
              },
            ],
            isError: true,
          };
        }
        throw error;
      }
    });
  }

  async run() {
    await this.setupServer();
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error('REST API Tester MCP server running on stdio');
  }
}

const server = new RestTester();
server.run().catch(console.error);
