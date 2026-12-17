/**
 * Pure client-side OpenAPI 3.x / Swagger 2.0 parser (JSON + minimal YAML subset).
 * Zero external dependencies; runs identically in modern browsers and Node.js.
 */

const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options"];

const TS_RESERVED = new Set([
  "break", "case", "catch", "class", "const", "continue", "debugger", "default",
  "delete", "do", "else", "enum", "export", "extends", "false", "finally", "for",
  "function", "if", "import", "in", "instanceof", "new", "null", "return", "super",
  "switch", "this", "throw", "true", "try", "typeof", "var", "void", "while", "with",
  "as", "implements", "interface", "let", "package", "private", "protected", "public",
  "static", "yield", "any", "boolean", "constructor", "declare", "get", "module",
  "require", "number", "set", "string", "symbol", "type", "from", "of", "async", "await"
]);

/**
 * Strip inline YAML comments outside single/double quotes.
 * @param {string} line
 * @returns {string}
 */
function stripYamlComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && line[i - 1] !== "\\") {
      inDouble = !inDouble;
    } else if (ch === "#" && !inSingle && !inDouble) {
      if (i === 0 || /\s/.test(line[i - 1])) {
        return line.slice(0, i);
      }
    }
  }
  return line;
}

/**
 * Parse a YAML scalar or inline flow value ([...] / {...}).
 * @param {string} raw
 * @returns {unknown}
 */
function parseYamlScalar(raw) {
  const val = raw.trim();
  if (val === "" || val === "null" || val === "~") return null;
  if (val === "true") return true;
  if (val === "false") return false;
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(val)) return Number(val);

  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    const inner = val.slice(1, -1);
    return val.startsWith('"')
      ? inner.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\")
      : inner.replace(/''/g, "'");
  }

  if (val.startsWith("[") && val.endsWith("]")) {
    const inner = val.slice(1, -1).trim();
    if (!inner) return [];
    return splitFlowItems(inner).map((item) => parseYamlScalar(item));
  }

  if (val.startsWith("{") && val.endsWith("}")) {
    const inner = val.slice(1, -1).trim();
    if (!inner) return {};
    const obj = {};
    for (const part of splitFlowItems(inner)) {
      const idx = findUnquotedColon(part);
      if (idx === -1) continue;
      const k = String(parseYamlScalar(part.slice(0, idx))).trim();
      const v = parseYamlScalar(part.slice(idx + 1));
      obj[k] = v;
    }
    return obj;
  }

  return val;
}

/**
 * Split comma-separated items inside inline YAML flow syntax, respecting quotes & nesting.
 * @param {string} text
 * @returns {string[]}
 */
function splitFlowItems(text) {
  const items = [];
  let cur = "";
  let depth = 0;
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && text[i - 1] !== "\\") inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === "[" || ch === "{") depth++;
      else if (ch === "]" || ch === "}") depth--;
      else if (ch === "," && depth === 0) {
        items.push(cur.trim());
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) items.push(cur.trim());
  return items;
}

/**
 * Find the key-value separating colon outside quotes.
 * @param {string} text
 * @returns {number}
 */
