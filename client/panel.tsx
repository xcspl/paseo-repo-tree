import type { PluginPanelProps, PluginWorkspacePanelParams } from "@getpaseo/plugin/client";
import { useTabState, useWorkspace } from "@getpaseo/plugin/client";
import { copyText, Icon, Loading, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { z } from "zod";
import type { Entry, RepoStatus } from "../shared/repos";
import { workspaceLayout } from "./host";
import { useDirListing, useRepoDetail, useRepoScan, useRpcs } from "./query";

type Props = PluginPanelProps<PluginWorkspacePanelParams>;
type Theme = Props["theme"];

const INDENT = 12;
const tabSchema = z.object({ expanded: z.array(z.string()) });

interface RepoContext {
  root: string;
  files: Record<string, string>;
}

interface TreeContextValue {
  theme: Theme;
  compact: boolean;
  workspaceId: string;
  root: string;
  statusByPath: Map<string, RepoStatus>;
  repos: RepoStatus[];
  expanded: Set<string>;
  toggle(path: string): void;
  openFile(path: string): void;
  copy(path: string): void;
}

const TreeContext = createContext<TreeContextValue | null>(null);
function useTree() {
  const value = useContext(TreeContext);
  if (!value) throw new Error("TreeContext missing");
  return value;
}

export function ReposPanel({ theme, layout, workspaceId, tab }: Props) {
  const root = useWorkspace(workspaceId, (workspace) => workspace.directory);
  const scan = useRepoScan(root, 15_000);
  const rpcs = useRpcs();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [state, setState] = useTabState(tab, tabSchema, { expanded: [] });
  const [refreshing, setRefreshing] = useState(false);
  const expanded = useMemo(() => new Set(state.expanded), [state.expanded]);

  const repos = scan.data?.repos ?? [];
  const statusByPath = useMemo(() => new Map(repos.map((repo) => [repo.path, repo])), [repos]);
  const rootIsRepo = Boolean(root && statusByPath.has(root));
  const rootDetail = useRepoDetail(rootIsRepo ? (root as string) : null, rootIsRepo);

  const toggle = useCallback(
    (path: string) => {
      const next = new Set(expanded);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      setState({ expanded: [...next] });
    },
    [expanded, setState],
  );

  const copy = useCallback(
    (path: string) => void copyText(path).then(() => toast.show(`Copied ${path}`)),
    [toast],
  );

  const openFile = useCallback(
    (path: string) => {
      const layoutHandle = workspaceLayout(workspaceId);
      if (layoutHandle) {
        try {
          layoutHandle.open({ panelId: "paseo/file", params: { path } });
          return;
        } catch {
          // Fall through to copying the path.
        }
      }
      void copyText(path).then(() => toast.show("Path copied. Opening files from this tree needs Paseo 0.18.3."));
    },
    [workspaceId, toast],
  );

  async function refresh() {
    if (!root) return;
    setRefreshing(true);
    try {
      const data = await rpcs.scan({ root, depth: 3, fresh: true });
      queryClient.setQueryData(["repo-tree", "scan", root], data);
      await queryClient.invalidateQueries({ queryKey: ["repo-tree", "list"] });
      await queryClient.invalidateQueries({ queryKey: ["repo-tree", "detail"] });
    } catch {
      toast.error("Could not refresh");
    } finally {
      setRefreshing(false);
    }
  }

  const s = useMemo(() => headerStyles(theme, layout.compact), [theme, layout.compact]);
  if (!root) return <View style={s.screen}><Text style={s.muted}>No folder for this workspace.</Text></View>;

  const dirty = repos.filter((repo) => repo.error || repo.changed > 0 || repo.ahead > 0 || repo.behind > 0).length;
  const value: TreeContextValue = {
    theme, compact: layout.compact, workspaceId, root, statusByPath, repos, expanded, toggle, openFile, copy,
  };

  return (
    <View style={s.screen}>
      <View style={s.header}>
        <Text style={s.summary} numberOfLines={1}>
          {scan.isLoading ? "Scanning repos…" : `${repos.length} repos · ${dirty} need attention`}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh" onPress={() => void refresh()} disabled={refreshing} hitSlop={6}>
          <Icon name="RefreshCw" size={13} color={refreshing ? theme.colors.foregroundMuted : theme.colors.foreground} />
        </Pressable>
      </View>
      <TreeContext.Provider value={value}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 4 }}>
          <Children dir={root} depth={0} repo={rootIsRepo ? { root, files: rootDetail.data?.files ?? {} } : null} />
        </ScrollView>
      </TreeContext.Provider>
    </View>
  );
}

