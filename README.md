# Git Tree for Paseo

A [Paseo](https://paseo.sh) plugin: a file tree that shows git status. Every repository inside the workspace folder, including subfolders, shows its branch, ahead/behind upstream, no upstream and changed files; inside a repo, changed files are marked. It adds a **Git Tree** panel to the Explorer and badges under each workspace in the sidebar.

See [OVERVIEW.md](OVERVIEW.md) for what it shows, how it scans and its limits.

## Install

```bash
paseo plugin add git:OWNER/paseo-git-tree
```

Requires Paseo 0.18.2 or later and `git` on the daemon's PATH. Plugins must be enabled under **Settings → Plugins**.

## Develop

```bash
npm install
npm run typecheck
paseo plugin install "$PWD"
paseo plugin reload paseo-git-tree
```

The plugin has no runtime dependencies; `node_modules` is only for type checking.

## License

MIT
