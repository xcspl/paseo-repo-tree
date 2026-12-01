import type { PluginClientContext } from "@getpaseo/plugin/client";
import { ReposBadge } from "./client/badge";
import { ReposPanel } from "./client/panel";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addWorkspacePanel({
      id: "repos",
      title: "Repos",
      icon: "GitBranch",
      locations: ["explorer", "workspace"],
      Component: ReposPanel,
    }),
  ];
  if (typeof client.addWorkspaceRowBadgeItem === "function") {
    removers.push(
      client.addWorkspaceRowBadgeItem({ id: "repos", title: "Subfolder repos", icon: "GitBranch", Component: ReposBadge }),
    );
  }
  return () => removers.forEach((remove) => remove());
}
