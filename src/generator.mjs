/**
 * Pure client-side TypeScript MCP Server code generator.
 * Produces runnable @modelcontextprotocol/sdk + Cloudflare Workers Streamable HTTP + Claude Desktop files.
 */

export const FREE_ENDPOINT_LIMIT = 3;

export const PRO_LINKS = {
  payhipUrl: "https://payhip.com/DevIntelStore",
  gumroadUrl: "https://gootventure.gumroad.com/l/oaw",
  hubUrl: "https://alexgootvn4-0605.github.io/dev-intel-hub/",
  dfyEmail: "alexgootvn4@gmail.com",
  dfyPrice: "$1,500"
};

const VALID_TS_IDENT = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;

/**
 * Evaluate endpoint selection against the Free Tier 3-endpoint limit.
 * @param {string[]} selectedIds
 * @param {boolean} [proUnlocked=false]
 * @returns {{
 *   limit: number,
 *   proUnlocked: boolean,
 *   requestedCount: number,
 *   allowedIds: string[],
 *   blockedIds: string[],
 *   overLimit: boolean,
 *   requiresPro: boolean,
 *   remainingFree: number
 * }}
 */
export function evaluateSelection(selectedIds, proUnlocked = false) {
  const uniqueIds = Array.from(new Set(Array.isArray(selectedIds) ? selectedIds : []));
  if (proUnlocked) {
    return {
      limit: FREE_ENDPOINT_LIMIT,
      proUnlocked: true,
      requestedCount: uniqueIds.length,
      allowedIds: uniqueIds,
      blockedIds: [],
      overLimit: false,
      requiresPro: false,
      remainingFree: Infinity
    };
  }

  const allowedIds = uniqueIds.slice(0, FREE_ENDPOINT_LIMIT);
  const blockedIds = uniqueIds.slice(FREE_ENDPOINT_LIMIT);
  const overLimit = uniqueIds.length > FREE_ENDPOINT_LIMIT;

  return {
    limit: FREE_ENDPOINT_LIMIT,
    proUnlocked: false,
    requestedCount: uniqueIds.length,
    allowedIds,
    blockedIds,
    overLimit,
    requiresPro: overLimit,
    remainingFree: Math.max(0, FREE_ENDPOINT_LIMIT - allowedIds.length)
  };
}

/**
 * Determine whether a user can toggle one more endpoint on under current tier state.
 * @param {string[]} currentIds
 * @param {string} targetId
 * @param {boolean} [proUnlocked=false]
 * @returns {{ allowed: boolean, reason: string | null }}
 */
export function canToggleEndpoint(currentIds, targetId, proUnlocked = false) {
  const set = new Set(currentIds);
  if (set.has(targetId)) {
    return { allowed: true, reason: null };
  }
  if (proUnlocked || set.size < FREE_ENDPOINT_LIMIT) {
    return { allowed: true, reason: null };
  }
  return {
    allowed: false,
    reason: `Free tier includes up to ${FREE_ENDPOINT_LIMIT} endpoints. Upgrade to Pro Pack for unlimited endpoints, OAuth2/HMAC auth, and KV rate limiting.`
  };
}

/**
 * Format a field name safely as a TypeScript object literal property key.
 * @param {string} name
 * @returns {string}
 */
function formatTsPropKey(name) {
  return VALID_TS_IDENT.test(name) ? name : JSON.stringify(name);
}

/**
 * Convert normalized field schema metadata into a TypeScript Zod expression string.
 * @param {{ type: string, enumValues?: any[], itemType?: any, nullable?: boolean, description?: string }} schema
 * @param {boolean} required
 * @param {boolean} [includeDescribe=true]
 * @returns {string}
 */
