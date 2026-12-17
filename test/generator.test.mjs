import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { parseOpenApiSpec, parseMinimalYaml, sanitizeToolName, sanitizePackageSlug } from "../src/parser.mjs";
import {
  FREE_ENDPOINT_LIMIT,
  PRO_LINKS,
  evaluateSelection,
  canToggleEndpoint,
  zodExprForSchema,
  generateMcpBundle
} from "../src/generator.mjs";
import { PRESETS } from "../src/presets.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

/**
 * Lightweight lexical balance & TypeScript structural syntax verifier.
 * Strips strings/comments and confirms {}, (), [] balance cleanly.
 */
function assertBalancedTsSyntax(tsSource) {
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  const stack = [];
  const pairs = { "{": "}", "(": ")", "[": "]" };
  const closers = new Set(["}", ")", "]"]);

  for (let i = 0; i < tsSource.length; i++) {
    const ch = tsSource[i];
    const next = tsSource[i + 1];
    const prev = tsSource[i - 1];

    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (prev === "*" && ch === "/") inBlockComment = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'" && prev !== "\\") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && prev !== "\\") inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (ch === "`" && prev !== "\\") inTemplate = false;
      continue;
    }

    if (ch === "/" && next === "/") {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === "`") { inTemplate = true; continue; }

    if (pairs[ch]) {
      stack.push(pairs[ch]);
    } else if (closers.has(ch)) {
      const expected = stack.pop();
      assert.equal(ch, expected, `Mismatched delimiter '${ch}' (expected '${expected}') at char ${i}`);
    }
  }

  assert.equal(stack.length, 0, `Unclosed delimiters remaining: ${stack.join("")}`);
  assert.equal(inSingle, false, "Unterminated single-quoted string");
  assert.equal(inDouble, false, "Unterminated double-quoted string");
  assert.equal(inTemplate, false, "Unterminated template literal");
}

test("parses Stripe, GitHub, and Shopify OpenAPI 3.x JSON presets cleanly", () => {
  const stripe = parseOpenApiSpec(PRESETS.stripe.specText);
  assert.equal(stripe.format, "json");
  assert.equal(stripe.baseUrl, "https://api.stripe.com");
  assert.equal(stripe.auth.type, "bearer");
  assert.equal(stripe.endpoints.length, 6);
  const pi = stripe.endpoints.find((e) => e.id === "create_payment_intent");
  assert.ok(pi, "Expected sanitized snake_case tool create_payment_intent");
  assert.equal(pi.method, "POST");
  assert.ok(pi.bodySchema.fields.some((f) => f.name === "amount" && f.required));

  const github = parseOpenApiSpec(PRESETS.github.specText);
  assert.equal(github.specVersion, "3.1.0");
  assert.equal(github.endpoints.length, 6);
  const issuesGet = github.endpoints.find((e) => e.id === "list_repo_issues");
  assert.equal(issuesGet.pathParams.length, 2);
  assert.equal(issuesGet.queryParams.length, 2);

  const shopify = parseOpenApiSpec(PRESETS.shopify.specText);
  assert.equal(shopify.baseUrl, "https://demo-store.myshopify.com/admin/api/2025-01");
  assert.equal(shopify.auth.type, "apiKey");
  assert.equal(shopify.auth.headerName, "X-Shopify-Access-Token");
  assert.equal(shopify.endpoints.length, 6);
});

test("parses minimal YAML OpenAPI 3.x specification subset", () => {
  const yamlSpec = parseOpenApiSpec(PRESETS.yamlSample.specText);
  assert.equal(yamlSpec.format, "yaml");
  assert.equal(yamlSpec.title, "SaaS Billing Microservice");
  assert.equal(yamlSpec.baseUrl, "https://billing.example.com/v1");
  assert.equal(yamlSpec.endpoints.length, 4);

  const createInvoice = yamlSpec.endpoints.find((e) => e.id === "create_invoice");
  assert.ok(createInvoice);
  assert.equal(createInvoice.method, "POST");
  assert.ok(createInvoice.bodySchema.fields.some((f) => f.name === "amount_cents" && f.schema.type === "integer"));
  assert.ok(createInvoice.bodySchema.fields.some((f) => f.name === "auto_send" && f.schema.type === "boolean"));

  const directYaml = parseMinimalYaml(`
openapi: 3.0.0 # comment
info:
  title: "Quoted: Title"
  version: 0.1.0
paths:
  /ping:
    get:
      summary: Health check
`);
  assert.equal(directYaml.info.title, "Quoted: Title");
  assert.equal(directYaml.paths["/ping"].get.summary, "Health check");
});

