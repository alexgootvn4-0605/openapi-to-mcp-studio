# OpenAPI / Swagger → Production MCP Server Studio

100% client-side developer micro-SaaS that converts any OpenAPI 3.x (JSON or minimal YAML) or Swagger 2.0 specification into a complete, runnable TypeScript **Model Context Protocol (MCP)** server in-browser — with zero backend, zero telemetry, and zero API keys leaving your machine.

Live Studio: https://alexgootvn4-0605.github.io/openapi-to-mcp-studio/

## Features

- **1-Click Live Presets:** Stripe Payments API, GitHub REST API, Shopify Admin/Storefront API, and YAML Spec Demo.
- **JSON & YAML Parsing:** Zero-dependency OpenAPI 3.x / Swagger 2.0 parser supporting `$ref` resolution, path/query/header parameters, `requestBody` JSON schemas, and security schemes.
- **Production Codegen:** Generates `src/index.ts` (`@modelcontextprotocol/sdk` `McpServer` + `StdioServerTransport` + Cloudflare Workers Streamable HTTP `fetch` handler + `zod` schemas), `package.json`, `wrangler.toml`, `claude_desktop_config.json`, and `tsconfig.json`.
- **Open-Core Tiering:** Free in-browser generation for up to 3 endpoints + one-click Copy / Download JSON bundle. Pro Pack & Done-For-You Cloudflare deployment available via [Payhip](https://payhip.com/DevIntelStore), [Gumroad](https://gootventure.gumroad.com/l/oaw), and [DevIntel Hub](https://alexgootvn4-0605.github.io/dev-intel-hub/).

## Local Tests

```bash
node --test
```
