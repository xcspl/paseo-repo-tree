# Repo Tree for Paseo

A [Paseo](https://paseo.sh) plugin: a file tree that shows git status.

Paseo's Files tree shows no git information for repositories inside the workspace folder. Repo Tree browses the same folders and adds it: every repository, including ones in subfolders, shows its branch and whether it is ahead of or behind its upstream, has no upstream, or has uncommitted changes. Plain folders roll up the repositories inside them, and inside a repository the changed files are marked. It is made for workspaces that are a folder of projects, such as `~/code` or a monorepo-style checkout of many repos.

## What it adds

| Where | What |
|---|---|
| **Explorer → Repo Tree** | A file tree like Paseo's Files. Repository folders show `branch ↑ahead ↓behind ⊘(no upstream) ●changed`; plain folders show how many repositories they contain and how many need attention; changed files inside a repository are coloured and lettered `M` modified, `U` untracked, `A` added, `D` deleted, and folders holding changes get a `●`. Clicking a repository folder also selects it in the History section below. |
| **History (bottom pane)** | Collapsible commit history for any repository in the workspace (switch via the repo dropdown or by clicking a git repo in the tree). Each row shows the short commit hash, 24-hour local time, and author; hovering shows the commit subject, and clicking opens a modal with the full message, changed files, and diff. |
| **Sidebar** | Badges under a workspace that holds two or more repositories: `3 changed`, `↑2`, `↓1`, or `N clean`. Toggle them in the sidebar's *Show* menu. |
| **Command Center** | *Open Repo Tree* opens the panel in the Explorer. |

Clicking a folder expands it, and expanded folders are remembered per tab. Clicking a file opens it in Paseo's editor on Paseo 0.18.3 and later; on 0.18.2 it copies the file's path. Long-press a row to copy its path. The ↻ button rescans; otherwise open folders refresh every 15 to 20 seconds.

## Install

```bash
paseo plugin add git:xcspl/paseo-repo-tree
```

Plugins must be enabled under **Settings → Plugins**. Then open a workspace and run **Open Repo Tree** from the Command Center (Ctrl+K / Cmd+K).

Requirements: Paseo 0.18.2 or later and `git` on the daemon's `PATH`. Runs on any OS the Paseo daemon runs on.

## How it works

- The daemon side lists folders on request and finds repositories (folders containing `.git`) up to three levels below the workspace folder for the roll-ups and badges. Hidden folders, symlinks, `node_modules`, build and cache folders, and folders named `OneDrive…` are skipped; deeper repositories get their status when you browse to them.
- For each repository it runs, with optional locks off and no shell:
  `git symbolic-ref -q --short HEAD`, `git rev-list --left-right --count HEAD...@{upstream}`, `git status --porcelain`, and (on demand for the selected History repo) `git log` / `git show` / `git diff-tree`. Six repositories at a time, cached for 10 seconds.
- **Read-only.** It never fetches, pulls, commits or writes to a repository or to your files, and it makes no network requests. Ahead/behind counts are against the upstream as last fetched.

## Develop

```bash
npm install
npm run typecheck
paseo plugin install "$PWD"
paseo plugin reload paseo-repo-tree
```

There are no runtime dependencies; `node_modules` is only for type checking. Server code is in `server/`, the panel and badges in `client/`, and the RPC contracts in `shared/`.

## License

[MIT](LICENSE)