test("supports Swagger 2.0 fallback parsing", () => {
  const swagger2 = JSON.stringify({
    swagger: "2.0",
    info: { title: "Legacy Inventory", version: "2.1" },
    host: "inventory.example.com",
    basePath: "/api",
    schemes: ["https"],
    securityDefinitions: {
      api_key: { type: "apiKey", name: "X-Legacy-Key", in: "header" }
    },
    definitions: {
      ItemInput: {
        type: "object",
        required: ["sku"],
        properties: {
          sku: { type: "string" },
          qty: { type: "integer" }
        }
      }
    },
    paths: {
      "/items": {
        post: {
          operationId: "addItem",
          parameters: [
            { in: "body", name: "body", schema: { $ref: "#/definitions/ItemInput" } }
          ]
        }
      }
    }
  });

  const parsed = parseOpenApiSpec(swagger2);
  assert.equal(parsed.specVersion, "Swagger 2.0");
  assert.equal(parsed.baseUrl, "https://inventory.example.com/api");
  assert.equal(parsed.auth.headerName, "X-Legacy-Key");
  assert.equal(parsed.endpoints[0].id, "add_item");
  assert.equal(parsed.endpoints[0].allFields.length, 2);
});

test("sanitizes identifiers, reserved words, hyphenated fields, and collisions", () => {
  const used = new Set();
  assert.equal(sanitizeToolName("createPaymentIntent", "POST", "/v1/pi", used), "create_payment_intent");
  assert.equal(sanitizeToolName("createPaymentIntent", "POST", "/v1/pi", used), "create_payment_intent_2");
  assert.equal(sanitizeToolName("delete", "DELETE", "/items/{id}", used), "delete_tool");
  assert.equal(sanitizeToolName("123-start", "GET", "/123", used), "op_123_start");
  assert.equal(sanitizeToolName("", "GET", "/users/{userId}/orders", used), "get_users_by_user_id_orders");
  assert.equal(sanitizePackageSlug("Stripe Payments API!"), "stripe-payments-api-mcp-server");
});

test("generates syntactically valid TypeScript MCP server, package.json, wrangler.toml, and Claude Desktop config", () => {
  const customSpec = parseOpenApiSpec(JSON.stringify({
    openapi: "3.0.3",
    info: { title: "Edge Metrics API", version: "1.0.0" },
    servers: [{ url: "https://metrics.example.com" }],
    components: {
      securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } }
    },
    paths: {
      "/orgs/{org-id}/events": {
        post: {
          operationId: "ingestEvent",
          summary: "Ingest telemetry event",
          parameters: [
            { name: "org-id", in: "path", required: true, schema: { type: "string" } },
            { name: "dry-run", in: "query", required: false, schema: { type: "boolean" } }
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["event_name"],
                  properties: {
                    event_name: { type: "string" },
                    severity: { type: "string", enum: ["info", "warn", "error"] }
                  }
                }
              }
            }
          }
        }
      }
    }
  }));

  const bundle = generateMcpBundle(customSpec, ["ingest_event"]);
  const indexTs = bundle.files["src/index.ts"];

  assertBalancedTsSyntax(indexTs);
  assert.match(indexTs, /import \{ McpServer \} from "@modelcontextprotocol\/sdk\/server\/mcp\.js";/);
  assert.match(indexTs, /import \{ StdioServerTransport \} from "@modelcontextprotocol\/sdk\/server\/stdio\.js";/);
  assert.match(indexTs, /import \{ z, ZodRawShape \} from "zod";/);
  assert.match(indexTs, /"org-id": z\.string\(\)/);
  assert.match(indexTs, /"dry-run": z\.boolean\(\)\.optional\(\)/);
  assert.match(indexTs, /z\.enum\(\["info", "warn", "error"\]\)/);
  assert.match(indexTs, /export default \{\s*async fetch\(request: Request, env: Env\): Promise<Response>/);

  const pkg = JSON.parse(bundle.files["package.json"]);
  assert.equal(pkg.name, "edge-metrics-api-mcp-server");
  assert.ok(pkg.dependencies["@modelcontextprotocol/sdk"]);
  assert.ok(pkg.dependencies.zod);

  const tsconfig = JSON.parse(bundle.files["tsconfig.json"]);
  assert.equal(tsconfig.compilerOptions.strict, true);

  assert.match(bundle.files["wrangler.toml"], /compatibility_flags = \["nodejs_compat"\]/);
  assert.match(bundle.files["wrangler.toml"], /API_BASE_URL = "https:\/\/metrics\.example\.com"/);

  const claudeCfg = JSON.parse(bundle.files["claude_desktop_config.json"]);
  assert.ok(claudeCfg.mcpServers["edge-metrics-api-mcp-server"]);
  assert.equal(claudeCfg.mcpServers["edge-metrics-api-mcp-server"].command, "node");

  const parsedBundleJson = JSON.parse(bundle.bundleJson);
  assert.equal(parsedBundleJson.tier.plan, "free");
  assert.deepEqual(Object.keys(parsedBundleJson.files).sort(), [
    "claude_desktop_config.json",
    "package.json",
    "src/index.ts",
    "tsconfig.json",
    "wrangler.toml"
  ]);
});

