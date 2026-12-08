#!/usr/bin/env node
import process from "node:process";
import {
  BG,
  BOLD,
  DIM,
  FG,
  RESET,
  drawScreen,
  enterAltScreen,
  leaveAltScreen,
  padRight,
  truncateAnsi,
  truncatePlain,
} from "../lib/ansi.mjs";
import { checkPluginUpdate, discoverMarketplace } from "../lib/github.mjs";
import {
  disablePlugin,
  enablePlugin,
  installPlugin,
  listPlugins,
  openInBrowser,
  removePlugin,
  updatePlugin,
} from "../lib/herdr-cli.mjs";

const args = new Set(process.argv.slice(2));
const ONCE = args.has("--once");
const JSON_OUT = args.has("--json");

const state = {
  tab: "installed", // "installed" | "discover"
  plugins: [],
  updatesById: {},
  discoverItems: [],
  discoverLoaded: false,
  filterQuery: "",
  discoverQuery: "",
  selectedIdx: 0,
  selectedDiscoverIdx: 0,
  busy: false,
  herdrMissing: false,
  error: null,
  statusMsg: null, // { level, text }
  prompt: null, // { kind: "confirm" | "input", ... }
};

function setStatus(level, text) {
  state.statusMsg = { level, text };
}

function filteredPlugins() {
  const q = state.filterQuery.trim().toLowerCase();
  if (!q) return state.plugins;
  return state.plugins.filter((p) =>
    `${p.name} ${p.pluginId} ${p.spec} ${p.description}`.toLowerCase().includes(q)
  );
}

function clampSelection() {
  const list = filteredPlugins();
  state.selectedIdx = list.length ? Math.max(0, Math.min(list.length - 1, state.selectedIdx)) : 0;
  state.selectedDiscoverIdx = state.discoverItems.length
    ? Math.max(0, Math.min(state.discoverItems.length - 1, state.selectedDiscoverIdx))
    : 0;
}

async function reloadPlugins() {
  state.busy = true;
  try {
    state.plugins = await listPlugins();
    state.herdrMissing = false;
    state.error = null;
    clampSelection();
  } catch (err) {
    const msg = String(err?.message ?? err);
    state.herdrMissing = /enoent|not found/i.test(msg);
    state.error = state.herdrMissing
      ? "herdr CLI not found on PATH (set HERDR_BIN_PATH or run inside Herdr TUI)."
      : msg;
  } finally {
    state.busy = false;
  }
}

async function runUpdateChecks() {
  if (!state.plugins.length) return;
  setStatus("info", `Checking updates for ${state.plugins.length} plugin(s)…`);
  const results = await Promise.all(
    state.plugins.map(async (p) => [p.pluginId, await checkPluginUpdate(p)])
  );
  let outdated = 0;
  for (const [id, info] of results) {
    state.updatesById[id] = info;
    if (info.status === "outdated") outdated++;
  }
  setStatus(
    outdated > 0 ? "info" : "success",
    outdated > 0 ? `${outdated} update(s) available.` : "All GitHub plugins are up to date."
  );
}

async function loadDiscover(query = "") {
  state.busy = true;
  try {
    state.discoverItems = await discoverMarketplace(query);
    state.discoverLoaded = true;
    clampSelection();
    setStatus("info", `Found ${state.discoverItems.length} plugin(s) tagged herdr-plugin.`);
  } catch (err) {
    setStatus("error", `Discover failed: ${String(err?.message ?? err)}`);
  } finally {
    state.busy = false;
  }
}

