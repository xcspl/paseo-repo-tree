Repo Tree is a file tree that shows git status. It suits a workspace that is a folder of projects, such as `~/code` with a dozen repositories in it, where Paseo's own Files tree shows no git information for the repos inside.

## What you see

- **Repo Tree panel** in the Explorer (open it with *Open Repo Tree* in the Command Center). It looks and browses like the Files tree. A repository folder shows its branch and marks for commits ahead of upstream (`↑n`), behind (`↓n`), no upstream branch (`⊘`) and changed files (`●n`). A plain folder that contains repositories shows how many it holds and how many need attention. Inside a repository, changed files are coloured and lettered: `M` modified, `U` untracked, `A` added, `D` deleted; folders with changes get a dot.
- **History pane** at the bottom of the panel shows recent commits (short hash, 24-hour local time, author) for any repository selected from the dropdown or by clicking a git repo folder in the tree. Hovering previews the commit subject and clicking opens a modal with the full message, changed files, and diff.
- **Sidebar badges** under a workspace that holds two or more repositories: how many have changes, how many are ahead or behind, or `N clean`.

Clicking a folder expands it; the expanded folders are remembered per tab. Clicking a file opens it in Paseo's editor on Paseo 0.18.3 and later; on older versions it copies the file's path. Long-press any row to copy its path.

## How it works

The daemon finds repositories (folders containing `.git`) up to three levels below the workspace folder for the roll-ups and badges, skipping hidden folders, symlinks, `node_modules` and similar build or dependency folders, and folders whose name starts with `OneDrive`. Deeper repositories get their status when you browse to them. For each repository it runs `git symbolic-ref`, `git rev-list --left-right --count HEAD...@{upstream}` and `git status --porcelain` with optional locks off, six at a time, cached for 10 seconds. Open folders refresh every 15 to 20 seconds; the refresh button rescans immediately.

## Requirements and limits

- `git` on the daemon's PATH. Paseo 0.18.2 or later.
- Ahead and behind counts compare against the upstream branch as last fetched. The plugin never fetches, pulls or writes to a repository, and it is a viewer: no rename, move or delete.
- It reads only local files and git state and sends nothing over the network.
