import { execFile } from "node:child_process";
import process from "node:process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function defaultExec(command, args = [], options = {}) {
  try {
    const res = await execFileAsync(command, args, {
      timeout: options.timeout ?? 30000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { code: 0, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
  } catch (err) {
    if (typeof err?.code === "number") {
      return { code: err.code, stdout: err.stdout ?? "", stderr: err.stderr ?? "" };
    }
    throw err;
  }
}

export function resolveHerdrBin(binOverride) {
  return binOverride || process.env.HERDR_BIN_PATH || "herdr";
}

export function normalizePluginRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  const src = raw.source ?? {};
  const sourceKind = src.kind || raw.source_kind || "unknown";
  const owner = src.owner || null;
  const repo = src.repo || null;
  const subdir = src.subdir || null;
  const spec =
    sourceKind === "github" && owner && repo
      ? `${owner}/${repo}${subdir ? `/${subdir}` : ""}`
      : src.path || raw.plugin_root || raw.path || "";

  const actions = Array.isArray(raw.actions)
    ? raw.actions.map((a) => ({
        id: a.id || a.action_id || "",
        title: a.title || a.id || "",
      }))
    : [];

  return {
    pluginId: String(raw.plugin_id || raw.id || ""),
    name: String(raw.name || raw.plugin_id || raw.id || "unknown"),
    version: String(raw.version || "?"),
    enabled: Boolean(raw.enabled),
    description: String(raw.description || ""),
    sourceKind,
    owner,
    repo,
    subdir,
    spec,
    resolvedCommit: src.resolved_commit || null,
    ref: src.requested_ref || src.ref || null,
    actions,
  };
}

async function runHerdr(args, deps = {}) {
  const execFn = deps.execFn ?? defaultExec;
  const bin = resolveHerdrBin(deps.bin);
  const res = await execFn(bin, args, { timeout: deps.timeout ?? 60000 });
  if (res.code !== 0) {
    const msg = (res.stderr || res.stdout || `${bin} ${args.join(" ")} exited with ${res.code}`).trim();
    throw new Error(msg);
  }
  return res;
}

export async function listPlugins(deps = {}) {
  const res = await runHerdr(["plugin", "list", "--json"], { ...deps, timeout: 10000 });
  let parsed;
  try {
    parsed = JSON.parse(res.stdout || "[]");
  } catch {
    throw new Error("Invalid JSON from `herdr plugin list --json`");
  }
  const rawList = Array.isArray(parsed?.result?.plugins)
    ? parsed.result.plugins
    : Array.isArray(parsed?.plugins)
      ? parsed.plugins
      : Array.isArray(parsed)
        ? parsed
        : [];
  return rawList.map(normalizePluginRecord).filter(Boolean);
}

export async function enablePlugin(pluginId, deps = {}) {
  await runHerdr(["plugin", "enable", pluginId], deps);
}

export async function disablePlugin(pluginId, deps = {}) {
  await runHerdr(["plugin", "disable", pluginId], deps);
}

export async function installPlugin(spec, deps = {}) {
  const clean = String(spec ?? "").trim();
  if (!clean) throw new Error("Plugin repository spec cannot be empty.");
  await runHerdr(["plugin", "install", clean, "--yes"], { ...deps, timeout: 120000 });
}

export async function updatePlugin(plugin, deps = {}) {
  if (!plugin || plugin.sourceKind !== "github") {
    throw new Error(`"${plugin?.name ?? "plugin"}" is a ${plugin?.sourceKind ?? "local"} plugin — update it from its checkout.`);
  }
  try {
    await runHerdr(["plugin", "update", "--yes", plugin.pluginId], { ...deps, timeout: 120000 });
  } catch (err) {
    const msg = String(err?.message ?? err);
    if (plugin.spec && /unknown|unrecognized|usage:/i.test(msg)) {
      await runHerdr(["plugin", "install", plugin.spec, "--yes"], { ...deps, timeout: 120000 });
      return;
    }
    throw err;
  }
}

export async function removePlugin(plugin, deps = {}) {
  if (!plugin?.pluginId) throw new Error("Missing plugin ID");
  const verb = plugin.sourceKind === "local" ? "unlink" : "uninstall";
  await runHerdr(["plugin", verb, plugin.pluginId], deps);
  return verb;
}

export async function invokeAction(pluginId, actionId, deps = {}) {
  await runHerdr(["plugin", "action", "invoke", `${pluginId}.${actionId}`], deps);
}

export async function openInBrowser(url, deps = {}) {
  if (!url) return;
  const execFn = deps.execFn ?? defaultExec;
  const cmd = process.platform === "darwin" ? "open" : "xdg-open";
  await execFn(cmd, [url], { timeout: 5000 }).catch(() => {});
}
