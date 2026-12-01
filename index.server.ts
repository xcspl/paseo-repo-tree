import type { PluginServerContext } from "@getpaseo/plugin/server";
import { listDir, repoDetail, scanRepos } from "./server/scan";
import { listDirRpc, repoDetailRpc, scanReposRpc } from "./shared/repos";

export default function contribute(server: PluginServerContext) {
  server.handle(scanReposRpc, scanRepos);
  server.handle(listDirRpc, listDir);
  server.handle(repoDetailRpc, repoDetail);
  return () => {};
}