function findUnquotedColon(text) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && text[i - 1] !== "\\") inDouble = !inDouble;
    else if (ch === ":" && !inSingle && !inDouble) {
      if (i === text.length - 1 || /\s/.test(text[i + 1])) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Minimal zero-dependency YAML parser covering OpenAPI 3.x / Swagger 2.0 subsets.
 * Supports nested objects, sequences, inline flow syntax, comments, and block scalars.
 * @param {string} input
 * @returns {Record<string, unknown>}
 */
export function parseMinimalYaml(input) {
  const rawLines = input.replace(/\r\n/g, "\n").split("\n");
  const lines = [];

  for (let i = 0; i < rawLines.length; i++) {
    const cleaned = stripYamlComment(rawLines[i]);
    const trimmed = cleaned.trim();
    if (!trimmed || trimmed === "---" || trimmed === "...") continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    lines.push({ indent, text: trimmed, raw: cleaned, lineNo: i + 1 });
  }

  if (lines.length === 0) {
    throw new Error("Empty YAML input");
  }

  let idx = 0;

  function parseBlock(minIndent) {
    if (idx >= lines.length) return {};
    const first = lines[idx];
    if (first.text.startsWith("- ") || first.text === "-") {
      return parseSequence(first.indent);
    }
    return parseMapping(minIndent);
  }

  function parseSequence(seqIndent) {
    const arr = [];
    while (idx < lines.length) {
      const line = lines[idx];
      if (line.indent < seqIndent) break;
      if (line.indent !== seqIndent || (!line.text.startsWith("- ") && line.text !== "-")) break;

      const afterDash = line.text === "-" ? "" : line.text.slice(2).trim();
      idx++;

      if (!afterDash) {
        if (idx < lines.length && lines[idx].indent > seqIndent) {
          arr.push(parseBlock(lines[idx].indent));
        } else {
          arr.push(null);
        }
        continue;
      }

      const colonIdx = findUnquotedColon(afterDash);
      if (colonIdx !== -1) {
        const key = String(parseYamlScalar(afterDash.slice(0, colonIdx))).trim();
        const rest = afterDash.slice(colonIdx + 1).trim();
        const itemObj = {};
        if (rest === "|" || rest === ">") {
          itemObj[key] = parseBlockScalar(seqIndent + 2, rest === ">");
        } else if (rest) {
          itemObj[key] = parseYamlScalar(rest);
        } else if (idx < lines.length && lines[idx].indent > seqIndent) {
          itemObj[key] = parseBlock(lines[idx].indent);
        } else {
          itemObj[key] = null;
        }

        if (idx < lines.length && lines[idx].indent > seqIndent && !lines[idx].text.startsWith("- ")) {
          const extra = parseMapping(lines[idx].indent);
          Object.assign(itemObj, extra);
        }
        arr.push(itemObj);
      } else {
        arr.push(parseYamlScalar(afterDash));
      }
    }
    return arr;
  }

  function parseMapping(mapIndent) {
    const obj = {};
    while (idx < lines.length) {
      const line = lines[idx];
      if (line.indent < mapIndent) break;
      if (line.text.startsWith("- ") || line.text === "-") break;
      if (line.indent > mapIndent) {
        throw new Error(`Unexpected indentation on line ${line.lineNo}: "${line.text}"`);
      }

      const colonIdx = findUnquotedColon(line.text);
      if (colonIdx === -1) {
        throw new Error(`Invalid YAML mapping on line ${line.lineNo}: "${line.text}"`);
      }

      const rawKey = line.text.slice(0, colonIdx).trim();
      const key = String(parseYamlScalar(rawKey));
      const rest = line.text.slice(colonIdx + 1).trim();
      idx++;

      if (rest === "|" || rest === ">") {
        obj[key] = parseBlockScalar(mapIndent, rest === ">");
      } else if (rest) {
        obj[key] = parseYamlScalar(rest);
      } else if (idx < lines.length && lines[idx].indent > mapIndent) {
        obj[key] = parseBlock(lines[idx].indent);
      } else {
        obj[key] = {};
      }
    }
    return obj;
  }

  function parseBlockScalar(parentIndent, folded) {
    const chunks = [];
    let scalarIndent = -1;
    while (idx < lines.length && lines[idx].indent > parentIndent) {
      if (scalarIndent === -1) scalarIndent = lines[idx].indent;
      chunks.push(lines[idx].raw.slice(scalarIndent));
      idx++;
    }
    return folded ? chunks.map((s) => s.trim()).join(" ") : chunks.join("\n");
  }

  const parsed = parseBlock(lines[0].indent);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("OpenAPI YAML root must be an object/mapping");
  }
  return parsed;
}

/**
 * Sanitize an operationId or HTTP method + path into a valid MCP tool name (`snake_case`).
 * @param {string} rawName
 * @param {string} method
 * @param {string} path
 * @param {Set<string>} [usedNames]
 * @returns {string}
 */
export function sanitizeToolName(rawName, method = "get", path = "/", usedNames = new Set()) {
  const source = (rawName && rawName.trim())
    ? rawName.trim()
    : `${method.toLowerCase()}_${path}`;

  let normalized = source
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/\{([^}]+)\}/g, "_by_$1")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!normalized) {
    normalized = `${method.toLowerCase()}_endpoint`;
  }
  if (/^[0-9]/.test(normalized)) {
    normalized = `op_${normalized}`;
  }
  if (TS_RESERVED.has(normalized)) {
    normalized = `${normalized}_tool`;
  }
  if (normalized.length > 60) {
    normalized = normalized.slice(0, 60).replace(/_+$/g, "");
  }

  let candidate = normalized;
  let counter = 2;
  while (usedNames.has(candidate)) {
    const suffix = `_${counter}`;
    candidate = `${normalized.slice(0, 64 - suffix.length)}${suffix}`;
    counter++;
  }
  usedNames.add(candidate);
  return candidate;
}