export function zodExprForSchema(schema, required = true, includeDescribe = true) {
  const s = schema || { type: "string" };
  let expr = "z.string()";

  if (s.type === "enum" && Array.isArray(s.enumValues) && s.enumValues.length > 0) {
    const strValues = s.enumValues.map((v) => String(v));
    expr = `z.enum([${strValues.map((v) => JSON.stringify(v)).join(", ")}])`;
  } else if (s.type === "integer") {
    expr = "z.number().int()";
  } else if (s.type === "number") {
    expr = "z.number()";
  } else if (s.type === "boolean") {
    expr = "z.boolean()";
  } else if (s.type === "array") {
    const inner = zodExprForSchema(s.itemType || { type: "string" }, true, false);
    expr = `z.array(${inner})`;
  } else if (s.type === "object") {
    expr = "z.record(z.unknown())";
  }

  if (s.nullable) {
    expr += ".nullable()";
  }
  if (!required) {
    expr += ".optional()";
  }
  if (includeDescribe && s.description) {
    expr += `.describe(${JSON.stringify(s.description)})`;
  }
  return expr;
}

/**
 * Generate the TypeScript `src/index.ts` source for the selected endpoints.
 * @param {any} spec
 * @param {any[]} endpoints
 * @param {{ baseUrl?: string, envVar?: string }} [overrides]
 * @returns {string}
 */
