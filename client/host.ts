import type { PluginClientContext } from "@getpaseo/plugin/client";

/** The client context, kept so panels can reach APIs that newer Paseo versions add. */
let current: PluginClientContext | null = null;

export function setClient(client: PluginClientContext) {
  current = client;
}

interface LayoutLike {
  open(target: { panelId: string; params?: Record<string, unknown> }, options?: Record<string, unknown>): unknown;
}

/** Paseo 0.18.3+ exposes `client.workspaceLayout(workspaceId)`; older hosts return null. */
export function workspaceLayout(workspaceId: string): LayoutLike | null {
  const fn = (current as unknown as { workspaceLayout?: (id: string) => LayoutLike } | null)?.workspaceLayout;
  if (typeof fn !== "function") return null;
  try {
    return fn.call(current, workspaceId);
  } catch {
    return null;
  }
}