test("enforces 3-endpoint free tier cap and triggers Pro upsell gating cleanly", () => {
  const stripe = parseOpenApiSpec(PRESETS.stripe.specText);
  const allSixIds = stripe.endpoints.map((e) => e.id);
  assert.equal(allSixIds.length, 6);

  const freeEval = evaluateSelection(allSixIds, false);
  assert.equal(freeEval.limit, 3);
  assert.equal(freeEval.allowedIds.length, FREE_ENDPOINT_LIMIT);
  assert.equal(freeEval.blockedIds.length, 3);
  assert.equal(freeEval.overLimit, true);
  assert.equal(freeEval.requiresPro, true);

  const toggle4th = canToggleEndpoint(allSixIds.slice(0, 3), allSixIds[3], false);
  assert.equal(toggle4th.allowed, false);
  assert.match(toggle4th.reason, /Free tier includes up to 3 endpoints/);

  const toggleExisting = canToggleEndpoint(allSixIds.slice(0, 3), allSixIds[0], false);
  assert.equal(toggleExisting.allowed, true);

  const freeBundle = generateMcpBundle(stripe, allSixIds, { proUnlocked: false });
  assert.equal(freeBundle.endpoints.length, 3);
  assert.equal(freeBundle.tier.requiresPro, true);

  const proBundle = generateMcpBundle(stripe, allSixIds, { proUnlocked: true });
  assert.equal(proBundle.endpoints.length, 6);
  assert.equal(proBundle.tier.requiresPro, false);
  assertBalancedTsSyntax(proBundle.files["src/index.ts"]);
});

test("verifies HTML UI includes monetization links, presets, and zero syntax issues in zodExprForSchema", () => {
  assert.equal(zodExprForSchema({ type: "array", itemType: { type: "integer" } }, true, false), "z.array(z.number().int())");
  assert.equal(zodExprForSchema({ type: "object", nullable: true }, false, false), "z.record(z.unknown()).nullable().optional()");

  const html = fs.readFileSync(path.join(ROOT_DIR, "index.html"), "utf8");
  assert.ok(html.includes(PRO_LINKS.payhipUrl));
  assert.ok(html.includes(PRO_LINKS.gumroadUrl));
  assert.ok(html.includes(PRO_LINKS.hubUrl));
  assert.ok(html.includes(PRO_LINKS.dfyEmail));
  assert.ok(html.includes("$1,500"));
  assert.ok(html.includes("Stripe Payments API"));
  assert.ok(html.includes("GitHub REST API"));
  assert.ok(html.includes("Shopify Admin/Storefront API"));
});