export function generateIndexTs(spec, endpoints, overrides = {}) {
  const baseUrl = (overrides.baseUrl || spec.baseUrl || "https://api.example.com").replace(/\/+$/, "");
  const auth = spec.auth || { type: "none", headerName: "Authorization", scheme: "", envVar: "API_KEY" };
  const envVar = overrides.envVar || auth.envVar || "API_KEY";

  const toolBlocks = endpoints.map((ep) => {
    const shapeEntries = ep.allFields.map((field) => {
      const key = formatTsPropKey(field.name);
      const zodExpr = zodExprForSchema(
        { ...field.schema, description: field.description },
        field.required,
        true
      );
      return `    ${key}: ${zodExpr}`;
    });

    const shapeLiteral = shapeEntries.length > 0
      ? `{\n${shapeEntries.join(",\n")}\n  }`
      : "{}";

    const pathSubstitutions = ep.pathParams.map((p) => {
      const accessor = `args[${JSON.stringify(p.name)}]`;
      return `      resolvedPath = resolvedPath.replace(${JSON.stringify(`{${p.name}}`)}, encodeURIComponent(String(${accessor} ?? "")));`;
    });

    const queryLines = ep.queryParams.map((q) => {
      const accessor = `args[${JSON.stringify(q.name)}]`;
      return `      if (${accessor} !== undefined && ${accessor} !== null) {\n        url.searchParams.set(${JSON.stringify(q.name)}, String(${accessor}));\n      }`;
    });

    const headerLines = ep.headerParams.map((h) => {
      const accessor = `args[${JSON.stringify(h.name)}]`;
      return `      if (${accessor} !== undefined && ${accessor} !== null) {\n        headers[${JSON.stringify(h.name)}] = String(${accessor});\n      }`;
    });

    let bodyCode = "";
    if (ep.bodySchema && ep.bodySchema.fields.length > 0) {
      if (ep.bodySchema.fields.length === 1 && ep.bodySchema.fields[0].name === "body") {
        bodyCode = `      const bodyPayload = args["body"];`;
      } else {
        const bodyAssignments = ep.bodySchema.fields.map((bf) => {
          const propKey = JSON.stringify(bf.name);
          return `      if (args[${propKey}] !== undefined) bodyPayload[${propKey}] = args[${propKey}];`;
        });
        bodyCode = `      const bodyPayload: Record<string, unknown> = {};\n${bodyAssignments.join("\n")}`;
      }
    }

    const hasBody = Boolean(ep.bodySchema && ep.bodySchema.fields.length > 0 && !["GET", "HEAD"].includes(ep.method));
    const fetchBodyLine = hasBody
      ? `\n      if (Object.keys(bodyPayload as Record<string, unknown>).length > 0) {\n        headers["Content-Type"] = "application/json";\n        init.body = JSON.stringify(bodyPayload);\n      }`
      : "";

    return `  registerTool(
    ${JSON.stringify(ep.id)},
    ${JSON.stringify(ep.description || ep.summary)},
    ${shapeLiteral},
    async (args: Record<string, unknown>): Promise<ToolResult> => {
      let resolvedPath = ${JSON.stringify(ep.path)};
${pathSubstitutions.join("\n")}
      const url = new URL(resolvedPath.startsWith("http") ? resolvedPath : \`\${baseUrl}\${resolvedPath}\`);
${queryLines.join("\n")}
      const headers: Record<string, string> = {
        Accept: "application/json",
        ...buildAuthHeaders(apiKey)
      };
${headerLines.join("\n")}
${hasBody ? bodyCode : ""}
      const init: RequestInit = {
        method: ${JSON.stringify(ep.method)},
        headers
      };${fetchBodyLine}
      const response = await fetch(url.toString(), init);
      const rawText = await response.text();
      if (!response.ok) {
        return {
          isError: true,
          content: [{ type: "text", text: \`HTTP \${response.status} \${response.statusText}: \${rawText}\` }]
        };
      }
      let formatted = rawText;
      try {
        formatted = JSON.stringify(JSON.parse(rawText), null, 2);
      } catch {
        // Keep plain text response when upstream is non-JSON
      }
      return {
        content: [{ type: "text", text: formatted }]
      };
    }
  );`;
  });

  const authBuilderBody = auth.type === "none"
    ? `  void apiKey;\n  return {};`
    : auth.scheme
      ? `  if (!apiKey) return {};\n  return { ${JSON.stringify(auth.headerName)}: \`${auth.scheme} \${apiKey}\` };`
      : `  if (!apiKey) return {};\n  return { ${JSON.stringify(auth.headerName)}: apiKey };`;

  return `/**
 * ${spec.title} — Production MCP Server
 * Generated by OpenAPI -> MCP Studio (100% client-side)
 * Target OpenAPI: ${spec.specVersion} | Endpoints: ${endpoints.length}
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z, ZodRawShape } from "zod";

export interface Env {
  API_BASE_URL?: string;
  ${envVar}?: string;
}

interface ToolResult {
  [key: string]: unknown;
  isError?: boolean;
  content: Array<{ type: "text"; text: string }>;
}

interface RegisteredTool {
  name: string;
  description: string;
  schema: z.ZodObject<ZodRawShape>;
  inputSchemaJson: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => Promise<ToolResult>;
}

const DEFAULT_BASE_URL = ${JSON.stringify(baseUrl)};
const SERVER_NAME = ${JSON.stringify(spec.slug)};
const SERVER_VERSION = ${JSON.stringify(spec.version || "1.0.0")};

function buildAuthHeaders(apiKey?: string): Record<string, string> {
${authBuilderBody}
}

function zodShapeToJsonSchema(shape: ZodRawShape): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const [key, fieldSchema] of Object.entries(shape)) {
    const isOpt = fieldSchema.isOptional();
    if (!isOpt) required.push(key);
    properties[key] = {
      type: "string",
      description: fieldSchema.description ?? ""
    };
  }
  return {
    type: "object",
    properties,
    ...(required.length > 0 ? { required } : {})
  };
}

export function createMcpRuntime(config: { baseUrl?: string; apiKey?: string } = {}): {
  server: McpServer;
  tools: Map<string, RegisteredTool>;
} {
  const baseUrl = (config.baseUrl || DEFAULT_BASE_URL).replace(/\\/+$/, "");
  const apiKey = config.apiKey;
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  const tools = new Map<string, RegisteredTool>();

  function registerTool(
    name: string,
    description: string,
    shape: ZodRawShape,
    handler: (args: Record<string, unknown>) => Promise<ToolResult>
  ): void {
    const schema = z.object(shape);
    tools.set(name, {
      name,
      description,
      schema,
      inputSchemaJson: zodShapeToJsonSchema(shape),
      handler
    });
    server.tool(name, description, shape, async (parsedArgs: Record<string, unknown>) => handler(parsedArgs));
  }

${toolBlocks.join("\n\n")}

  return { server, tools };
}

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id"
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders() }
  });
}

/**
 * Cloudflare Workers Streamable HTTP MCP Entrypoint
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
      return jsonResponse({
        ok: true,
        server: SERVER_NAME,
        version: SERVER_VERSION,
        transport: "streamable-http"
      });
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method Not Allowed" }, 405);
    }

    let rpc: { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
    try {
      rpc = (await request.json()) as typeof rpc;
    } catch {
      return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
    }

    const { tools } = createMcpRuntime({
      baseUrl: env.API_BASE_URL || DEFAULT_BASE_URL,
      apiKey: env[${JSON.stringify(envVar)}]
    });

    const id = rpc.id ?? null;
    if (rpc.method === "initialize") {
      return jsonResponse({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2025-03-26",
          capabilities: { tools: {} },
          serverInfo: { name: SERVER_NAME, version: SERVER_VERSION }
        }
      });
    }

    if (rpc.method === "notifications/initialized") {
      return new Response(null, { status: 202, headers: corsHeaders() });
    }

    if (rpc.method === "tools/list") {
      const toolList = Array.from(tools.values()).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchemaJson
      }));
      return jsonResponse({ jsonrpc: "2.0", id, result: { tools: toolList } });
    }

    if (rpc.method === "tools/call") {
      const params = rpc.params ?? {};
      const toolName = String(params.name ?? "");
      const registered = tools.get(toolName);
      if (!registered) {
        return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32601, message: \`Unknown tool: \${toolName}\` } }, 404);
      }
      const parsed = registered.schema.safeParse(params.arguments ?? {});
      if (!parsed.success) {
        return jsonResponse({
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: "Invalid tool arguments", data: parsed.error.flatten() }
        }, 400);
      }
      const result = await registered.handler(parsed.data as Record<string, unknown>);
      return jsonResponse({ jsonrpc: "2.0", id, result });
    }

    return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32601, message: \`Method not found: \${rpc.method}\` } }, 404);
  }
};

/**
 * Local Node.js Stdio MCP Entrypoint (Claude Desktop / Cursor / Antigravity)
 */
export async function startStdio(): Promise<void> {
  const { server } = createMcpRuntime({
    baseUrl: process.env.API_BASE_URL || DEFAULT_BASE_URL,
    apiKey: process.env[${JSON.stringify(envVar)}]
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

if (
  typeof process !== "undefined" &&
  Boolean(process.versions?.node) &&
  !("WebSocketPair" in globalThis) &&
  process.argv[1]?.endsWith("index.js")
) {
  startStdio().catch((err: unknown) => {
    console.error("MCP stdio startup failed:", err);
    process.exit(1);
  });
}
`;
}

