# herdr-plugin-plugman

Interactive TUI plugin manager (`Plugman`) for [Herdr](https://herdr.dev) TUI plugins (`herdr plugin`).

Manage installed & locally linked Herdr TUI plugins from a popup: list plugins, check GitHub commits for updates, update single or all outdated plugins, enable/disable, install from `owner/repo`, uninstall/unlink, and browse community `topic:herdr-plugin` repositories.

![Plugman](preview.png)

> Looking for the Herdr Desktop (`herdr-app`) mod manager? See [`JeongSoonMin/herdr-modman`](https://github.com/JeongSoonMin/herdr-modman).

## Prerequisites

- [Herdr](https://herdr.dev) TUI (`herdr` CLI)
- Node.js 20+

## Install

```sh
herdr plugin install JeongSoonMin/herdr-plugin-plugman
```

### Keybinding (`~/.config/herdr/config.toml`)

```toml
[[keys.command]]
key = "prefix+shift+e"
type = "plugin_action"
command = "jeongsoonmin.plugman.open"
description = "Plugman split pane"
```

> Note: `jeongsoonmin.plugman.open` opens Plugman in a right-hand split pane by default (use `jeongsoonmin.plugman.open-popup` for a modal popup). `herdr plugin install` does not automatically register keybindings, so after adding the block above to `~/.config/herdr/config.toml`, run `herdr server reload-config` (or press `prefix+shift+r`), or invoke directly without a keybinding via `herdr plugin action invoke jeongsoonmin.plugman.open`.

## Keybindings (Inside TUI)

| Tab | Key | Action |
| --- | --- | --- |
| Global | `Tab`, `1`, `2` | Switch `Installed` / `Discover` tab |
| Installed | `↑/↓`, `j/k` | Select plugin |
| Installed | `Space`, `e` | Enable / Disable plugin |
| Installed | `c` | Check all GitHub plugins for updates |
| Installed | `u` / `U` | Update selected / Update all outdated |
| Installed | `i` | Install `owner/repo[/subdir]` |
| Installed | `x`, `d` | Uninstall GitHub plugin / Unlink local plugin |
| Installed | `o` / `/` / `r` | Open repo in browser / Filter / Reload |
| Discover | `i`, `Enter` | Install selected `herdr-plugin` repo |
| Discover | `/` / `o` / `r` | Search GitHub / Open repo / Reload |
| Global | `q`, `Esc` | Close popup |

## Standalone Usage

```sh
node bin/plugman.mjs        # interactive TUI
node bin/plugman.mjs --once # print installed plugins summary
node bin/plugman.mjs --once --json
```

## License

Licensed under the [MIT License](LICENSE).
