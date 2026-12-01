import type { PluginWorkspaceRowBadgeItemProps } from "@getpaseo/plugin/client";
import { useWorkspace } from "@getpaseo/plugin/client";
import { WorkspaceRowBadge } from "@getpaseo/plugin/client/ui";
import { useRepoScan } from "./query";

/** Under a workspace that holds several repos: how many have changes, and how many are ahead. */
export function ReposBadge({ workspaceId }: PluginWorkspaceRowBadgeItemProps) {
  const root = useWorkspace(workspaceId, (workspace) => workspace.directory);
  const { data } = useRepoScan(root, 30_000);
  const repos = data?.repos ?? [];
  if (repos.length < 2) return null; // A single repo is covered by Paseo's own git status.
  const dirty = repos.filter((repo) => repo.changed > 0).length;
  const ahead = repos.filter((repo) => repo.ahead > 0).length;
  const behind = repos.filter((repo) => repo.behind > 0).length;
  if (!dirty && !ahead && !behind) return <WorkspaceRowBadge icon="GitBranch" label={`${repos.length} clean`} tone="muted" />;
  return (
    <>
      {dirty > 0 && <WorkspaceRowBadge icon="GitBranch" label={`${dirty} changed`} tone="warning" accessibilityLabel={`${dirty} of ${repos.length} repos have changes`} />}
      {ahead > 0 && <WorkspaceRowBadge label={`↑${ahead}`} tone="success" accessibilityLabel={`${ahead} repos ahead of upstream`} />}
      {behind > 0 && <WorkspaceRowBadge label={`↓${behind}`} tone="danger" accessibilityLabel={`${behind} repos behind upstream`} />}
    </>
  );
}
