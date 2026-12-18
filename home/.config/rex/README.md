# Rex preferences

`preferences.json` contains only allowlisted portable preferences. Window
geometry, session data, server identities, device identity, and update history
are never captured or changed by this setup.

- Run `rex-settings apply-live` inside Rex to restore the active pane highlight,
  color, and transition without restarting. Requires one connected local Rex app
  with Remote Control enabled.
- For a full restore, quit Rex before running `dotfiles-install` or `rex-settings apply`.
- After changing Rex settings, run `rex-settings capture`, review the diff in
  `~/dotfiles`, and commit it. Capture writes through the stowed config symlink.
- Run `rex-settings check` to validate the saved preferences without applying them.
- Restart Rex after applying. Install the selected font on each machine; theme
  availability may depend on the installed Rex version.

`Workspace.appearance` is `dark`, so Rex always uses the dark theme regardless
of the macOS appearance. Rex rejects dark themes as `lightThemeID`.

Imported theme data is saved under `Workspace.customThemes` alongside the selected
theme IDs. Applying preferences restores that data before selecting the theme;
no manual import or Remote Control permission is needed to restore it.

The installer applies saved preferences; it does not continuously sync changes
made inside the app. Only the portable keys listed in `bin/rex-settings`
are eligible. Missing keys are left untouched, not deleted or reset.

Saved behavior enables agent session naming, client remote control, developer
mode, automatic server restart, and automatic update checks and updates (checked
every 24 hours). The server uses bundled mode with block-plugin reload disabled.
Tailnet access and web-client origin permissions remain device-local.

`dotfiles-install` links the `rex` CLI bundled inside Rex.app to
`~/.local/bin/rex` and caches its zsh completion in
`~/.local/share/rex/completion.zsh`. Both are skipped silently when Rex is not
installed; rerun `dotfiles-install` after moving or renaming the app.

`init.lua` loads Vim-aware Ctrl-H/J/K/L pane navigation and binds Option-H/L
to the previous/next tab. Run `rex config check` and `rex config reload` after
editing it.

`mux.lua` ports the Herdr plugins:

| Key          | Action                                                               | Herdr equivalent             |
| ------------ | -------------------------------------------------------------------- | ---------------------------- |
| Ctrl-H/J/K/L | `nav`: send the key to Vim (or a nested Herdr), else move pane focus | vim-herdr-navigation         |
| Shift-Cmd-T  | `tab_new_here`: new tab in the focused pane's directory              | new-tab-cwd `prefix+c`       |
| Ctrl-Cmd-T   | `tab_new_first`: new tab in the first pane's directory               | new-tab-cwd `prefix+shift+c` |
| Ctrl-Cmd-U   | `url_choose`: float `bin/rex-url-chooser` over the pane              | url-chooser `prefix+shift+o` |

Neovim's side of Ctrl-H/J/K/L is `nvim/lua/rex_navigation.lua`. The agent
chooser is Agentodon's `agents_choose`. Test with `lua test/rex-mux.test.lua`
and `zsh test/rex-url-chooser.test.zsh`.

`prefix.lua` ports Herdr's Ctrl-B prefix bindings as Rex key sequences (press
Ctrl-B, release, then the key). Rex's own shortcuts are unchanged. Herdr
workspaces map to Rex sessions.

| Keys after Ctrl-B | Action                                                  |
| ----------------- | ------------------------------------------------------- |
| C / Shift-C       | new tab in focused / first pane's directory             |
| N / P, 1–9        | next / previous tab, go to tab N                        |
| Shift-T / Shift-X | rename / close tab                                      |
| V / -             | split right / down                                      |
| X / Z             | close / zoom pane                                       |
| H/J/K/L           | focus pane in that direction                            |
| Shift-H/J/K/L     | swap pane in that direction                             |
| Tab / Shift-Tab   | next / previous pane                                    |
| Shift-P           | rename pane                                             |
| R                 | resize mode (H/J/K/L or arrows, Shift for bigger steps) |
| Shift-N / W       | new session / switch session                            |
| Shift-W / Shift-D | rename / close session                                  |
| G                 | Go to Anything                                          |
| B                 | toggle Agentodon sidebar                                |
| Shift-O           | URL chooser                                             |
| S / Shift-R       | settings / reload config                                |
| Ctrl-B            | send Ctrl-B to the terminal                             |

In resize mode, `=` balances splits and Enter or Escape leaves.
Not ported: layout cycling, copy mode, edit scrollback, new worktree, detach.
Test with `lua test/rex-prefix.test.lua`.

`themes/Catppuccin Macchiato` matches Ghostty's palette, including the cursor-text
override in the Ghostty config. Import it through Rex's Import Theme File action
or, with Remote Control enabled, `rex -C CLIENT do client.theme.import
path="$HOME/.config/rex/themes/Catppuccin Macchiato"`.

## Agentodon

The Agents sidebar is now the standalone **Agentodon** project at
`~/Dev/agentodon`. Its implementation, tests, install instructions, and build
configuration live there, not in dotfiles.

`bin/dotfiles-install-pip.zsh` installs the local checkout with uv and configures
Rex. Set `AGENTODON_SOURCE` to use another checkout location. The generated
machine-specific `agentodon.lua` loader and init backups are Git-ignored.

- Cmd-B starts or toggles Agents in the current window/session.
- Option-J/K navigate agents.
- `agentodon start|stop|show|hide|toggle|inspect|shutdown` manages the service.
- `agentodon setup` safely installs/refreshes Rex integration.

## OpenCode recovery

`dotfiles` links the vendored [opencode-rex](https://github.com/apoorvdarshan/opencode-rex/tree/abc3a48b564ec94c72432c822f1c6306ff1281a1)
package next to `~/.config/opencode/cli.json`. The plugin needs no separate
download or background service. The upstream README describes its defaults;
our configuration enables only these features:

- `resume`: report `opencode --session <id>` to Rex via OSC 7577. Each pane
  restores its visible root conversation. Our local change in `rex-resume.mjs`
  preserves a child session launched explicitly with `--session` or `-s` while
  that child is on screen. Home clears the record. Use this
  with the local shared service; a custom `--server` or `--standalone` target
  is not preserved. Disable this option when OpenCode reports sessions itself.
- `return`: recover the current conversation if an OpenCode service reconnect
  drops the TUI onto Home. Typing or clicking cancels recovery.

OpenCode's `experimental.terminal-results` supplies completion and error
badges. Leave the plugin's `status` and `title` off so `/mute` and Agentodon's
`OC | ` title handling keep working as configured. Pi supports OSC 7577 natively.

From another pane in the same Rex workspace, use `rex block ls --json` and
`rex block call -b <block-id> program_resume_records`. Look for `chosen: true`,
`trusted: true` and the expected session ID. This checks registration without
restarting Rex.

To update, review the new revision, refresh `home/.config/opencode/opencode-rex/`
from its top-level files (including the license and tests), preserve the local
change and its tests in `rex-resume{,.test}.mjs`, update the pinned link above,
and run `node --test home/.config/opencode/opencode-rex/*.test.mjs`.
