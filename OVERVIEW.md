Subfolder Repos shows the git state of every repository inside a workspace folder, not only the one at its root. It suits a workspace that is a folder of projects, such as `~/code` with a dozen repos in it.

## What you see

- **Repos panel** in the Explorer (and as a workspace tab): one row per repository with its path, branch, and marks for commits ahead of upstream (`↑n`), behind (`↓n`), no upstream branch (`⊘`) and changed files (`●n`). *Changed only* hides repos that are clean and in sync. Long-press a row to copy its path.
- **Sidebar badges** under a workspace that holds two or more repos: how many have changes (`3 changed`), how many are ahead (`↑2`) or behind (`↓1`), or `N clean` when nothing is pending.

## How it works

The daemon looks for folders containing `.git` up to two levels below the workspace folder. It does not search inside a repo other than the workspace root, and skips hidden folders, symlinks, `node_modules` and similar build or dependency folders, and folders whose name starts with `OneDrive`. A scan stops at 300 repositories.

For each repo it runs `git symbolic-ref`, `git rev-list --left-right --count HEAD...@{upstream}` and `git status --porcelain` with optional locks off, six repos at a time. Results are cached for 10 seconds. The panel refreshes every 15 seconds while it is open and the badges every 30 seconds; the refresh button rescans immediately.

## Requirements and limits

- `git` on the daemon's PATH. Paseo 0.18.2 or later.
- Ahead and behind counts compare against the upstream branch as last fetched. The plugin never fetches, pulls or writes to a repository.
- It reads only local git state and sends nothing over the network.
