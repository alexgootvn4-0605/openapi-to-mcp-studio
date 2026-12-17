import { parseOpenApiSpec } from "./parser.mjs";
import {
  FREE_ENDPOINT_LIMIT,
  canToggleEndpoint,
  evaluateSelection,
  generateMcpBundle
} from "./generator.mjs";
import { PRESETS } from "./presets.mjs";

const state = {
  activePreset: "stripe",
  parsedSpec: null,
  selectedIds: [],
  activeFile: "src/index.ts",
  searchQuery: "",
  baseUrlOverride: "",
  envVarOverride: "",
  bundle: null,
  toastTimer: null
};

const els = {
  presetBtns: Array.from(document.querySelectorAll(".preset-btn")),
  specSummaryPill: document.getElementById("specSummaryPill"),
  fileUploadInput: document.getElementById("fileUploadInput"),
  formatBadge: document.getElementById("formatBadge"),
  formatJsonBtn: document.getElementById("formatJsonBtn"),
  clearSpecBtn: document.getElementById("clearSpecBtn"),
  specInput: document.getElementById("specInput"),
  baseUrlInput: document.getElementById("baseUrlInput"),
  envVarInput: document.getElementById("envVarInput"),
  parseStatusBar: document.getElementById("parseStatusBar"),
  parseStatusText: document.getElementById("parseStatusText"),
  parseEndpointCount: document.getElementById("parseEndpointCount"),
  tierCounterPill: document.getElementById("tierCounterPill"),
  selectFirst3Btn: document.getElementById("selectFirst3Btn"),
  selectAllProBtn: document.getElementById("selectAllProBtn"),
  clearSelectionBtn: document.getElementById("clearSelectionBtn"),
  endpointSearchInput: document.getElementById("endpointSearchInput"),
  endpointList: document.getElementById("endpointList"),
  fileTabs: Array.from(document.querySelectorAll(".file-tab")),
  codePreview: document.getElementById("codePreview"),
  copyFileBtn: document.getElementById("copyFileBtn"),
  downloadFileBtn: document.getElementById("downloadFileBtn"),
  copyBundleBtn: document.getElementById("copyBundleBtn"),
  downloadBundleBtn: document.getElementById("downloadBundleBtn"),
  openProModalBtn: document.getElementById("openProModalBtn"),
  proModal: document.getElementById("proModal"),
  closeProModalBtn: document.getElementById("closeProModalBtn"),
  proModalReason: document.getElementById("proModalReason"),
  toast: document.getElementById("toast")
};

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove("hidden");
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    els.toast.classList.add("hidden");
  }, 2400);
}

function openProModal(reasonText) {
  if (reasonText) {
    els.proModalReason.textContent = reasonText;
  }
  els.proModal.classList.remove("hidden");
}

function closeProModal() {
  els.proModal.classList.add("hidden");
}

function downloadTextFile(filename, content, mimeType = "text/plain;charset=utf-8") {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function copyToClipboard(text, label) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`Copied ${label}`);
  } catch {
    const tmp = document.createElement("textarea");
    tmp.value = text;
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand("copy");
    tmp.remove();
    showToast(`Copied ${label}`);
  }
}

function parseAndRender(resetSelection = true) {
  const raw = els.specInput.value;
  try {
    const spec = parseOpenApiSpec(raw);
    state.parsedSpec = spec;

    els.formatBadge.textContent = spec.format.toUpperCase();
    els.parseStatusBar.className = "status-bar status-ok";
    const warnSuffix = spec.warnings.length > 0 ? ` (${spec.warnings.length} warning)` : "";
    els.parseStatusText.textContent = `Valid ${spec.specVersion} • ${spec.title}${warnSuffix}`;
    els.parseEndpointCount.textContent = `${spec.endpoints.length} endpoints`;
    els.specSummaryPill.textContent = `${spec.title} • v${spec.version} • Auth: ${spec.auth.type}`;

    if (resetSelection) {
      state.baseUrlOverride = spec.baseUrl;
      state.envVarOverride = spec.auth.envVar;
      els.baseUrlInput.value = spec.baseUrl;
      els.envVarInput.value = spec.auth.envVar;
      state.selectedIds = spec.endpoints.slice(0, FREE_ENDPOINT_LIMIT).map((e) => e.id);
    } else {
      const validIds = new Set(spec.endpoints.map((e) => e.id));
      state.selectedIds = state.selectedIds.filter((id) => validIds.has(id)).slice(0, FREE_ENDPOINT_LIMIT);
      if (state.selectedIds.length === 0 && spec.endpoints.length > 0) {
        state.selectedIds = spec.endpoints.slice(0, FREE_ENDPOINT_LIMIT).map((e) => e.id);
      }
    }

    renderEndpoints();
    regenerateCode();
  } catch (err) {
    state.parsedSpec = null;
    state.bundle = null;
    els.parseStatusBar.className = "status-bar status-err";
    els.parseStatusText.textContent = err.message || "Parse failed";
    els.parseEndpointCount.textContent = "0 endpoints";
    els.specSummaryPill.textContent = "Invalid Spec";
    els.endpointList.replaceChildren();
    const emptyMsg = document.createElement("div");
    emptyMsg.style.cssText = "padding:16px; color:#fb7185; font-size:0.82rem;";
    emptyMsg.textContent = err.message || "Unable to parse OpenAPI specification.";
    els.endpointList.appendChild(emptyMsg);
    renderCodePreview("// Fix the OpenAPI specification on the left to generate your MCP server.");
  }
}