function Children({ dir, depth, repo }: { dir: string; depth: number; repo: RepoContext | null }) {
  const { theme } = useTree();
  const listing = useDirListing(dir, true);
  if (listing.isLoading) {
    return <View style={{ paddingLeft: 8 + depth * INDENT + 18, paddingVertical: 4 }}><Loading /></View>;
  }
  const entries = listing.data?.entries ?? [];
  if (entries.length === 0) {
    return <Text style={{ paddingLeft: 8 + depth * INDENT + 18, paddingVertical: 3, fontSize: 12, color: theme.colors.foregroundMuted }}>Empty</Text>;
  }
  return (
    <>
      {entries.map((entry) => (
        <Row key={entry.path} entry={entry} depth={depth} repo={repo} />
      ))}
      {listing.data?.truncated && (
        <Text style={{ paddingLeft: 8 + depth * INDENT + 18, fontSize: 12, color: theme.colors.foregroundMuted }}>Showing the first 2000 items</Text>
      )}
    </>
  );
}

function Row({ entry, depth, repo }: { entry: Entry; depth: number; repo: RepoContext | null }) {
  const tree = useTree();
  const { theme } = tree;
  const isDir = entry.kind === "dir";
  const open = isDir && tree.expanded.has(entry.path);
  // Entering a nested repo: its own changed files take over from the outer repo's.
  const detail = useRepoDetail(entry.isRepo ? entry.path : null, entry.isRepo && open);
  const innerRepo: RepoContext | null = entry.isRepo
    ? { root: entry.path, files: detail.data?.files ?? {} }
    : repo;

  const fileCode = !entry.isRepo && repo ? changeCodeFor(repo, entry, isDir) : null;
  const s = rowStyles(theme, tree.compact);
  const nameColor = fileCode ? codeColor(theme, fileCode) : theme.colors.foreground;

  return (
    <>
      <Pressable
        onPress={() => (isDir ? tree.toggle(entry.path) : tree.openFile(entry.path))}
        onLongPress={() => tree.copy(entry.path)}
        accessibilityRole="button"
        accessibilityLabel={entry.name}
        style={(state) => [s.row, { paddingLeft: 8 + depth * INDENT }, (state as { hovered?: boolean }).hovered && s.hover]}
      >
        {isDir ? (
          <Icon name={open ? "ChevronDown" : "ChevronRight"} size={14} color={theme.colors.foregroundMuted} />
        ) : (
          <View style={{ width: 14 }} />
        )}
        <Icon
          name={entry.isRepo ? "FolderGit2" : isDir ? (open ? "FolderOpen" : "Folder") : "File"}
          size={14}
          color={entry.isRepo ? theme.colors.accent : theme.colors.foregroundMuted}
        />
        <Text style={[s.name, { color: nameColor }]} numberOfLines={1}>{entry.name}</Text>
        <View style={s.marks}>
          {entry.isRepo ? (
            <RepoMarks path={entry.path} fallback={detail.data?.status ?? null} />
          ) : isDir && !repo ? (
            <RollUp dir={entry.path} />
          ) : fileCode ? (
            <Text style={[s.code, { color: codeColor(theme, fileCode) }]}>{codeLetter(fileCode)}</Text>
          ) : null}
        </View>
      </Pressable>
      {open && <Children dir={entry.path} depth={depth + 1} repo={innerRepo} />}
    </>
  );
}