/**
 * Convert an arbitrary API title into a clean npm / Cloudflare Worker slug.
 * @param {string} title
 * @returns {string}
 */
export function sanitizePackageSlug(title) {
  const base = (title || "openapi-mcp")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return `${base || "openapi"}-mcp-server`;
}

/**
 * Resolve a local JSON Pointer `$ref` (`#/components/schemas/Foo`) with cycle protection.
 * @param {Record<string, any>} rootDoc
 * @param {any} node
 * @param {Set<string>} [visited]
 * @returns {any}
 */
export function resolveRef(rootDoc, node, visited = new Set()) {
  if (!node || typeof node !== "object") return node;
  if (typeof node.$ref !== "string") return node;

  const ref = node.$ref;
  if (!ref.startsWith("#/") || visited.has(ref)) {
    return node;
  }

  const segments = ref
    .slice(2)
    .split("/")
    .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));

  let target = rootDoc;
  for (const seg of segments) {
    if (target && typeof target === "object" && seg in target) {
      target = target[seg];
    } else {
      return node;
    }
  }

  const nextVisited = new Set(visited);
  nextVisited.add(ref);
  const resolved = resolveRef(rootDoc, target, nextVisited);
  if (resolved && typeof resolved === "object" && !Array.isArray(resolved)) {
    const { $ref: _ignored, ...rest } = node;
    return { ...resolved, ...rest };
  }
  return resolved;
}

/**
 * Normalize a JSON Schema node into lightweight metadata for Zod generation.
 * @param {Record<string, any>} rootDoc
 * @param {any} rawSchema
 * @param {Set<string>} [seenRefs]
 * @returns {{ type: string, description: string, enumValues?: any[], itemType?: any, nullable?: boolean }}
 */
function normalizeSchemaType(rootDoc, rawSchema, seenRefs = new Set()) {
  const schema = resolveRef(rootDoc, rawSchema, seenRefs);
  if (!schema || typeof schema !== "object") {
    return { type: "string", description: "" };
  }

  const description = typeof schema.description === "string" ? schema.description : "";
  const nullable = Boolean(schema.nullable);

  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return {
      type: "enum",
      enumValues: schema.enum,
      description,
      nullable
    };
  }

  if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
    const merged = {};
    for (const part of schema.allOf) {
      const resolvedPart = resolveRef(rootDoc, part, seenRefs);
      if (resolvedPart && typeof resolvedPart === "object") {
        Object.assign(merged, resolvedPart);
      }
    }
    return normalizeSchemaType(rootDoc, merged, seenRefs);
  }

  const rawType = Array.isArray(schema.type)
    ? schema.type.find((t) => t !== "null") || "string"
    : schema.type;

  if (rawType === "array") {
    const itemMeta = schema.items
      ? normalizeSchemaType(rootDoc, schema.items, seenRefs)
      : { type: "string", description: "" };
    return { type: "array", itemType: itemMeta, description, nullable };
  }

  if (rawType === "integer" || rawType === "number") {
    return { type: rawType, description, nullable };
  }

  if (rawType === "boolean") {
    return { type: "boolean", description, nullable };
  }

  if (rawType === "object" || schema.properties) {
    return { type: "object", description, nullable };
  }

  return { type: "string", description, nullable };
}

/**
 * Extract auth strategy from OpenAPI 3.x `components.securitySchemes` or Swagger 2.0 `securityDefinitions`.
 * @param {Record<string, any>} doc
 * @param {string} title
 * @returns {{ type: string, headerName: string, scheme: string, envVar: string }}
 */