function buildLines(cols, rows) {
  const visible = filteredPlugins();
  const outdatedCount = Object.values(state.updatesById).filter((u) => u?.status === "outdated").length;

  const tabBar = `  ${state.tab === "installed" ? `${BOLD}${FG.cyan}[1:Installed (${state.plugins.length})]${RESET}` : `${DIM}1:Installed (${state.plugins.length})${RESET}`}  ${state.tab === "discover" ? `${BOLD}${FG.cyan}[2:Discover]${RESET}` : `${DIM}2:Discover${RESET}`}`;
  const updBadge = outdatedCount > 0 ? `  ${FG.yellow}${outdatedCount} update(s)${RESET}` : "";
  const filterBadge =
    state.tab === "installed" && state.filterQuery
      ? `  ${FG.magenta}filter:${state.filterQuery}${RESET}`
      : state.tab === "discover" && state.discoverQuery
        ? `  ${FG.magenta}search:${state.discoverQuery}${RESET}`
        : "";

  const lines = [
    `${BOLD}${FG.brightWhite} Plugman${RESET}${tabBar}${updBadge}${filterBadge}`,
    `${FG.gray}${"─".repeat(Math.max(1, cols))}${RESET}`,
  ];

  if (state.tab === "installed") {
    if (state.error) {
      lines.push(` ${FG.red}${state.error}${RESET}`);
    } else if (visible.length === 0) {
      lines.push(` ${DIM}${state.plugins.length ? "No plugins match filter." : "No Herdr plugins installed yet. Press [2] to discover or [i] to install."}${RESET}`);
    } else {
      const showDetail = rows >= 10;
      const listHeight = Math.max(1, rows - (showDetail ? 8 : 5));
      const start = Math.max(0, Math.min(state.selectedIdx - Math.floor(listHeight / 2), visible.length - listHeight));
      const slice = visible.slice(start, start + listHeight);

      for (let i = 0; i < slice.length; i++) {
        const idx = start + i;
        const p = slice[i];
        const sel = idx === state.selectedIdx;
        const prefix = sel ? BG.selected : "";
        const upd = state.updatesById[p.pluginId];

        let icon = `${FG.green}●${RESET}`;
        if (!p.enabled) icon = `${FG.gray}○${RESET}`;
        else if (p.sourceKind === "local") icon = `${FG.blue}◈${RESET}`;
        else if (upd?.status === "outdated") icon = `${FG.yellow}●${RESET}`;

        const sha = p.resolvedCommit ? p.resolvedCommit.slice(0, 7) : p.sourceKind === "local" ? "local" : "–";
        const updTag = upd?.status === "outdated" ? ` ${FG.yellow}↑${upd.latestSha.slice(0, 7)}${RESET}${prefix}` : "";
        const nameW = Math.max(14, Math.min(24, Math.floor(cols * 0.28)));
        const specW = Math.max(14, cols - nameW - 28);

        lines.push(
          `${prefix} ${sel ? `${FG.cyan}▸${RESET}${prefix}` : " "} ${icon}${prefix} ${padRight(truncatePlain(p.name, nameW), nameW)} ${DIM}v${padRight(truncatePlain(p.version, 8), 8)} ${padRight(truncatePlain(p.spec || p.pluginId, specW), specW)} ${sha}${RESET}${prefix}${updTag}${RESET}`
        );
      }

      if (showDetail) {
        const selected = visible[state.selectedIdx];
        while (lines.length < rows - 6) lines.push("");
        lines.push(`${FG.gray}${"─".repeat(Math.max(1, cols))}${RESET}`);
        if (selected) {
          const upd = state.updatesById[selected.pluginId];
          const actNames = selected.actions.map((a) => a.id).join(", ") || "none";
          lines.push(
            ` ${BOLD}${selected.name}${RESET} ${DIM}(${selected.pluginId}) · ${selected.enabled ? "enabled" : "disabled"} · actions: ${actNames}${RESET}`
          );
          if (upd?.status === "outdated" && upd.incomingCommits.length) {
            const top = upd.incomingCommits[0];
            lines.push(` ${FG.yellow}Update:${RESET} ${top.sha} ${truncatePlain(top.message, cols - 18)}`);
          } else {
            lines.push(` ${DIM}${truncatePlain(selected.description || "No description", cols - 2)}${RESET}`);
          }
        }
      }
    }
  } else {
    const installedSpecs = new Set(state.plugins.map((p) => p.spec.toLowerCase()));
    if (!state.discoverLoaded) {
      lines.push(` ${DIM}Loading topic:herdr-plugin repositories from GitHub…${RESET}`);
    } else if (state.discoverItems.length === 0) {
      lines.push(` ${DIM}No repositories found.${RESET}`);
    } else {
      const listHeight = Math.max(1, rows - 5);
      const start = Math.max(0, Math.min(state.selectedDiscoverIdx - Math.floor(listHeight / 2), state.discoverItems.length - listHeight));
      const slice = state.discoverItems.slice(start, start + listHeight);

      for (let i = 0; i < slice.length; i++) {
        const idx = start + i;
        const item = slice[i];
        const sel = idx === state.selectedDiscoverIdx;
        const prefix = sel ? BG.selected : "";
        const installed = installedSpecs.has(item.fullName.toLowerCase());
        const tag = installed ? `${FG.green}[installed]${RESET}${prefix}` : `${FG.yellow}★${item.stars}${RESET}${prefix}`;
        const nameW = Math.max(18, Math.min(32, Math.floor(cols * 0.36)));
        const descW = Math.max(10, cols - nameW - 18);

        lines.push(
          `${prefix} ${sel ? `${FG.cyan}▸${RESET}${prefix}` : " "} ${padRight(truncatePlain(item.fullName, nameW), nameW)} ${padRight(tag, 12)} ${DIM}${truncatePlain(item.description, descW)}${RESET}`
        );
      }
    }
  }

  while (lines.length < rows - 3) lines.push("");
  lines.push(`${FG.gray}${"─".repeat(Math.max(1, cols))}${RESET}`);

  if (state.prompt) {
    if (state.prompt.kind === "confirm") {
      lines.push(` ${FG.yellow}${state.prompt.message}${RESET} ${BOLD}[y/N]${RESET}`);
    } else {
      lines.push(` ${FG.cyan}${state.prompt.label}:${RESET} ${state.prompt.value}${BOLD}_${RESET}  ${DIM}(Enter confirm · Esc cancel)${RESET}`);
    }
  } else if (state.statusMsg) {
    const col = state.statusMsg.level === "error" ? FG.red : state.statusMsg.level === "success" ? FG.green : FG.cyan;
    lines.push(` ${col}${truncatePlain(state.statusMsg.text, cols - 2)}${RESET}`);
  } else {
    lines.push("");
  }

  const help =
    state.tab === "installed"
      ? "[↑↓] nav · [space] on/off · [c] chk · [u/U] upd · [i] inst · [x] rm · [o] · [q]"
      : "[↑↓] nav · [i/Enter] install · [o] open · [/] search · [r] reload · [1/2] · [q]";
  lines.push(` ${DIM}${truncatePlain(help, cols - 2)}${RESET}`);
  return lines;
}