/**
 * Generate `package.json` for the TypeScript MCP Server.
 * @param {any} spec
 * @returns {string}
 */
export function generatePackageJson(spec) {
  const pkg = {
    name: spec.slug,
    version: spec.version || "1.0.0",
    description: `MCP Server generated from ${spec.title} OpenAPI specification`,
    type: "module",
    main: "dist/index.js",
    scripts: {
      build: "tsc",
      start: "node dist/index.js",
      "dev:worker": "wrangler dev",
      deploy: "wrangler deploy",
      typecheck: "tsc --noEmit"
    },
    dependencies: {
      "@modelcontextprotocol/sdk": "^1.12.1",
      zod: "^3.24.2"
    },
    devDependencies: {
      "@cloudflare/workers-types": "^4.20250401.0",
      "@types/node": "^22.10.0",
      typescript: "^5.7.2",
      wrangler: "^4.10.0"
    },
    engines: {
      node: ">=20.0.0"
    }
  };
  return JSON.stringify(pkg, null, 2) + "\n";
}

/**
 * Generate `tsconfig.json` for strict ESM TypeScript compilation.
 * @returns {string}
 */
export function generateTsConfigJson() {
  const cfg = {
    compilerOptions: {
      target: "ES2022",
      module: "NodeNext",
      moduleResolution: "NodeNext",
      outDir: "dist",
      rootDir: "src",
      strict: true,
      esModuleInterop: true,
      skipLibCheck: true,
      forceConsistentCasingInFileNames: true,
      types: ["node"]
    },
    include: ["src/**/*.ts"]
  };
  return JSON.stringify(cfg, null, 2) + "\n";
}

