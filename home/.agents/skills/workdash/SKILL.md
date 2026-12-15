---
name: workdash
description: Use when the user asks for a "ticket dashboard", "ticket TUI", status dashboard, or tracker for the tickets, PRs, and agents in an effort, or asks you to keep one updated. Spins up `workdash`, a live terminal dashboard of tickets, PR/CI/review state, Agency task status, and agent worker status, driven by a JSON state file you maintain.
---

# workdash

`workdash` is a live terminal dashboard driven by a JSON state file. It
re-reads the file on every refresh, every `refresh_seconds` (default 45), so
**you keep it current by editing the file**. You never need to restart it.

Live columns:

- **PR, STATE, CI, REVIEW:** from `gh` (merged, queued, draft or open; failing or running checks; review decision). Review is blank for drafts.
- **AGENCY:** the task's `TASK.md`/`PHASE.md` frontmatter `status`, including archived tasks, when the state file is inside an Agency workbase.
- **AGENT / NOTE:** the worker's terminal (`working`, `needs input`, `idle`, `tab closed`), read with Rex `capture` or Herdr `pane read`. Otherwise the row's `note`.

## Spin one up

When asked for a ticket dashboard or ticket TUI:

1. **Collect the rows** from what you already know: the tickets, PRs, Agency
   tasks, and worker panes in this conversation or the current effort. Use
   `agency status --json` when you're in an Agency workbase, and the PR list
   for the branch or stack you're working on. Don't invent ids. Leave a field
   out when you don't know it.
2. **Pick the state file location.** In an Agency workbase, use
   `tmp/<effort>-dashboard/workdash.json`. Otherwise, use a scratch directory
   next to the work. The location should outlive this session.
3. `workdash init <path> --title "<ticket or effort> · <short description>"`,
   then write the rows and sections into the file.
4. **Show it:**
   - If the user names a pane, use that one. To use an existing shell pane,
     check it's at a prompt, then send `workdash <path>` with `rex send` +
     `rex send-key enter`, or the Herdr equivalent.
   - Otherwise, run `workdash open <path>`. It splits to the right of your pane
     and doesn't take focus.
5. **Verify** with `workdash --once <path>` (the same view, printed to stdout)
   or by capturing the pane. Then tell the user where the state file lives.

## State file

```json
{
	"title": "ABC-100 · billing export",
	"refresh_seconds": 45,
	"default_owner": "acme",
	"repos": { "api": "acme/api-server" },
	"groups": [
		{
			"rows": [
				{
					"ticket": "ABC-101",
					"summary": "Add export endpoint",
					"pr": "api#1234",
					"task": "abc-101-export-endpoint",
					"worker": "rex:block:01a1…"
				},
				{
					"ticket": "next",
					"summary": "CSV formatting",
					"note": "starts when ABC-101 merges"
				}
			]
		},
		{
			"title": "Related",
			"rows": [{ "ticket": "XYZ-9", "summary": "Other team's API", "pr": "acme/billing#88" }]
		}
	],
	"sections": [
		{ "title": "Up next", "items": ["Work that is ready, or waiting on one event"] },
		{ "title": "Notes", "bullet": "·", "items": ["Decisions and reminders"] },
		{ "title": "Watching", "bullet": "◉", "items": ["Background watchers you're running"] }
	]
}
```

- `pr`: `owner/repo#N`, `<alias>#N` (alias from `repos`; the alias is also the
  label shown), or `repo#N`. A bare `repo#N` needs `default_owner` or
  `$WORKDASH_DEFAULT_OWNER`.
- `task`: an Agency task id, or `task-id/phase-id`. The Agency root is the
  nearest ancestor of the state file with an `agency.json`. Set `agency_root`
  to override it.
- `worker`: `rex:<block-id>`, `herdr:<pane-id>`, or a bare `block:…` Rex id.
  Use the worker pane id returned when the agent was launched.
- `note`: shown in AGENT / NOTE when there's no `worker`.
- Groups with a `title` render under that heading, with dimmed ticket ids.
  Sections with no items are hidden.
- Columns size to their content. Only SUMMARY shrinks when the pane is narrow.
- PR, STATE, CI, and REVIEW are hidden when no row has a `pr`, and AGENCY when no row has a `task`.

## Keeping it current

Update the file in the same turn as the change:

- Add a row when a ticket or task is created. Set `pr` once a PR exists, and
  `worker` when a worker launches or relaunches. Drop `worker` once its tab is
  intentionally gone.
- **Up next** is for actionable work. **Notes** is for decisions and
  reminders. Add a **Watching** entry when you start a background watcher, and
  remove it when the watcher finishes.
- Edit with a JSON-aware tool, such as a short Python or `jq` rewrite. A parse
  error shows up as the dashboard's title.

## Keys

`r` refreshes now, `?` toggles help, `Esc` closes help, and `C-c` quits.
