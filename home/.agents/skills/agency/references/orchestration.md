# Agency orchestration

Use only for creating, preparing, opening, or launching work. Check the worker
environment before interpreting a start prompt:

```sh
printf 'AGENCY_SESSION_ID=%s\nAGENCY_TARGET=%s\n' \
  "${AGENCY_SESSION_ID:-}" "${AGENCY_TARGET:-}"
```

If either is set, perform the assigned work. Only launch a separate nested or
replacement worker on explicit request. Never relaunch yourself.

## Resolve intent and target

Compose requested actions in order. "Create and open" creates the item then
opens it without auto-start; "kick off a new task" creates then launches it.
An explicit new, separate, or follow-up coding task after an investigation
requires a distinct item even when the investigation permits implementation.

Use Agency IDs and returned paths. For an unknown phase path or branch, use
`agency phase show <task-id> <phase-id> --json`. Never glob checkouts or infer
branches from slugs. A requested base branch does not imply `--depends-on`.
Add gates only when requested; never remove or complete one to enable launch.

For a ticket key or URL **targeted by an action**, match the normalized key
against task IDs (including slug suffixes) and `ticketUrl`. Stop on multiple
matches. If none matches, the action authorizes creating a task from the remote
ticket. This excludes tickets mentioned only as context or dependencies.

Fetch the ticket, preserve its requirements, and establish epic, repository,
and base from authoritative workbase or ticket evidence. Stop if the ticket is
unavailable or required metadata is ambiguous. Pass the canonical URL via
`--ticket-url` on `agency task create` itself: updating it later won't fix the
branch. Omit `--branch` for the workbase `branchNameCommand` unless the user
requires an explicit branch, which must be lowercase.

## Create or materialize

- **Create / make / add:** use a noninteractive Agency mutation with `--json`.
  Capture the returned item ID and document path. Create-only stops after
  exactly one `agency context <document-path> --json` verification.
- **Materialize / prepare:** resolve the item directory from Agency output. Run
  `agency work prepare <item-directory> --dry-run --json`, then the same command
  without `--dry-run` only after a clean preflight. Stop on command or validation
  failure or any `Unable to resolve reference` warning. For materialize-only,
  verify once with `agency context <document-path> --json` after preparation.

Neither action by itself opens a tab or starts a worker.

## Open or launch

Create missing items first. Run one command yourself inside the workbase or
pass `--workbase <selector>`:

```sh
agency-kickoff <target> --open  # open/view: agency work .
agency-kickoff <target>         # launch/work/start/kick off: agency work . --auto
```

Targets: task ID, `task-id/phase-id`, `epic:<id>`, item path, ticket key or URL.
Use the returned ID or path for newly created items. Kickoff owns resolution,
preflight and the unfocused worker/editor layout. Don't repeat preparation,
resolve predecessor branches, inspect tabs or model settings, rediscover CLI
syntax, delegate setup, or move the initiating session.

Only with explicit start-now approval despite working dependencies, record the
approval in the item's Important Decisions before launch and pass
`--allow-working-dependencies`. Preserve those gates and all other checks.
Never substitute `--force`. For an explicitly approved development CLI, pass
`--agency-executable <absolute-path>` for this run only.

- `launched`: return immediately. Don't poll unless asked.
- Error without `tabId`: fix the reported problem and retry, or report it.
- Error with `tabId`: finish only the missing step or report the IDs. Retrying
  the entire launch can duplicate the tab.

See `~/dotfiles/docs/agency-kickoff.md` for implementation and recovery details.
