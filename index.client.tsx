import type { PluginClientContext } from "@getpaseo/plugin/client";
import { ReposBadge } from "./client/badge";
import { setClient } from "./client/host";
import { ReposPanel } from "./client/panel";

export default function contribute(client: PluginClientContext) {
  setClient(client);
  const removers = [
    client.addWorkspacePanel({
      id: "tree",
      title: "Repo Tree",
      icon: "FolderGit2",
      locations: ["explorer", "workspace"],
      Component: ReposPanel,
    }),
  ];
  removers.push(
    client.addCommandCenterItem({
      id: "open-repo-tree",
      title: "Open Repo Tree",
      icon: "FolderGit2",
      context: "workspace",
      onSelect({ openPanel }) {
        openPanel("tree", { location: "explorer" });
      },
    }),
  );
  if (typeof client.addWorkspaceRowBadgeItem === "function") {
    removers.push(
      client.addWorkspaceRowBadgeItem({ id: "repos", title: "Repo Tree badges", icon: "FolderGit2", Component: ReposBadge }),
    );
  }
  return () => removers.forEach((remove) => remove());
}
