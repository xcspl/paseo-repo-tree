import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useWorkspace } from "@getpaseo/plugin/client";
import { copyText, Icon, Loading, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { RepoStatus } from "../shared/repos";
import { useRepoScan, useRepoScanFresh } from "./query";

export function ReposPanel({ theme, layout, workspaceId }: PluginWorkspacePanelProps) {
  const root = useWorkspace(workspaceId, (workspace) => workspace.directory);
  const query = useRepoScan(root, 15_000);
  const scanFresh = useRepoScanFresh();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [changedOnly, setChangedOnly] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const styles = useMemo(() => {
    const pad = layout.compact ? 10 : 14;
    return {
      screen: { flex: 1, backgroundColor: theme.colors.surface0 },
      header: {
        flexDirection: "row" as const, alignItems: "center" as const, gap: 8,
        paddingHorizontal: pad, paddingVertical: 8,
        borderBottomWidth: 1, borderBottomColor: theme.colors.border,
      },
      summary: { flex: 1, color: theme.colors.foregroundMuted, fontSize: 12 },
      chip: {
        paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1,
        borderColor: theme.colors.border,
      },
      chipOn: { backgroundColor: theme.colors.accent, borderColor: theme.colors.accent },
      chipText: { fontSize: 12, color: theme.colors.foreground },
      chipTextOn: { fontSize: 12, color: theme.colors.accentForeground },
      row: {
        flexDirection: "row" as const, alignItems: "center" as const, gap: 8,
        paddingHorizontal: pad, paddingVertical: 6,
        borderBottomWidth: 1, borderBottomColor: theme.colors.border,
      },
      name: { color: theme.colors.foreground, fontSize: 13, flexShrink: 1 },
      branch: { color: theme.colors.foregroundMuted, fontSize: 12, flexShrink: 1 },
      marks: { flexDirection: "row" as const, gap: 6, marginLeft: "auto" as const },
      ahead: { color: theme.colors.statusSuccess, fontSize: 12 },
      behind: { color: theme.colors.statusDanger, fontSize: 12 },
      noUp: { color: theme.colors.foregroundMuted, fontSize: 12 },
      dirty: { color: theme.colors.statusWarning, fontSize: 12 },
      error: { color: theme.colors.statusDanger, fontSize: 12, flexShrink: 1 },
      empty: { color: theme.colors.foregroundMuted, padding: pad },
    };
  }, [theme, layout.compact]);

  async function refresh() {
    if (!root) return;
    setRefreshing(true);
    try {
      const data = await scanFresh({ root, fresh: true });
      queryClient.setQueryData(["subrepos", root], data);
    } catch {
      toast.error("Could not refresh repo status");
    } finally {
      setRefreshing(false);
    }
  }

  if (!root) return <View style={styles.screen}><Text style={styles.empty}>No folder for this workspace.</Text></View>;
  if (query.isLoading) return <View style={styles.screen}><Loading /></View>;
  if (query.isError) return <View style={styles.screen}><Text style={styles.error}>Scan failed: {String(query.error)}</Text></View>;

  const repos = query.data?.repos ?? [];
  const dirty = repos.filter(needsAttention);
  const shown = changedOnly ? dirty : repos;

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.summary} numberOfLines={1}>
          {repos.length} repo{repos.length === 1 ? "" : "s"} · {dirty.length} need attention
          {query.data?.truncated ? " · list cut at 300" : ""}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => setChangedOnly((value) => !value)}
          style={[styles.chip, changedOnly && styles.chipOn]}
        >
          <Text style={changedOnly ? styles.chipTextOn : styles.chipText}>Changed only</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Refresh" onPress={() => void refresh()} disabled={refreshing}>
          <Icon name="RefreshCw" size={14} color={refreshing ? theme.colors.foregroundMuted : theme.colors.foreground} />
        </Pressable>
      </View>
      <ScrollView style={{ flex: 1 }}>
        {shown.length === 0 ? (
          <Text style={styles.empty}>{changedOnly ? "Every repo is clean and in sync." : "No git repos found here."}</Text>
        ) : (
          shown.map((repo) => (
            <Pressable
              key={repo.path}
              style={styles.row}
              onLongPress={() => void copyText(repo.path).then(() => toast.show(`Copied ${repo.path}`))}
              accessibilityLabel={describe(repo)}
            >
              <Icon name="GitBranch" size={13} color={theme.colors.foregroundMuted} />
              <Text style={styles.name} numberOfLines={1}>{repo.rel}</Text>
              {repo.error ? (
                <Text style={styles.error} numberOfLines={1}>{repo.error}</Text>
              ) : (
                <>
                  <Text style={styles.branch} numberOfLines={1}>{repo.branch}</Text>
                  <View style={styles.marks}>
                    {repo.ahead > 0 && <Text style={styles.ahead}>↑{repo.ahead}</Text>}
                    {repo.behind > 0 && <Text style={styles.behind}>↓{repo.behind}</Text>}
                    {!repo.upstream && <Text style={styles.noUp}>⊘</Text>}
                    {repo.changed > 0 && <Text style={styles.dirty}>●{repo.changed}</Text>}
                  </View>
                </>
              )}
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}

export function needsAttention(repo: RepoStatus): boolean {
  return Boolean(repo.error) || repo.changed > 0 || repo.ahead > 0 || repo.behind > 0;
}

function describe(repo: RepoStatus): string {
  if (repo.error) return `${repo.rel}: ${repo.error}`;
  const parts = [`${repo.rel} on ${repo.branch}`];
  if (repo.ahead) parts.push(`${repo.ahead} ahead`);
  if (repo.behind) parts.push(`${repo.behind} behind`);
  if (!repo.upstream) parts.push("no upstream");
  if (repo.changed) parts.push(`${repo.changed} changed`);
  return parts.join(", ");
}
