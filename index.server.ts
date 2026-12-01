import type { PluginServerContext } from "@getpaseo/plugin/server";
import { scanRepos } from "./server/scan";
import { scanReposRpc } from "./shared/repos";

export default function contribute(server: PluginServerContext) {
  server.handle(scanReposRpc, scanRepos);
  return () => {};
}
