import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { RepoStatus } from "../shared/repos";
import { scanReposRpc } from "../shared/repos";

// Folders never worth walking into: build output, dependencies, caches.
const SKIP = new Set([
  "node_modules", "dist", "build", "out", "target", "vendor", "coverage",
  "__pycache__", "venv", ".venv", "site-packages",
]);
const MAX_REPOS = 300;
const CONCURRENCY = 6;
const TTL_MS = 10_000;
const GIT_TIMEOUT_MS = 15_000;

const cache = new Map<string, { at: number; status: RepoStatus }>();

function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args],
      {
        cwd,
        timeout: GIT_TIMEOUT_MS,
        maxBuffer: 32 * 1024 * 1024,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" },
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    );
  });
}

async function isRepo(dir: string): Promise<boolean> {
  try {
    await fs.access(path.join(dir, ".git"));
    return true;
  } catch {
    return false;
  }
}

/** Repos at or below `root`, up to `depth` levels. A repo's own subfolders are not searched,
 *  except the root's. Hidden folders, symlinks and OneDrive mounts are skipped. */
async function findRepos(root: string, depth: number): Promise<{ repos: string[]; truncated: boolean }> {
  const repos: string[] = [];
  if (await isRepo(root)) repos.push(root);
  let level: string[] = [root];
  for (let d = 1; d <= depth && level.length > 0; d++) {
    const next: string[] = [];
    for (const dir of level) {
      let entries: import("node:fs").Dirent[];
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
        const name = entry.name;
        if (name.startsWith(".") || SKIP.has(name) || name.startsWith("OneDrive")) continue;
        const child = path.join(dir, name);
        if (await isRepo(child)) {
          repos.push(child);
          if (repos.length >= MAX_REPOS) return { repos, truncated: true };
        } else {
          next.push(child);
        }
      }
    }
    level = next;
  }
  return { repos, truncated: false };
}

async function repoStatus(root: string, dir: string, fresh: boolean): Promise<RepoStatus> {
  const hit = cache.get(dir);
  const rel = path.relative(root, dir) || ".";
  if (!fresh && hit && Date.now() - hit.at < TTL_MS) return { ...hit.status, rel };
  let status: RepoStatus;
  try {
    let branch = "";
    let detached = false;
    try {
      branch = (await git(dir, ["symbolic-ref", "-q", "--short", "HEAD"])).trim();
    } catch {
      detached = true;
      branch = (await git(dir, ["rev-parse", "--short", "HEAD"]).catch(() => "")).trim() || "(no commits)";
    }
    let upstream = false;
    let ahead = 0;
    let behind = 0;
    try {
      const counts = (await git(dir, ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"])).trim();
      const [a, b] = counts.split(/\s+/).map(Number);
      upstream = true;
      ahead = a || 0;
      behind = b || 0;
    } catch {
      // No upstream branch (or no commits): leave the counts at 0.
    }
    const porcelain = await git(dir, ["status", "--porcelain", "--untracked-files=normal"]);
    const changed = porcelain.split("\n").filter((line) => line.length > 0).length;
    status = { rel, path: dir, branch, detached, upstream, ahead, behind, changed, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message.split("\n")[0] : String(error);
    status = { rel, path: dir, branch: "", detached: false, upstream: false, ahead: 0, behind: 0, changed: 0, error: message };
  }
  cache.set(dir, { at: Date.now(), status });
  return status;
}

export async function scanRepos({ root, depth, fresh }: RpcInput<typeof scanReposRpc>): Promise<RpcOutput<typeof scanReposRpc>> {
  const resolved = path.resolve(root);
  const found = await findRepos(resolved, depth ?? 2);
  const results: RepoStatus[] = new Array(found.repos.length);
  let next = 0;
  async function worker() {
    while (next < found.repos.length) {
      const index = next++;
      results[index] = await repoStatus(resolved, found.repos[index], fresh === true);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, found.repos.length) }, worker));
  return { root: resolved, repos: results, truncated: found.truncated, scannedAt: new Date().toISOString() };
}