function extractAuthInfo(doc, title) {
  const prefix = (title || "API")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .split("_")
    .slice(0, 2)
    .join("_") || "API";

  const schemes =
    doc?.components?.securitySchemes ||
    doc?.securityDefinitions ||
    {};

  const entries = Object.entries(schemes);
  if (entries.length === 0) {
    return { type: "none", headerName: "Authorization", scheme: "", envVar: `${prefix}_API_KEY` };
  }

  const [, firstScheme] = entries[0];
  if (!firstScheme || typeof firstScheme !== "object") {
    return { type: "none", headerName: "Authorization", scheme: "", envVar: `${prefix}_API_KEY` };
  }

  if (firstScheme.type === "http" && String(firstScheme.scheme).toLowerCase() === "bearer") {
    return { type: "bearer", headerName: "Authorization", scheme: "Bearer", envVar: `${prefix}_API_KEY` };
  }
  if (firstScheme.type === "http" && String(firstScheme.scheme).toLowerCase() === "basic") {
    return { type: "basic", headerName: "Authorization", scheme: "Basic", envVar: `${prefix}_API_KEY` };
  }
  if (firstScheme.type === "apiKey") {
    return {
      type: "apiKey",
      headerName: firstScheme.name || "X-API-Key",
      scheme: "",
      envVar: `${prefix}_API_KEY`
    };
  }
  if (firstScheme.type === "oauth2" || firstScheme.type === "openIdConnect") {
    return { type: "bearer", headerName: "Authorization", scheme: "Bearer", envVar: `${prefix}_ACCESS_TOKEN` };
  }

  return { type: "bearer", headerName: "Authorization", scheme: "Bearer", envVar: `${prefix}_API_KEY` };
}

/**
 * Extract base URL from OpenAPI 3.x `servers` or Swagger 2.0 `host`/`basePath`.
 * @param {Record<string, any>} doc
 * @returns {string}
 */
function extractBaseUrl(doc) {
  if (Array.isArray(doc?.servers) && doc.servers.length > 0 && doc.servers[0]?.url) {
    let url = String(doc.servers[0].url).trim();
    const vars = doc.servers[0].variables;
    if (vars && typeof vars === "object") {
      for (const [k, v] of Object.entries(vars)) {
        if (v && typeof v === "object" && v.default !== undefined) {
          url = url.replace(`{${k}}`, String(v.default));
        }
      }
    }
    return url.replace(/\/+$/, "");
  }

  if (doc?.host) {
    const scheme = Array.isArray(doc.schemes) && doc.schemes[0] ? doc.schemes[0] : "https";
    const basePath = doc.basePath ? String(doc.basePath) : "";
    return `${scheme}://${doc.host}${basePath}`.replace(/\/+$/, "");
  }

  return "https://api.example.com";
}

/**
 * Parse raw OpenAPI 3.x (or Swagger 2.0) JSON or YAML text into a normalized spec AST.
 * @param {string} rawText
 * @returns {{
 *   format: "json" | "yaml",
 *   specVersion: string,
 *   title: string,
 *   version: string,
 *   description: string,
 *   slug: string,
 *   baseUrl: string,
 *   auth: { type: string, headerName: string, scheme: string, envVar: string },
 *   endpoints: Array<any>,
 *   warnings: string[]
 * }}
 */
