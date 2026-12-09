---
name: rust-app
description: Use when creating, scaffolding, or working on a Rust app, CLI, daemon, or utility, or when setting up its tooling, CI, or project website.
---

# Rust App

Small, single-purpose Rust tools that are tiny, idle, and honest about what they do.

## Project setup

- Use `edition = "2024"` and keep a lockfile. Run every cargo command with `--locked`.
- Pin tools in `mise.toml`: `hk`, `pkl`, `node = "24"`, `"npm:oxfmt"`, and `stylua` if the project has Lua.
- Optionally add `rust-toolchain.toml` with `channel = "stable"`, `profile = "minimal"`, and the clippy and rustfmt components.
- Check in formatter config such as `.oxfmtrc.json` (tabs, no semicolons, 80 columns) and `.stylua.toml`, so CI formats the same way as local runs.
- Keep a short `AGENTS.md` with the build and test commands and the project's rules: no polling, preserve user state, no publishing without explicit permission.
- Keep `PLAN.md` for verified findings and design. Update it when reality changes.

## Lints

```toml
[lints.rust]
unsafe_op_in_unsafe_fn = "deny"

[lints.clippy]
pedantic = { level = "warn", priority = -1 }
module_name_repetitions = "allow"
missing_errors_doc = "allow"
missing_panics_doc = "allow"
```

- Gate with `cargo clippy --all-targets --locked -- -D warnings`. Fix the code to satisfy a lint. Only add `allow`s for noisy lints across the whole project.

## hk hooks (`hk.pkl`)

- Define a `formatters` mapping: `cargo fmt`, plus `oxfmt` for json, yml, md, astro, and mjs (exclude `site/package-lock.json`), plus `stylua` for Lua.
- Define `checks` as the formatters plus `cargo clippy ... -D warnings` and `hk validate`.
- `pre-commit`: run the formatters with `fix = true` and `stash = "patch-file"`.
- `pre-push`: run `hk check --all` (the repo is small, so check everything) and `cargo test --all-targets --locked`.
- Add `fix` and `check` hooks so that `hk fix` and `hk check` work by hand.

## GitHub Actions

- `check.yml` runs on `[push, pull_request]` with `permissions: contents: read` and a `timeout-minutes` on each job.
  - `lint` job: `actions/checkout`, `dtolnay/rust-toolchain@stable` (rustfmt, clippy), `jdx/mise-action@v5`, then `hk check --all`. CI and local runs share the same checks.
  - `test` job: `cargo test --all-targets --locked`, `cargo build --release --locked`, then run the binary with `--version` as a smoke test. Use a macOS/Linux matrix with `fail-fast: false` only when the code is portable. Add `cargo package --list` when the crate is meant for packaging.
- Use the latest major versions of actions, and bump them when Node runtimes are deprecated.
- `pages.yml`: `withastro/action` with `path: site` and Node 24, then `actions/deploy-pages`. Use `concurrency: github-pages` and the `pages: write` and `id-token: write` permissions. Trigger it on pushes to `main` that touch `site/**`, or make it `workflow_dispatch`-only until the site is ready.
- Optionally add `site.yml`, which runs `npm ci && npm test` in `site/` on changes to `site/**`.

## Efficiency (a core feature, so measure it)

- Release profile: `lto = true`, `codegen-units = 1`, `strip = true`, and `panic = "abort"` when a supervisor such as launchd restarts the process.
- Avoid polling. Use event sources such as run loop callbacks, kqueue, blocking `accept`, or a snapshot followed by events. Only wake when something happens.
- Keep dependencies minimal:
  - Turn off `default-features` and list only the `objc2-*` features you need.
  - Replace heavy crates when a small amount of code will do. Examples: a hand-written CLI parser instead of clap, kqueue instead of notify plus ctrlc, and IOHIDManager instead of hidapi.
- Find leaks and fragmentation: add autorelease pools on threads that use AppKit, and consider `MallocSpaceEfficient=1`.
- Measure before and after. Record RSS, thread count, and binary size in the commit message, and keep the README and site numbers current.

## Code and behavior

- Use `anyhow` for errors. Use `serde` and `toml` for config, hot-reload the config, and keep the last good config if an edit is invalid.
- Write a pure core (parsing, engine, model) with inline `#[test]`s. Keep OS glue in thin modules.
- Tests must be offline and isolated. Use shims, fixtures, and env-var overrides for state dirs, and never touch the user's live services. Make live tests explicit and `#[ignore]`d.
- Add a small ratatui debug TUI that shows inputs, outputs, and missing permissions.
- Use `install` and `uninstall` subcommands for login services, such as a LaunchAgent or a `.app` wrapper so macOS shows a proper name. Preserve unrelated user config.
- Fail gracefully: recover from bad or unwritable state, keep long-running controllers alive after one failed pass, and clean up held resources on disconnect.

## Site (`site/`)

- Use a single-page Astro site with `output: "static"`, `trailingSlash: "always"`, `site: "https://markjaquith.github.io"`, and `base: "/<repo>"`. Prefix assets with `import.meta.env.BASE_URL`.
- Keep dependencies minimal: Astro, plus `@fontsource` fonts. Ship no client JS by default, and only add it (for example, three.js) for a real interactive demo. Put dev-only pages under `pages/debug`.
- Optionally add a `node --test` check against `dist/` that verifies copy, the base path of every asset, and that there are no stray `<script>` tags.
- Write tight copy: a one-line lede, concrete facts with units (RAM, app size), install commands with uncopyable `$` prompts and comments, and a scope callout. Iterate on the visuals in many small commits.
- Gitignore `site/dist/`, `site/.astro/`, and `node_modules/`. Point the crate `homepage` and the README at the Pages URL.

## Commits and docs

- Make small, focused commits with imperative subjects.
- Commit bodies explain the why: the user-visible bug, the root cause, the fix, and the measured result.
- Keep the README short: what it is, install, configure, and the experimental or scope caveats. Put deeper material in `docs/`.
