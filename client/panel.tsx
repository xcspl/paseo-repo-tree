import type { PluginPanelProps, PluginWorkspacePanelParams } from "@getpaseo/plugin/client";
import { useTabState, useWorkspace } from "@getpaseo/plugin/client";
import { copyText, Icon, Loading, Modal, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { Pressable, Text, View, type ViewStyle } from "react-native";
import { z } from "zod";
import type { CommitSummary, Entry, RepoStatus } from "../shared/repos";
import { workspaceLayout } from "./host";
import { useCommitDetail, useDirListing, useRepoCommits, useRepoDetail, useRepoScan, useRpcs } from "./query";

type Props = PluginPanelProps<PluginWorkspacePanelParams>;
type Theme = Props["theme"];

const INDENT = 12;
const tabSchema = z.object({
  expanded: z.array(z.string()),
  selectedRepo: z.string().optional(),
  historyOpen: z.boolean().optional(),
});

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
  toggle(path: string, selectAsRepo?: boolean): void;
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
  const [state, setState] = useTabState(tab, tabSchema, { expanded: [], historyOpen: true });
  const [refreshing, setRefreshing] = useState(false);
  const expanded = useMemo(() => new Set(state.expanded), [state.expanded]);

  const repos = scan.data?.repos ?? [];
  const statusByPath = useMemo(() => new Map(repos.map((repo) => [repo.path, repo])), [repos]);
  const rootIsRepo = Boolean(root && statusByPath.has(root));
  const rootDetail = useRepoDetail(rootIsRepo ? (root as string) : null, rootIsRepo);
  const selectedRepoPath = useMemo(() => {
    if (state.selectedRepo && statusByPath.has(state.selectedRepo)) return state.selectedRepo;
    return repos[0]?.path ?? null;
  }, [state.selectedRepo, statusByPath, repos]);

  const toggle = useCallback(
    (path: string, selectAsRepo = false) => {
      const next = new Set(expanded);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      setState({
        ...state,
        expanded: [...next],
        ...(selectAsRepo ? { selectedRepo: path } : {}),
      });
    },
    [expanded, setState, state],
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
      await queryClient.invalidateQueries({ queryKey: ["repo-tree", "commits"] });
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
        <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={{ paddingVertical: 4 }}>
          <Children dir={root} depth={0} repo={rootIsRepo ? { root, files: rootDetail.data?.files ?? {} } : null} />
        </ScrollView>
      </TreeContext.Provider>
      <HistorySection
        theme={theme}
        compact={layout.compact}
        repos={repos}
        selectedRepoPath={selectedRepoPath}
        onSelectRepo={(repoPath) => setState({ ...state, selectedRepo: repoPath })}
        open={state.historyOpen !== false}
        onToggleOpen={() => setState({ ...state, historyOpen: state.historyOpen === false })}
      />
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
        onPress={() => (isDir ? tree.toggle(entry.path, entry.isRepo) : tree.openFile(entry.path))}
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

function formatCommitTime24(timestampMs: number): string {
  if (!timestampMs) return "";
  const d = new Date(timestampMs);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return `${hh}:${mm}`;
  const dd = String(d.getDate()).padStart(2, "0");
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mo} ${hh}:${mm}`;
}

function repoLabel(repo: RepoStatus): string {
  return repo.rel === "." ? "root" : repo.rel;
}

function HistorySection({
  theme,
  compact,
  repos,
  selectedRepoPath,
  onSelectRepo,
  open,
  onToggleOpen,
}: {
  theme: Theme;
  compact: boolean;
  repos: RepoStatus[];
  selectedRepoPath: string | null;
  onSelectRepo(repoPath: string): void;
  open: boolean;
  onToggleOpen(): void;
}) {
  const c = theme.colors;
  const [menuOpen, setMenuOpen] = useState(false);
  const [hoveredCommit, setHoveredCommit] = useState<CommitSummary | null>(null);
  const [activeCommit, setActiveCommit] = useState<CommitSummary | null>(null);

  const selected = repos.find((r) => r.path === selectedRepoPath) ?? repos[0] ?? null;
  const commitsQuery = useRepoCommits(selected?.path ?? null, open && Boolean(selected));
  const commits = commitsQuery.data?.commits ?? [];

  return (
    <View
      style={{
        flexShrink: 0,
        maxHeight: open ? "48%" : undefined,
        borderTopWidth: 1,
        borderTopColor: c.border,
        backgroundColor: c.surface0,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: compact ? 10 : 12,
          paddingVertical: 6,
          borderBottomWidth: open ? 1 : 0,
          borderBottomColor: c.border,
        }}
      >
        <Pressable
          onPress={onToggleOpen}
          accessibilityRole="button"
          accessibilityLabel={open ? "Collapse History" : "Expand History"}
          style={{ flexDirection: "row", alignItems: "center", gap: 4, outlineWidth: 0 } as unknown as ViewStyle}
        >
          <Icon name={open ? "ChevronDown" : "ChevronRight"} size={12} color={c.foregroundMuted} />
          <Text style={{ fontSize: 10, letterSpacing: 0.8, fontWeight: "700", color: c.foregroundMuted }}>HISTORY</Text>
        </Pressable>

        {repos.length > 0 && selected ? (
          <Pressable
            onPress={() => setMenuOpen((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel="Select repository for commit history"
            style={(state) => {
              const hovered = (state as { hovered?: boolean }).hovered;
              return {
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: c.border,
                backgroundColor: hovered || menuOpen ? c.surface1 : c.surface0,
                outlineWidth: 0,
              } as unknown as ViewStyle;
            }}
          >
            <Icon name="GitBranch" size={11} color={c.foregroundMuted} />
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, color: c.foreground }}>
              {repoLabel(selected)}
            </Text>
            <Icon name={menuOpen ? "ChevronUp" : "ChevronDown"} size={11} color={c.foregroundMuted} />
          </Pressable>
        ) : (
          <Text style={{ flex: 1, fontSize: 12, color: c.foregroundMuted }} numberOfLines={1}>
            No repos
          </Text>
        )}
      </View>

      {open && menuOpen && repos.length > 0 ? (
        <ScrollView
          style={{ maxHeight: 150, borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: c.surface1 }}
          contentContainerStyle={{ paddingVertical: 4 }}
        >
          {repos.map((repo) => {
            const isSelected = repo.path === selected?.path;
            return (
              <Pressable
                key={repo.path}
                onPress={() => {
                  onSelectRepo(repo.path);
                  setMenuOpen(false);
                }}
                style={(state) => {
                  const hovered = (state as { hovered?: boolean }).hovered;
                  return {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    paddingHorizontal: compact ? 10 : 12,
                    paddingVertical: 5,
                    backgroundColor: isSelected ? c.surface2 : hovered ? c.surface0 : "transparent",
                    outlineWidth: 0,
                  } as unknown as ViewStyle;
                }}
              >
                <Icon name="FolderGit2" size={12} color={isSelected ? c.accent : c.foregroundMuted} />
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, fontSize: 12, color: c.foreground, fontWeight: isSelected ? "600" : "400" }}
                >
                  {repoLabel(repo)}
                </Text>
                <Text numberOfLines={1} style={{ fontSize: 11, color: c.foregroundMuted }}>
                  {repo.branch}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {open ? (
        <>
          <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ paddingVertical: 3 }}>
            {!selected ? (
              <Text style={{ paddingHorizontal: 12, paddingVertical: 8, fontSize: 12, color: c.foregroundMuted }}>
                No git repositories found.
              </Text>
            ) : commitsQuery.isLoading ? (
              <View style={{ padding: 10 }}>
                <Loading />
              </View>
            ) : commitsQuery.data?.error ? (
              <Text style={{ paddingHorizontal: 12, paddingVertical: 8, fontSize: 12, color: c.statusDanger }}>
                {commitsQuery.data.error}
              </Text>
            ) : commits.length === 0 ? (
              <Text style={{ paddingHorizontal: 12, paddingVertical: 8, fontSize: 12, color: c.foregroundMuted }}>
                No commits yet.
              </Text>
            ) : (
              commits.map((commit) => (
                <CommitRow
                  key={commit.hash}
                  theme={theme}
                  compact={compact}
                  commit={commit}
                  onHoverChange={(hovering) =>
                    setHoveredCommit((prev) => (hovering ? commit : prev?.hash === commit.hash ? null : prev))
                  }
                  onPress={() => setActiveCommit(commit)}
                />
              ))
            )}
          </ScrollView>

          {hoveredCommit ? (
            <View
              style={{
                borderTopWidth: 1,
                borderTopColor: c.border,
                backgroundColor: c.surface1,
                paddingHorizontal: compact ? 10 : 12,
                paddingVertical: 5,
              }}
            >
              <Text numberOfLines={2} style={{ fontSize: 11, lineHeight: 15, color: c.foreground }}>
                {hoveredCommit.subject}
              </Text>
            </View>
          ) : null}
        </>
      ) : null}

      <CommitModal
        theme={theme}
        repo={selected?.path ?? null}
        repoName={selected ? repoLabel(selected) : ""}
        commit={activeCommit}
        onClose={() => setActiveCommit(null)}
      />
    </View>
  );
}

function CommitRow({
  theme,
  compact,
  commit,
  onHoverChange,
  onPress,
}: {
  theme: Theme;
  compact: boolean;
  commit: CommitSummary;
  onHoverChange(hovering: boolean): void;
  onPress(): void;
}) {
  const c = theme.colors;
  const when = formatCommitTime24(commit.timestampMs);
  const webTooltipProps = { title: `${commit.shortHash} · ${commit.author} — ${commit.subject}` } as Record<string, unknown>;
  return (
    <Pressable
      onPress={onPress}
      onHoverIn={() => onHoverChange(true)}
      onHoverOut={() => onHoverChange(false)}
      accessibilityRole="button"
      accessibilityLabel={`${commit.shortHash}, ${when}, ${commit.author}, ${commit.subject}`}
      {...webTooltipProps}
      style={(state) => {
        const hovered = (state as { hovered?: boolean }).hovered;
        return {
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: compact ? 10 : 12,
          minHeight: compact ? 30 : 24,
          backgroundColor: hovered || state.pressed ? c.surface1 : "transparent",
          outlineWidth: 0,
        } as unknown as ViewStyle;
      }}
    >
      <Icon name="GitCommitHorizontal" size={12} color={c.foregroundMuted} />
      <Text
        style={{
          fontSize: 12,
          fontFamily: "monospace",
          color: c.foreground,
          flexShrink: 0,
        }}
        numberOfLines={1}
      >
        {commit.shortHash}
      </Text>
      <Text
        style={{
          fontSize: 11,
          color: c.foregroundMuted,
          fontVariant: ["tabular-nums"],
          marginLeft: 8,
          flexShrink: 0,
        }}
        numberOfLines={1}
      >
        {when}
      </Text>
      <Text
        style={{
          flex: 1,
          fontSize: 11,
          color: c.foregroundMuted,
          textAlign: "right",
        }}
        numberOfLines={1}
      >
        {commit.author}
      </Text>
    </Pressable>
  );
}

function CommitModal({
  theme,
  repo,
  repoName,
  commit,
  onClose,
}: {
  theme: Theme;
  repo: string | null;
  repoName: string;
  commit: CommitSummary | null;
  onClose(): void;
}) {
  const c = theme.colors;
  const toast = useToast();
  const open = Boolean(commit && repo);
  const detailQuery = useCommitDetail(repo, commit?.hash ?? null, open);
  const detail = detailQuery.data;

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={commit ? `${repoName} · ${commit.shortHash}` : "Commit"}
      icon={<Icon name="GitCommitHorizontal" size={16} color={c.foreground} />}
    >
      <Modal.Content>
        {commit ? (
          <View style={{ gap: 12 }}>
            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 15, fontWeight: "600", color: c.foreground }}>{detail?.subject || commit.subject}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <Text style={{ fontSize: 12, color: c.foregroundMuted }}>
                  {detail?.author || commit.author} · {formatCommitTime24(commit.timestampMs)}
                </Text>
                <Pressable
                  onPress={() => void copyText(commit.hash).then(() => toast.show(`Copied ${commit.shortHash}`))}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    paddingHorizontal: 6,
                    paddingVertical: 2,
                    borderRadius: 4,
                    backgroundColor: c.surface1,
                    outlineWidth: 0,
                  } as unknown as ViewStyle}
                >
                  <Text style={{ fontSize: 11, fontFamily: "monospace", color: c.foregroundMuted }}>{commit.hash.slice(0, 12)}</Text>
                  <Icon name="Copy" size={11} color={c.foregroundMuted} />
                </Pressable>
              </View>
            </View>

            {detail?.body ? (
              <Text style={{ fontSize: 13, lineHeight: 18, color: c.foreground }}>{detail.body}</Text>
            ) : null}

            {detailQuery.isLoading ? (
              <Loading />
            ) : detail?.error ? (
              <Text style={{ fontSize: 12, color: c.statusDanger }}>{detail.error}</Text>
            ) : detail ? (
              <>
                {detail.files.length > 0 ? (
                  <View style={{ gap: 4 }}>
                    <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.6, color: c.foregroundMuted }}>
                      {`FILES (${detail.files.length})`}
                    </Text>
                    <View style={{ borderRadius: 6, borderWidth: 1, borderColor: c.border, padding: 8, gap: 4, backgroundColor: c.surface1 }}>
                      {detail.files.map((f) => (
                        <View key={`${f.status}:${f.path}`} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: "700",
                              fontFamily: "monospace",
                              width: 16,
                              color:
                                f.status.startsWith("A")
                                  ? c.statusSuccess
                                  : f.status.startsWith("D")
                                    ? c.statusDanger
                                    : c.statusWarning,
                            }}
                          >
                            {f.status}
                          </Text>
                          <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, fontFamily: "monospace", color: c.foreground }}>
                            {f.path}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {detail.diff ? (
                  <View style={{ gap: 4 }}>
                    <Text style={{ fontSize: 11, fontWeight: "700", letterSpacing: 0.6, color: c.foregroundMuted }}>
                      DIFF{detail.truncated ? " (TRUNCATED)" : ""}
                    </Text>
                    <ScrollView
                      horizontal
                      style={{
                        maxHeight: 340,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: c.border,
                        backgroundColor: c.surface1,
                        padding: 8,
                      }}
                    >
                      <Text style={{ fontSize: 11, lineHeight: 16, fontFamily: "monospace", color: c.foreground }}>
                        {detail.diff}
                      </Text>
                    </ScrollView>
                  </View>
                ) : null}
              </>
            ) : null}
          </View>
        ) : null}
      </Modal.Content>
    </Modal>
  );
}
