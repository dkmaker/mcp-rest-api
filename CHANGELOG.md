# Changelog

## [0.4.5](https://github.com/dkmaker/mcp-rest-api/compare/v0.4.4...v0.4.5) (2026-12-27)


### Features

* set custom headers with one REST_HEADERS variable ([#53](https://github.com/dkmaker/mcp-rest-api/issues/53)) ([41bf118](https://github.com/dkmaker/mcp-rest-api/commit/41bf1188dc2ce90cad1736706b51f76479c782bd))

## [0.4.4](https://github.com/dkmaker/mcp-rest-api/compare/v0.4.3...v0.4.4) (2026-12-27)


### Features

* add Claude Code plugin ([#29](https://github.com/dkmaker/mcp-rest-api/issues/29)) ([541c002](https://github.com/dkmaker/mcp-rest-api/commit/541c0026a3c044fcfb71e7413fa162d4cb433227))

## [0.4.3](https://github.com/dkmaker/mcp-rest-api/compare/v0.4.2...v0.4.3) (2026-12-27)


### Features

* get expiring bearer tokens from a local module ([#50](https://github.com/dkmaker/mcp-rest-api/issues/50)) ([dfef526](https://github.com/dkmaker/mcp-rest-api/commit/dfef52624e30bc95d3282763b93c47f241f97809))

## [0.4.2](https://github.com/dkmaker/mcp-rest-api/compare/v0.4.1...v0.4.2) (2026-12-26)


### Bug Fixes

* **deps:** update dependencies and github actions ([#48](https://github.com/dkmaker/mcp-rest-api/issues/48)) ([ff38ea7](https://github.com/dkmaker/mcp-rest-api/commit/ff38ea778e9d9ab3a6bc1b954d71c463ef0a3cb7))

## [0.4.1](https://github.com/dkmaker/mcp-rest-api/compare/v0.4.0...v0.4.1) (2026-12-26)


### Features

* add patch http method ([97bf213](https://github.com/dkmaker/mcp-rest-api/commit/97bf21305b64b2dfe275ac6ed5e627d4a8fc051e))
* add patch http method ([9d35a05](https://github.com/dkmaker/mcp-rest-api/commit/9d35a054b8639968c2f355bfc5743eedb27e51c1))
* add support for per-request host override in REST API tester ([9c81e5a](https://github.com/dkmaker/mcp-rest-api/commit/9c81e5a67ce2af115b5a66c76545d0a3120144b8))
* **ci:** add release workflow compliance check to PR review ([954809b](https://github.com/dkmaker/mcp-rest-api/commit/954809ba731be735e5c8f564364adad634e94124))
* **ci:** configure npm trusted publishing with OIDC ([523d0a9](https://github.com/dkmaker/mcp-rest-api/commit/523d0a9b252076b5924daac1ffcedfba55b1b5a7))
* migrate to Release Please for controlled releases ([c8111db](https://github.com/dkmaker/mcp-rest-api/commit/c8111dbfd1f0a5884e5a9f610da6364155222439))
* migrate to Release Please for controlled releases ([1795434](https://github.com/dkmaker/mcp-rest-api/commit/17954345ef612b025f6a974349c9702184582ec9))


### Bug Fixes

* **ci:** simplify PR review workflow to use default tools ([30f68a3](https://github.com/dkmaker/mcp-rest-api/commit/30f68a3f4c060f553201681fe205a71f79bcd731))
* **ci:** use claude_code_oauth_token for Claude Max/Pro authentication ([53a796e](https://github.com/dkmaker/mcp-rest-api/commit/53a796e9f293eaec3503a1c024d900f6ca56301d))
* disable subject-case rule in commitlint ([b45420a](https://github.com/dkmaker/mcp-rest-api/commit/b45420a2b766b311755a6ff3c5f4ba66edb00f4f))
* only send configured credentials to the base url origin ([#47](https://github.com/dkmaker/mcp-rest-api/issues/47)) ([e69ce85](https://github.com/dkmaker/mcp-rest-api/commit/e69ce85f9d38fd25cbef10bf7ea7eeb071867cf8))
* use .cjs extension for conventional changelog config ([33c6e36](https://github.com/dkmaker/mcp-rest-api/commit/33c6e36b50b6a4099838751b741aac354d3f356b))
* use .cjs extension for conventional changelog config ([9f7cda3](https://github.com/dkmaker/mcp-rest-api/commit/9f7cda3b656c2abadee131350201d4464e046fae))


### Code Refactoring

* **ci:** unify PR validation and review into single workflow ([765ecdf](https://github.com/dkmaker/mcp-rest-api/commit/765ecdfd9d125816686eff2651d3f2631b8c9be1))

## [0.4.0](https://github.com/dkmaker/mcp-rest-api/compare/v0.3.0...v0.4.0) (2025-01-08)

### Features

* add custom header support ([9a48e0d](https://github.com/dkmaker/mcp-rest-api/commit/9a48e0d794a743f7a62c7cb73d6f5b1be9e44107))

## [0.3.0](https://github.com/dkmaker/mcp-rest-api/compare/v0.2.0...v0.3.0) (2024-12-28)

### Features

* add config documentation and improve URL resolution examples ([8c6100f](https://github.com/dkmaker/mcp-rest-api/commit/8c6100f47777605a0571edbd161ffd20fc48b640))
* add MCP resources for documentation ([a20cf35](https://github.com/dkmaker/mcp-rest-api/commit/a20cf352e9731841a8d7e833007a96bdd1a0c390))

### Bug Fixes

* correct response truncation to return first N bytes ([ce34649](https://github.com/dkmaker/mcp-rest-api/commit/ce34649c4d8e6bc6d740e8f3fbc6e3df517e0eec))

## [0.2.0](https://github.com/dkmaker/mcp-rest-api/compare/0fdbe844dd4ce8b79f38a33df323a29e28253724...v0.2.0) (2024-12-21)

### Features

* **ssl:** add SSL verification control with secure defaults ([0fdbe84](https://github.com/dkmaker/mcp-rest-api/commit/0fdbe844dd4ce8b79f38a33df323a29e28253724))