function renderEndpoints() {
  els.endpointList.replaceChildren();
  const spec = state.parsedSpec;
  if (!spec) return;

  const evalRes = evaluateSelection(state.selectedIds, false);
  els.tierCounterPill.textContent = `${evalRes.allowedIds.length} / ${FREE_ENDPOINT_LIMIT} Free`;
  els.tierCounterPill.className = evalRes.allowedIds.length >= FREE_ENDPOINT_LIMIT
    ? "pill pill-amber"
    : "pill pill-emerald";

  const selectedSet = new Set(evalRes.allowedIds);
  const query = state.searchQuery.trim().toLowerCase();

  const filtered = spec.endpoints.filter((ep) => {
    if (!query) return true;
    return (
      ep.path.toLowerCase().includes(query) ||
      ep.method.toLowerCase().includes(query) ||
      ep.id.toLowerCase().includes(query) ||
      ep.summary.toLowerCase().includes(query)
    );
  });

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.style.cssText = "padding:16px; color:#94a3b8; font-size:0.82rem;";
    empty.textContent = "No endpoints match your filter.";
    els.endpointList.appendChild(empty);
    return;
  }

  for (const ep of filtered) {
    const isSelected = selectedSet.has(ep.id);
    const card = document.createElement("label");
    card.className = `endpoint-card${isSelected ? " selected" : ""}`;
    card.setAttribute("role", "listitem");

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = isSelected;
    checkbox.addEventListener("change", () => {
      const check = canToggleEndpoint(state.selectedIds, ep.id, false);
      if (!check.allowed) {
        checkbox.checked = false;
        openProModal(check.reason);
        return;
      }

      if (selectedSet.has(ep.id)) {
        state.selectedIds = state.selectedIds.filter((id) => id !== ep.id);
      } else {
        state.selectedIds = [...state.selectedIds, ep.id];
      }
      renderEndpoints();
      regenerateCode();
    });

    const meta = document.createElement("div");
    meta.className = "endpoint-meta";

    const topRow = document.createElement("div");
    topRow.className = "endpoint-top";

    const methodBadge = document.createElement("span");
    methodBadge.className = `method-badge method-${ep.method}`;
    methodBadge.textContent = ep.method;

    const pathSpan = document.createElement("span");
    pathSpan.className = "endpoint-path";
    pathSpan.textContent = ep.path;

    topRow.append(methodBadge, pathSpan);

    const toolRow = document.createElement("div");
    toolRow.className = "endpoint-tool";

    const toolCode = document.createElement("code");
    toolCode.textContent = ep.id;

    const paramCount = document.createElement("span");
    paramCount.textContent = `${ep.allFields.length} param${ep.allFields.length === 1 ? "" : "s"} • ${ep.summary.slice(0, 44)}`;

    toolRow.append(toolCode, paramCount);
    meta.append(topRow, toolRow);
    card.append(checkbox, meta);
    els.endpointList.appendChild(card);
  }
}

function renderCodePreview(text) {
  const codeEl = els.codePreview.querySelector("code");
  codeEl.textContent = text;
}

function regenerateCode() {
  if (!state.parsedSpec) return;
  const bundle = generateMcpBundle(state.parsedSpec, state.selectedIds, {
    proUnlocked: false,
    baseUrl: state.baseUrlOverride || state.parsedSpec.baseUrl,
    envVar: state.envVarOverride || state.parsedSpec.auth.envVar
  });
  state.bundle = bundle;
  const content = bundle.files[state.activeFile] || "// Select at least 1 endpoint to generate code.";
  renderCodePreview(content);
}

