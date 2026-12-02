import type { PluginServerContext } from "@getpaseo/plugin/server";
import { commitDetail, listDir, repoCommits, repoDetail, scanRepos } from "./server/scan";
import { commitDetailRpc, listDirRpc, repoCommitsRpc, repoDetailRpc, scanReposRpc } from "./shared/repos";

export default function contribute(server: PluginServerContext) {
  server.handle(scanReposRpc, scanRepos);
  server.handle(listDirRpc, listDir);
  server.handle(repoDetailRpc, repoDetail);
  server.handle(repoCommitsRpc, repoCommits);
  server.handle(commitDetailRpc, commitDetail);
  return () => {};
}
