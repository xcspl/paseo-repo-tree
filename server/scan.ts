import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { CommitSummary, RepoStatus } from "../shared/repos";
import { commitDetailRpc, listDirRpc, repoCommitsRpc, repoDetailRpc, scanReposRpc } from "../shared/repos";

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

export async function repoStatus(root: string, dir: string, fresh: boolean): Promise<RepoStatus> {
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

const MAX_ENTRIES = 2000;
const MAX_FILES = 2000;

export async function listDir({ dir }: RpcInput<typeof listDirRpc>): Promise<RpcOutput<typeof listDirRpc>> {
  const resolved = path.resolve(dir);
  let names: import("node:fs").Dirent[] = [];
  try {
    names = await fs.readdir(resolved, { withFileTypes: true });
  } catch {
    return { dir: resolved, entries: [], truncated: false };
  }
  const truncated = names.length > MAX_ENTRIES;
  const kept = names.filter((entry) => entry.name !== ".git").slice(0, MAX_ENTRIES);
  const entries = await Promise.all(
    kept.map(async (entry) => {
      const full = path.join(resolved, entry.name);
      let isDir = entry.isDirectory();
      if (entry.isSymbolicLink()) {
        isDir = await fs.stat(full).then((st) => st.isDirectory(), () => false);
      }
      const isRepoDir = isDir && !entry.isSymbolicLink() ? await isRepo(full) : false;
      return { name: entry.name, path: full, kind: isDir ? ("dir" as const) : ("file" as const), isRepo: isRepoDir };
    }),
  );
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
  entries.sort((a, b) => (a.kind === b.kind ? byName(a, b) : a.kind === "dir" ? -1 : 1));
  return { dir: resolved, entries, truncated };
}

export async function repoDetail({ repo, fresh }: RpcInput<typeof repoDetailRpc>): Promise<RpcOutput<typeof repoDetailRpc>> {
  const resolved = path.resolve(repo);
  const status = await repoStatus(path.dirname(resolved), resolved, fresh === true);
  const files: Record<string, string> = {};
  let filesTruncated = false;
  try {
    const out = await git(resolved, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=normal"]);
    const records = out.split("\0").filter((record) => record.length > 3);
    filesTruncated = records.length > MAX_FILES;
    for (const record of records.slice(0, MAX_FILES)) {
      files[record.slice(3).replace(/\/$/, "")] = record.slice(0, 2);
    }
  } catch {
    // Leave files empty; status.error carries the reason.
  }
  return { status, files, filesTruncated };
}

const MAX_DIFF_CHARS = 65_536;
const commitsCache = new Map<string, { at: number; limit: number; commits: CommitSummary[]; error: string | null }>();

export async function repoCommits({
  repo,
  limit = 30,
  fresh,
}: RpcInput<typeof repoCommitsRpc>): Promise<RpcOutput<typeof repoCommitsRpc>> {
  const resolved = path.resolve(repo);
  const hit = commitsCache.get(resolved);
  if (!fresh && hit && hit.limit >= limit && Date.now() - hit.at < TTL_MS) {
    return { repo: resolved, commits: hit.commits.slice(0, limit), error: hit.error };
  }
  try {
    const out = await git(resolved, [
      "log",
      `-n`,
      String(limit),
      "--format=%H%x00%h%x00%s%x00%an%x00%aI%x00%at%x1e",
    ]);
    const commits: CommitSummary[] = [];
    for (const raw of out.split("\x1e")) {
      const record = raw.trim();
      if (!record) continue;
      const [hash = "", shortHash = "", subject = "", author = "", dateIso = "", unixStr = "0"] = record.split("\0");
      if (!hash) continue;
      const timestampMs = (Number(unixStr) || 0) * 1000;
      commits.push({ hash, shortHash, subject, author, dateIso, timestampMs });
    }
    commitsCache.set(resolved, { at: Date.now(), limit, commits, error: null });
    return { repo: resolved, commits, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message.split("\n")[0] : String(error);
    if (message.includes("does not have any commits yet") || message.includes("bad default revision")) {
      commitsCache.set(resolved, { at: Date.now(), limit, commits: [], error: null });
      return { repo: resolved, commits: [], error: null };
    }
    return { repo: resolved, commits: [], error: message };
  }
}

export async function commitDetail({
  repo,
  hash,
}: RpcInput<typeof commitDetailRpc>): Promise<RpcOutput<typeof commitDetailRpc>> {
  const resolved = path.resolve(repo);
  if (!/^[0-9a-f]{4,64}$/i.test(hash)) {
    return {
      repo: resolved, hash, shortHash: hash.slice(0, 7), subject: "", body: "",
      author: "", dateIso: "", files: [], diff: "", truncated: false, error: "Invalid commit hash",
    };
  }
  try {
    const metaOut = await git(resolved, ["show", "--no-patch", "--format=%H%x00%h%x00%s%x00%b%x00%an%x00%aI", hash]);
    const [fullHash = hash, shortHash = hash.slice(0, 7), subject = "", body = "", author = "", dateIso = ""] =
      metaOut.split("\0");
    const filesOut = await git(resolved, ["diff-tree", "--no-commit-id", "--name-status", "-r", "--root", hash]);
    const files = filesOut
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const tab = line.indexOf("\t");
        if (tab === -1) return { status: "M", path: line };
        return { status: line.slice(0, tab).trim(), path: line.slice(tab + 1).trim() };
      });
    const rawDiff = await git(resolved, ["show", "--format=", "--patch", hash]);
    const truncated = rawDiff.length > MAX_DIFF_CHARS;
    const diff = truncated ? rawDiff.slice(0, MAX_DIFF_CHARS) : rawDiff;
    return {
      repo: resolved, hash: fullHash.trim(), shortHash: shortHash.trim(),
      subject: subject.trim(), body: body.trim(), author: author.trim(), dateIso: dateIso.trim(),
      files, diff, truncated, error: null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message.split("\n")[0] : String(error);
    return {
      repo: resolved, hash, shortHash: hash.slice(0, 7), subject: "", body: "",
      author: "", dateIso: "", files: [], diff: "", truncated: false, error: message,
    };
  }
}