if (ONCE) {
  await reloadPlugins();
  if (JSON_OUT) {
    console.log(JSON.stringify({ plugins: state.plugins, error: state.error }, null, 2));
  } else {
    const cols = process.stdout.columns || Number(process.env.COLUMNS) || 88;
    const rows = process.stdout.rows || Number(process.env.LINES) || 26;
    console.log(buildLines(cols, rows).slice(0, rows).map((l) => truncateAnsi(l, cols)).join("\n"));
  }
  process.exit(0);
}

function render() {
  const cols = process.stdout.columns || 88;
  const rows = process.stdout.rows || 30;
  drawScreen(buildLines(cols, rows), rows, cols);
}

function cleanupAndExit(code = 0) {
  try {
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
  } catch {}
  leaveAltScreen();
  process.exit(code);
}

process.on("SIGINT", () => cleanupAndExit(0));
process.on("SIGTERM", () => cleanupAndExit(0));
process.on("SIGWINCH", render);

enterAltScreen();
render();

if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", async (chunk) => {
    if (chunk === "\x03") cleanupAndExit(0);

    if (state.prompt) {
      if (state.prompt.kind === "confirm") {
        const cb = state.prompt.onConfirm;
        state.prompt = null;
        const yes = chunk.toLowerCase() === "y";
        if (!yes) setStatus("info", "Cancelled");
        if (cb) await cb(yes);
        render();
        return;
      }
      if (chunk === "\x1b") {
        state.prompt = null;
        setStatus("info", "Cancelled");
        render();
      } else if (chunk === "\r" || chunk === "\n") {
        const val = state.prompt.value;
        const cb = state.prompt.onSubmit;
        state.prompt = null;
        await cb(val);
        render();
      } else if (chunk === "\x7f" || chunk === "\b") {
        state.prompt.value = state.prompt.value.slice(0, -1);
        render();
      } else if (chunk >= " " && chunk !== "\x7f") {
        state.prompt.value += chunk;
        render();
      }
      return;
    }

    const low = chunk.toLowerCase();
    if (chunk === "\x1b" || low === "q") {
      cleanupAndExit(0);
    } else if (chunk === "\t") {
      state.tab = state.tab === "installed" ? "discover" : "installed";
      render();
      if (state.tab === "discover" && !state.discoverLoaded) {
        await loadDiscover(state.discoverQuery);
        render();
      }
    } else if (chunk === "1") {
      state.tab = "installed";
      render();
    } else if (chunk === "2") {
      state.tab = "discover";
      render();
      if (!state.discoverLoaded) {
        await loadDiscover(state.discoverQuery);
        render();
      }
    } else if (chunk === "\x1b[A" || low === "k") {
      if (state.tab === "installed") {
        state.selectedIdx = Math.max(0, state.selectedIdx - 1);
      } else {
        state.selectedDiscoverIdx = Math.max(0, state.selectedDiscoverIdx - 1);
      }
      render();
    } else if (chunk === "\x1b[B" || low === "j") {
      if (state.tab === "installed") {
        const len = filteredPlugins().length;
        if (len) state.selectedIdx = Math.min(len - 1, state.selectedIdx + 1);
      } else if (state.discoverItems.length) {
        state.selectedDiscoverIdx = Math.min(state.discoverItems.length - 1, state.selectedDiscoverIdx + 1);
      }
      render();
    } else if (chunk === "/") {
      state.prompt = {
        kind: "input",
        label: state.tab === "installed" ? "Filter installed" : "Search GitHub herdr-plugin",
        value: state.tab === "installed" ? state.filterQuery : state.discoverQuery,
        onSubmit: async (val) => {
          if (state.tab === "installed") {
            state.filterQuery = val.trim();
            clampSelection();
          } else {
            state.discoverQuery = val.trim();
            await loadDiscover(state.discoverQuery);
          }
        },
      };
      render();
    } else if (low === "r") {
      if (state.tab === "installed") {
        await reloadPlugins();
        setStatus("info", "Reloaded plugins");
      } else {
        await loadDiscover(state.discoverQuery);
      }
      render();
    } else if (state.tab === "installed") {
      const visible = filteredPlugins();
      const sel = visible[state.selectedIdx];

      if ((chunk === " " || low === "e") && sel) {
        try {
          if (sel.enabled) {
            await disablePlugin(sel.pluginId);
            setStatus("info", `Disabled ${sel.name}`);
          } else {
            await enablePlugin(sel.pluginId);
            setStatus("success", `Enabled ${sel.name}`);
          }
          await reloadPlugins();
        } catch (err) {
          setStatus("error", String(err?.message ?? err));
        }
        render();
      } else if (low === "c") {
        render();
        await runUpdateChecks();
        render();
      } else if (chunk === "u" && sel) {
        try {
          setStatus("info", `Updating ${sel.name}…`);
          render();
          await updatePlugin(sel);
          await reloadPlugins();
          state.updatesById[sel.pluginId] = await checkPluginUpdate(
            state.plugins.find((p) => p.pluginId === sel.pluginId)
          );
          setStatus("success", `Updated ${sel.name}`);
        } catch (err) {
          setStatus("error", String(err?.message ?? err));
        }
        render();
      } else if (chunk === "U") {
        const targets = state.plugins.filter(
          (p) => p.sourceKind === "github" && state.updatesById[p.pluginId]?.status === "outdated"
        );
        if (!targets.length) {
          setStatus("info", "No outdated GitHub plugins found (press [c] to check first).");
          render();
          return;
        }
        state.prompt = {
          kind: "confirm",
          message: `Update ${targets.length} outdated plugin(s)?`,
          onConfirm: async (yes) => {
            if (!yes) return;
            let ok = 0;
            let fail = 0;
            for (const p of targets) {
              try {
                await updatePlugin(p);
                ok++;
              } catch {
                fail++;
              }
            }
            await reloadPlugins();
            await runUpdateChecks();
            setStatus(fail ? "error" : "success", `Updated ${ok} plugin(s)${fail ? `, ${fail} failed` : ""}`);
          },
        };
        render();
      } else if (low === "i") {
        state.prompt = {
          kind: "input",
          label: "Install plugin (owner/repo[/subdir])",
          value: "",
          onSubmit: async (val) => {
            const spec = val.trim();
            if (!spec) return;
            try {
              setStatus("info", `Installing ${spec}…`);
              render();
              await installPlugin(spec);
              await reloadPlugins();
              setStatus("success", `Installed ${spec}`);
            } catch (err) {
              setStatus("error", String(err?.message ?? err));
            }
          },
        };
        render();
      } else if ((low === "x" || low === "d") && sel) {
        const verb = sel.sourceKind === "local" ? "unlink" : "uninstall";
        state.prompt = {
          kind: "confirm",
          message: `${verb} ${sel.name} (${sel.pluginId})?`,
          onConfirm: async (yes) => {
            if (!yes) return;
            try {
              await removePlugin(sel);
              await reloadPlugins();
              setStatus("info", `${verb}ed ${sel.name}`);
            } catch (err) {
              setStatus("error", String(err?.message ?? err));
            }
          },
        };
        render();
      } else if (low === "o" && sel?.owner && sel?.repo) {
        await openInBrowser(`https://github.com/${sel.owner}/${sel.repo}`);
        setStatus("info", `Opened ${sel.owner}/${sel.repo}`);
        render();
      }
    } else if (state.tab === "discover") {
      const item = state.discoverItems[state.selectedDiscoverIdx];
      if ((low === "i" || chunk === "\r" || chunk === "\n") && item) {
        state.prompt = {
          kind: "confirm",
          message: `Install ${item.fullName}?`,
          onConfirm: async (yes) => {
            if (!yes) return;
            try {
              setStatus("info", `Installing ${item.fullName}…`);
              render();
              await installPlugin(item.fullName);
              await reloadPlugins();
              setStatus("success", `Installed ${item.fullName}`);
            } catch (err) {
              setStatus("error", String(err?.message ?? err));
            }
          },
        };
        render();
      } else if (low === "o" && item) {
        await openInBrowser(item.htmlUrl);
        setStatus("info", `Opened ${item.fullName}`);
        render();
      }
    }
  });
}

process.stdout.on("resize", () => render());

await reloadPlugins();
render();
