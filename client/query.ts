import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { scanReposRpc } from "../shared/repos";

/** One shared query per folder: the panel and every sidebar badge for that folder reuse it. */
export function useRepoScan(root: string | null | undefined, refetchInterval: number) {
  const scan = useRpc(scanReposRpc);
  return useQuery({
    queryKey: ["subrepos", root],
    queryFn: () => scan({ root: root as string }),
    enabled: Boolean(root),
    refetchInterval,
    staleTime: 5_000,
  });
}

export function useRepoScanFresh() {
  return useRpc(scanReposRpc);
}
