# Subfolder Repos for Paseo

A [Paseo](https://paseo.sh) plugin that shows the git state of every repository inside a workspace folder: branch, ahead/behind upstream, no upstream, and changed files. It adds a **Repos** panel to the Explorer and badges under each workspace in the sidebar.

See [OVERVIEW.md](OVERVIEW.md) for what it shows, how it scans and its limits.

## Install

```bash
paseo plugin add git:OWNER/paseo-subrepos
```

Requires Paseo 0.18.2 or later and `git` on the daemon's PATH. Plugins must be enabled under **Settings → Plugins**.

## Develop

```bash
npm install
npm run typecheck
paseo plugin install "$PWD"
paseo plugin reload paseo-subrepos
```

The plugin has no runtime dependencies; `node_modules` is only for type checking.

## License

MIT