export function parseOpenApiSpec(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    throw new Error("Paste an OpenAPI 3.x JSON or YAML specification to begin.");
  }

  const trimmed = rawText.trim();
  let format = "json";
  let doc;

  if (trimmed.startsWith("{")) {
    try {
      doc = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(`Invalid JSON spec: ${err.message}`);
    }
  } else {
    format = "yaml";
    doc = parseMinimalYaml(trimmed);
  }

  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error("Specification root must be an object.");
  }

  const warnings = [];
  const specVersion = doc.openapi
    ? String(doc.openapi)
    : doc.swagger
      ? `Swagger ${doc.swagger}`
      : "unknown";

  if (!doc.openapi && !doc.swagger) {
    warnings.push("Missing top-level 'openapi' version field; attempting best-effort path parsing.");
  } else if (doc.swagger && !String(doc.swagger).startsWith("2.")) {
    warnings.push(`Unusual Swagger version '${doc.swagger}'.`);
  }

  if (!doc.paths || typeof doc.paths !== "object" || Object.keys(doc.paths).length === 0) {
    throw new Error("No 'paths' object found in OpenAPI specification.");
  }

  const info = doc.info && typeof doc.info === "object" ? doc.info : {};
  const title = String(info.title || "OpenAPI Service");
  const version = String(info.version || "1.0.0");
  const description = String(info.description || "");
  const slug = sanitizePackageSlug(title);
  const baseUrl = extractBaseUrl(doc);
  const auth = extractAuthInfo(doc, title);

  const usedToolNames = new Set();
  const endpoints = [];

  for (const [pathStr, rawPathItem] of Object.entries(doc.paths)) {
    const pathItem = resolveRef(doc, rawPathItem);
    if (!pathItem || typeof pathItem !== "object") continue;

    const sharedParams = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];

    for (const method of HTTP_METHODS) {
      const op = pathItem[method];
      if (!op || typeof op !== "object") continue;

      const toolName = sanitizeToolName(op.operationId || "", method, pathStr, usedToolNames);
      const opParams = Array.isArray(op.parameters) ? op.parameters : [];

      // Merge path-level and operation-level parameters (operation overrides path by name+in)
      const mergedParamMap = new Map();
      for (const p of [...sharedParams, ...opParams]) {
        const rp = resolveRef(doc, p);
        if (!rp || typeof rp !== "object" || !rp.name) continue;
        const paramIn = rp.in || "query";
        mergedParamMap.set(`${paramIn}:${rp.name}`, rp);
      }

      const pathParams = [];
      const queryParams = [];
      const headerParams = [];
      const allFields = [];
      const seenFieldNames = new Set();
      let swaggerBodySchema = null;

      for (const param of mergedParamMap.values()) {
        if (param.in === "body" && param.schema) {
          swaggerBodySchema = param.schema;
          continue;
        }
        const meta = normalizeSchemaType(doc, param.schema || param);
        const field = {
          name: String(param.name),
          location: param.in || "query",
          required: param.in === "path" ? true : Boolean(param.required),
          description: String(param.description || meta.description || `${param.in || "query"} parameter ${param.name}`),
          schema: meta
        };
        if (field.location === "path") pathParams.push(field);
        else if (field.location === "header") headerParams.push(field);
        else queryParams.push(field);

        if (!seenFieldNames.has(field.name)) {
          seenFieldNames.add(field.name);
          allFields.push(field);
        }
      }

      // Request body (OpenAPI 3.x requestBody or Swagger 2.0 in:body)
      let bodySchema = null;
      const rawReqBody = op.requestBody ? resolveRef(doc, op.requestBody) : null;
      const jsonContent =
        rawReqBody?.content?.["application/json"] ||
        rawReqBody?.content?.["application/x-www-form-urlencoded"] ||
        (rawReqBody?.content ? Object.values(rawReqBody.content)[0] : null);

      const effectiveBodySchema = jsonContent?.schema || swaggerBodySchema;
      if (effectiveBodySchema) {
        const resolvedBody = resolveRef(doc, effectiveBodySchema);
        const requiredSet = new Set(Array.isArray(resolvedBody?.required) ? resolvedBody.required : []);
        const props = resolvedBody?.properties && typeof resolvedBody.properties === "object"
          ? resolvedBody.properties
          : null;

        const bodyFields = [];
        if (props) {
          for (const [propName, propRaw] of Object.entries(props)) {
            const meta = normalizeSchemaType(doc, propRaw);
            const field = {
              name: propName,
              location: "body",
              required: requiredSet.has(propName),
              description: String(meta.description || `Request body field '${propName}'`),
              schema: meta
            };
            bodyFields.push(field);
            if (!seenFieldNames.has(propName)) {
              seenFieldNames.add(propName);
              allFields.push(field);
            }
          }
        } else {
          const fallbackField = {
            name: "body",
            location: "body",
            required: Boolean(rawReqBody?.required),
            description: String(rawReqBody?.description || "JSON request body payload"),
            schema: normalizeSchemaType(doc, resolvedBody)
          };
          bodyFields.push(fallbackField);
          if (!seenFieldNames.has("body")) {
            seenFieldNames.add("body");
            allFields.push(fallbackField);
          }
        }

        bodySchema = {
          required: Boolean(rawReqBody?.required),
          fields: bodyFields
        };
      }

      const summary = String(op.summary || op.description || `${method.toUpperCase()} ${pathStr}`);
      const opDescription = String(op.description || op.summary || `Call ${method.toUpperCase()} ${pathStr}`);

      endpoints.push({
        id: toolName,
        originalOperationId: op.operationId ? String(op.operationId) : null,
        method: method.toUpperCase(),
        path: pathStr,
        summary,
        description: opDescription,
        tags: Array.isArray(op.tags) ? op.tags.map(String) : [],
        pathParams,
        queryParams,
        headerParams,
        bodySchema,
        allFields
      });
    }
  }

  if (endpoints.length === 0) {
    throw new Error("Parsed 'paths' object, but found zero HTTP operations (get/post/put/patch/delete).");
  }

  return {
    format,
    specVersion,
    title,
    version,
    description,
    slug,
    baseUrl,
    auth,
    endpoints,
    warnings
  };
}