/**
 * Generate `wrangler.toml` for Cloudflare Workers Streamable HTTP MCP deployment.
 * @param {any} spec
 * @param {{ baseUrl?: string, envVar?: string }} [overrides]
 * @returns {string}
 */
export function generateWranglerToml(spec, overrides = {}) {
  const baseUrl = (overrides.baseUrl || spec.baseUrl || "https://api.example.com").replace(/\/+$/, "");
  const envVar = overrides.envVar || spec.auth?.envVar || "API_KEY";
  return `# Cloudflare Workers Remote Streamable HTTP MCP Configuration
# Deploy: npx wrangler secret put ${envVar} && npx wrangler deploy
name = ${JSON.stringify(spec.slug)}
main = "src/index.ts"
compatibility_date = "2026-01-01"
compatibility_flags = ["nodejs_compat"]

[vars]
API_BASE_URL = ${JSON.stringify(baseUrl)}
`;
}

/**
 * Generate `claude_desktop_config.json` snippet for Claude Desktop / Cursor / Antigravity.
 * @param {any} spec
 * @param {{ envVar?: string }} [overrides]
 * @returns {string}
 */
export function generateClaudeDesktopConfig(spec, overrides = {}) {
  const envVar = overrides.envVar || spec.auth?.envVar || "API_KEY";
  const cfg = {
    mcpServers: {
      [spec.slug]: {
        command: "node",
        args: [`/ABSOLUTE/PATH/TO/${spec.slug}/dist/index.js`],
        env: {
          API_BASE_URL: overrides.baseUrl || spec.baseUrl || "https://api.example.com",
          [envVar]: "YOUR_API_KEY_HERE"
        }
      }
    }
  };
  return JSON.stringify(cfg, null, 2) + "\n";
}

/**
 * Generate the full runnable MCP server file bundle for the selected endpoints.
 * Enforces the 3-endpoint free limit unless `options.proUnlocked` is true.
 * @param {any} spec
 * @param {string[]} selectedIds
 * @param {{ proUnlocked?: boolean, baseUrl?: string, envVar?: string }} [options]
 * @returns {{
 *   tier: ReturnType<typeof evaluateSelection>,
 *   endpoints: any[],
 *   files: {
 *     "src/index.ts": string,
 *     "package.json": string,
 *     "wrangler.toml": string,
 *     "claude_desktop_config.json": string,
 *     "tsconfig.json": string
 *   },
 *   bundleJson: string
 * }}
 */
export function generateMcpBundle(spec, selectedIds, options = {}) {
  const tier = evaluateSelection(selectedIds, Boolean(options.proUnlocked));
  const allowedSet = new Set(tier.allowedIds);
  const selectedEndpoints = spec.endpoints.filter((ep) => allowedSet.has(ep.id));

  const overrides = {
    baseUrl: options.baseUrl || spec.baseUrl,
    envVar: options.envVar || spec.auth?.envVar
  };

  const files = {
    "src/index.ts": generateIndexTs(spec, selectedEndpoints, overrides),
    "package.json": generatePackageJson(spec),
    "wrangler.toml": generateWranglerToml(spec, overrides),
    "claude_desktop_config.json": generateClaudeDesktopConfig(spec, overrides),
    "tsconfig.json": generateTsConfigJson()
  };

  const bundlePayload = {
    generator: "OpenAPI / Swagger -> Production MCP Server Studio",
    url: "https://alexgootvn4-0605.github.io/openapi-to-mcp-studio/",
    generatedAt: new Date().toISOString(),
    spec: {
      title: spec.title,
      version: spec.version,
      openapi: spec.specVersion,
      slug: spec.slug,
      baseUrl: overrides.baseUrl
    },
    tier: {
      plan: tier.proUnlocked ? "pro" : "free",
      freeEndpointLimit: FREE_ENDPOINT_LIMIT,
      includedEndpoints: selectedEndpoints.map((e) => e.id),
      upgradeForUnlimited: PRO_LINKS.payhipUrl
    },
    files
  };

  return {
    tier,
    endpoints: selectedEndpoints,
    files,
    bundleJson: JSON.stringify(bundlePayload, null, 2)
  };
}