function loadPreset(presetKey) {
  const preset = PRESETS[presetKey];
  if (!preset) return;
  state.activePreset = presetKey;
  for (const btn of els.presetBtns) {
    btn.classList.toggle("active", btn.dataset.preset === presetKey);
  }
  els.specInput.value = preset.specText;
  parseAndRender(true);
  showToast(`Loaded ${preset.label}`);
}

// Event Wiring
for (const btn of els.presetBtns) {
  btn.addEventListener("click", () => loadPreset(btn.dataset.preset));
}

let inputDebounce = null;
els.specInput.addEventListener("input", () => {
  for (const btn of els.presetBtns) btn.classList.remove("active");
  if (inputDebounce) clearTimeout(inputDebounce);
  inputDebounce = setTimeout(() => parseAndRender(false), 180);
});

els.baseUrlInput.addEventListener("input", () => {
  state.baseUrlOverride = els.baseUrlInput.value.trim();
  regenerateCode();
});

els.envVarInput.addEventListener("input", () => {
  state.envVarOverride = els.envVarInput.value.trim();
  regenerateCode();
});

els.endpointSearchInput.addEventListener("input", () => {
  state.searchQuery = els.endpointSearchInput.value;
  renderEndpoints();
});

els.selectFirst3Btn.addEventListener("click", () => {
  if (!state.parsedSpec) return;
  state.selectedIds = state.parsedSpec.endpoints.slice(0, FREE_ENDPOINT_LIMIT).map((e) => e.id);
  renderEndpoints();
  regenerateCode();
  showToast("Selected first 3 endpoints (Free tier)");
});

els.selectAllProBtn.addEventListener("click", () => {
  const total = state.parsedSpec?.endpoints?.length || 0;
  openProModal(`You requested all ${total} endpoints. Free tier supports up to ${FREE_ENDPOINT_LIMIT} endpoints — unlock the Pro Pack for unlimited endpoints, OAuth2/HMAC auth, and KV rate limiting.`);
});

els.clearSelectionBtn.addEventListener("click", () => {
  state.selectedIds = [];
  renderEndpoints();
  regenerateCode();
});

els.formatJsonBtn.addEventListener("click", () => {
  try {
    const parsed = JSON.parse(els.specInput.value);
    els.specInput.value = JSON.stringify(parsed, null, 2);
    parseAndRender(false);
    showToast("Prettified JSON");
  } catch {
    showToast("Prettify applies to valid JSON specs");
  }
});

els.clearSpecBtn.addEventListener("click", () => {
  els.specInput.value = "";
  for (const btn of els.presetBtns) btn.classList.remove("active");
  parseAndRender(true);
});

els.fileUploadInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  els.specInput.value = text;
  for (const btn of els.presetBtns) btn.classList.remove("active");
  parseAndRender(true);
  showToast(`Imported ${file.name}`);
  els.fileUploadInput.value = "";
});

for (const tab of els.fileTabs) {
  tab.addEventListener("click", () => {
    state.activeFile = tab.dataset.file;
    for (const t of els.fileTabs) t.classList.toggle("active", t === tab);
    if (state.bundle) {
      renderCodePreview(state.bundle.files[state.activeFile] || "");
    }
  });
}

els.copyFileBtn.addEventListener("click", () => {
  if (!state.bundle) return;
  copyToClipboard(state.bundle.files[state.activeFile] || "", state.activeFile);
});

els.downloadFileBtn.addEventListener("click", () => {
  if (!state.bundle) return;
  const basename = state.activeFile.split("/").pop() || "output.txt";
  downloadTextFile(basename, state.bundle.files[state.activeFile] || "");
  showToast(`Saved ${basename}`);
});

els.copyBundleBtn.addEventListener("click", () => {
  if (!state.bundle) return;
  copyToClipboard(state.bundle.bundleJson, "JSON Bundle");
});

els.downloadBundleBtn.addEventListener("click", () => {
  if (!state.bundle || !state.parsedSpec) return;
  const filename = `${state.parsedSpec.slug}-bundle.json`;
  downloadTextFile(filename, state.bundle.bundleJson, "application/json;charset=utf-8");
  showToast(`Downloaded ${filename}`);
});

els.openProModalBtn.addEventListener("click", () => {
  openProModal();
});

els.closeProModalBtn.addEventListener("click", closeProModal);
els.proModal.addEventListener("click", (e) => {
  if (e.target === els.proModal) closeProModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !els.proModal.classList.contains("hidden")) {
    closeProModal();
  }
});

// Boot with Stripe Payments preset
loadPreset("stripe");
