import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const repoStatusSchema = z.object({
  /** Path relative to the scanned root ("." for the root itself). */
  rel: z.string(),
  path: z.string(),
  branch: z.string(),
  detached: z.boolean(),
  /** False when the branch has no upstream; ahead/behind are then 0. */
  upstream: z.boolean(),
  ahead: z.number(),
  behind: z.number(),
  /** Changed, staged and untracked files (`git status --porcelain` lines). */
  changed: z.number(),
  error: z.string().nullable(),
});

export type RepoStatus = z.infer<typeof repoStatusSchema>;

export const scanReposRpc = defineRpc({
  name: "repotree.scan",
  input: z.object({
    root: z.string(),
    /** How many folder levels below the root to look for repos (default 2). */
    depth: z.number().int().min(0).max(4).optional(),
    /** Ignore cached results. */
    fresh: z.boolean().optional(),
  }),
  output: z.object({
    root: z.string(),
    repos: z.array(repoStatusSchema),
    truncated: z.boolean(),
    scannedAt: z.string(),
  }),
});

export const entrySchema = z.object({
  name: z.string(),
  /** Absolute path. */
  path: z.string(),
  kind: z.enum(["dir", "file"]),
  isRepo: z.boolean(),
});
export type Entry = z.infer<typeof entrySchema>;

/** One folder's children, folders first, then files, each sorted by name. */
export const listDirRpc = defineRpc({
  name: "repotree.list",
  input: z.object({ dir: z.string() }),
  output: z.object({ dir: z.string(), entries: z.array(entrySchema), truncated: z.boolean() }),
});

/** Status of the given repos; with `files`, also each changed file's porcelain code. */
export const repoDetailRpc = defineRpc({
  name: "repotree.detail",
  input: z.object({ repo: z.string(), fresh: z.boolean().optional() }),
  output: z.object({
    status: repoStatusSchema,
    /** Path relative to the repo → two-letter porcelain code (e.g. " M", "??", "A "). */
    files: z.record(z.string(), z.string()),
    filesTruncated: z.boolean(),
  }),
});

export const commitSummarySchema = z.object({
  hash: z.string(),
  shortHash: z.string(),
  subject: z.string(),
  author: z.string(),
  dateIso: z.string(),
  timestampMs: z.number(),
});

export type CommitSummary = z.infer<typeof commitSummarySchema>;

export const repoCommitsRpc = defineRpc({
  name: "repotree.commits",
  input: z.object({
    repo: z.string(),
    limit: z.number().int().min(1).max(100).optional(),
    fresh: z.boolean().optional(),
  }),
  output: z.object({
    repo: z.string(),
    commits: z.array(commitSummarySchema),
    error: z.string().nullable(),
  }),
});

export const commitFileSchema = z.object({
  status: z.string(),
  path: z.string(),
});

export const commitDetailRpc = defineRpc({
  name: "repotree.commit-detail",
  input: z.object({
    repo: z.string(),
    hash: z.string(),
  }),
  output: z.object({
    repo: z.string(),
    hash: z.string(),
    shortHash: z.string(),
    subject: z.string(),
    body: z.string(),
    author: z.string(),
    dateIso: z.string(),
    files: z.array(commitFileSchema),
    diff: z.string(),
    truncated: z.boolean(),
    error: z.string().nullable(),
  }),
});
