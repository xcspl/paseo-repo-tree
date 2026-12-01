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
  name: "subrepos.scan",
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