/** Branch and ahead/behind/no-upstream/changed marks on a repo folder. */
function RepoMarks({ path, fallback }: { path: string; fallback: RepoStatus | null }) {
  const tree = useTree();
  const known = tree.statusByPath.get(path) ?? fallback;
  // Repos deeper than the scan: fetch their status when they come into view.
  const detail = useRepoDetail(path, !known);
  const status = known ?? detail.data?.status ?? null;
  const { theme } = tree;
  const s = rowStyles(theme, tree.compact);
  if (!status) return null;
  if (status.error) return <Text style={[s.mark, { color: theme.colors.statusDanger }]} numberOfLines={1}>error</Text>;
  return (
    <>
      <Text style={[s.branch, { color: theme.colors.foregroundMuted }]} numberOfLines={1}>{status.branch}</Text>
      {status.ahead > 0 && <Text style={[s.mark, { color: theme.colors.statusSuccess }]}>↑{status.ahead}</Text>}
      {status.behind > 0 && <Text style={[s.mark, { color: theme.colors.statusDanger }]}>↓{status.behind}</Text>}
      {!status.upstream && <Text style={[s.mark, { color: theme.colors.foregroundMuted }]}>⊘</Text>}
      {status.changed > 0 && <Text style={[s.mark, { color: theme.colors.statusWarning }]}>●{status.changed}</Text>}
    </>
  );
}

/** On a plain folder outside any repo: how many repos inside it need attention. */
function RollUp({ dir }: { dir: string }) {
  const tree = useTree();
  const prefix = dir.endsWith("/") ? dir : `${dir}/`;
  const inside = tree.repos.filter((repo) => repo.path.startsWith(prefix));
  if (inside.length === 0) return null;
  const changed = inside.filter((repo) => repo.changed > 0 || repo.error).length;
  const ahead = inside.filter((repo) => repo.ahead > 0).length;
  const behind = inside.filter((repo) => repo.behind > 0).length;
  const { theme } = tree;
  const s = rowStyles(theme, tree.compact);
  return (
    <>
      <Text style={[s.branch, { color: theme.colors.foregroundMuted }]}>{inside.length} repo{inside.length === 1 ? "" : "s"}</Text>
      {ahead > 0 && <Text style={[s.mark, { color: theme.colors.statusSuccess }]}>↑{ahead}</Text>}
      {behind > 0 && <Text style={[s.mark, { color: theme.colors.statusDanger }]}>↓{behind}</Text>}
      {changed > 0 && <Text style={[s.mark, { color: theme.colors.statusWarning }]}>●{changed}</Text>}
    </>
  );
}

/** The porcelain code for a file, or for a folder that contains changed files. */
function changeCodeFor(repo: RepoContext, entry: Entry, isDir: boolean): string | null {
  const rel = entry.path.slice(repo.root.length + 1);
  if (!rel) return null;
  const own = repo.files[rel];
  if (own) return own;
  if (!isDir) return null;
  const prefix = `${rel}/`;
  for (const key of Object.keys(repo.files)) if (key.startsWith(prefix)) return "dir";
  return null;
}

function codeLetter(code: string): string {
  if (code === "dir") return "●";
  if (code === "??") return "U";
  const c = code.trim()[0] ?? "M";
  return c === "R" || c === "C" ? "M" : c;
}

function codeColor(theme: Theme, code: string): string {
  if (code === "dir") return theme.colors.statusWarning;
  if (code === "??" || code.includes("A")) return theme.colors.statusSuccess;
  if (code.includes("D")) return theme.colors.statusDanger;
  return theme.colors.statusWarning;
}

function headerStyles(theme: Theme, compact: boolean) {
  return {
    screen: { flex: 1, backgroundColor: theme.colors.surface0 },
    header: {
      flexDirection: "row" as const, alignItems: "center" as const, gap: 8,
      paddingHorizontal: compact ? 10 : 12, paddingVertical: 6,
      borderBottomWidth: 1, borderBottomColor: theme.colors.border,
    },
    summary: { flex: 1, color: theme.colors.foregroundMuted, fontSize: 12 },
    muted: { color: theme.colors.foregroundMuted, padding: 12 },
  };
}

function rowStyles(theme: Theme, compact: boolean) {
  return {
    row: {
      flexDirection: "row" as const, alignItems: "center" as const, gap: 6,
      paddingRight: 10, minHeight: compact ? 32 : 26,
      // No browser focus ring on tree rows (it drew an accent line after a click).
      outlineWidth: 0,
    },
    hover: { backgroundColor: theme.colors.surface1 },
    name: { fontSize: 13, flexShrink: 1 },
    marks: { flexDirection: "row" as const, alignItems: "center" as const, gap: 6, marginLeft: "auto" as const, paddingLeft: 8, flexShrink: 1 },
    mark: { fontSize: 12 },
    branch: { fontSize: 12, marginRight: 4 },
    code: { fontSize: 12, fontWeight: "600" as const, width: 12, textAlign: "center" as const },
  };
}
