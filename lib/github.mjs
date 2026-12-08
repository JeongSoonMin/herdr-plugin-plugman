const GH_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "herdr-plugin-plugman",
};

export async function checkPluginUpdate(plugin, deps = {}) {
  if (!plugin) {
    return { status: "unknown", latestSha: null, incomingCommits: [], error: "No plugin" };
  }
  if (plugin.sourceKind === "local") {
    return { status: "local", latestSha: null, incomingCommits: [], error: null };
  }
  if (plugin.sourceKind !== "github" || !plugin.owner || !plugin.repo) {
    return { status: "unknown", latestSha: null, incomingCommits: [], error: "Missing GitHub source" };
  }

  const fetchFn = deps.fetchFn ?? fetch;
  const params = new URLSearchParams({ per_page: "5" });
  if (plugin.ref) params.set("sha", plugin.ref);
  if (plugin.subdir) params.set("path", plugin.subdir);

  const url = `https://api.github.com/repos/${plugin.owner}/${plugin.repo}/commits?${params.toString()}`;
  try {
    const res = await fetchFn(url, {
      headers: GH_HEADERS,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        status: "unknown",
        latestSha: null,
        incomingCommits: [],
        error: `GitHub HTTP ${res.status}`,
      };
    }
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) {
      return { status: "unknown", latestSha: null, incomingCommits: [], error: "No commits returned" };
    }
    const latestSha = String(list[0].sha || "");
    const installed = String(plugin.resolvedCommit || "");
    const incomingCommits = [];
    for (const c of list) {
      if (installed && c.sha === installed) break;
      incomingCommits.push({
        sha: String(c.sha || "").slice(0, 7),
        message: String(c.commit?.message || "").split("\n")[0],
      });
    }
    const outdated = Boolean(installed && latestSha && latestSha !== installed);
    return {
      status: outdated ? "outdated" : installed ? "up_to_date" : "unknown",
      latestSha,
      incomingCommits: outdated ? incomingCommits : [],
      error: null,
    };
  } catch (err) {
    return {
      status: "unknown",
      latestSha: null,
      incomingCommits: [],
      error: String(err?.message ?? err),
    };
  }
}

export async function discoverMarketplace(query = "", deps = {}) {
  const fetchFn = deps.fetchFn ?? fetch;
  const qTerm = String(query ?? "").trim();
  const q = qTerm ? `topic:herdr-plugin ${qTerm}` : "topic:herdr-plugin";
  const url = `https://api.github.com/search/repositories?${new URLSearchParams({
    q,
    sort: "stars",
    order: "desc",
    per_page: "30",
  }).toString()}`;

  const res = await fetchFn(url, {
    headers: GH_HEADERS,
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`GitHub Search HTTP ${res.status}`);
  }
  const data = await res.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  return items.map((repo) => ({
    fullName: repo.full_name,
    description: repo.description || "",
    stars: Number(repo.stargazers_count) || 0,
    updatedAt: repo.pushed_at || repo.updated_at || "",
    htmlUrl: repo.html_url || `https://github.com/${repo.full_name}`,
  }));
}
