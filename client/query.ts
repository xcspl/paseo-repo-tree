import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { listDirRpc, repoDetailRpc, scanReposRpc } from "../shared/repos";

/** One shared scan per folder: the tree's roll-ups and every sidebar badge reuse it. */
export function useRepoScan(root: string | null | undefined, refetchInterval: number) {
  const scan = useRpc(scanReposRpc);
  return useQuery({
    queryKey: ["repo-tree", "scan", root],
    queryFn: () => scan({ root: root as string, depth: 3 }),
    enabled: Boolean(root),
    refetchInterval,
    staleTime: 5_000,
  });
}

export function useDirListing(dir: string, enabled: boolean) {
  const list = useRpc(listDirRpc);
  return useQuery({
    queryKey: ["repo-tree", "list", dir],
    queryFn: () => list({ dir }),
    enabled,
    refetchInterval: enabled ? 20_000 : false,
    staleTime: 5_000,
  });
}

export function useRepoDetail(repo: string | null, enabled: boolean) {
  const detail = useRpc(repoDetailRpc);
  return useQuery({
    queryKey: ["repo-tree", "detail", repo],
    queryFn: () => detail({ repo: repo as string }),
    enabled: enabled && Boolean(repo),
    refetchInterval: enabled ? 15_000 : false,
    staleTime: 5_000,
  });
}

export function useRpcs() {
  return { scan: useRpc(scanReposRpc), detail: useRpc(repoDetailRpc) };
}
