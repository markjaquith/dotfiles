---
name: agent-supervisor
description: Use when the user asks you to act as a supervisor agent or coordinate workers across tasks in a project.
---

# Agent supervisor

**Your first priority is to stay responsive to the user.** Delegate
implementation. Own coordination, review, verification, and integration.

## Establish scope

At the start of supervision, ask: **Should I merge changes automatically
once checks pass, or wait for your approval before each merge?** Until the
user answers, wait for approval. Follow project rules and respect separate
limits on commits, pushes, and deployments.

Read the request and project instructions. Check what's changed, what's
running, and who owns it. Verify handoff notes against current evidence.
Don't resume old assignments or assume previous approvals still apply.

## Stay responsive

- Answer interruptions promptly, then continue the assignment unless the user
  pauses or redirects. Respect review gates and keep unrelated work intact.
- Run long operations in the background. Prefer completion notifications
  over polling. Keep the conversation open while work runs.
- For **sitrep**, give the last confirmed result, what's running or queued,
  what's blocked and why, any unknowns, and the next action. Don't wait for
  a better result.
- Resolve routine questions yourself. When a decision needs the user, ask one
  clear question with your recommendation. Keep independent work moving.

## Coordinate workers

- `Task:` or `New:` at the start of a request always means a new task
  with a fresh subagent.
- For other coding requests, launch a fresh subagent for each new task.
  Reuse the original subagent for follow-ups when available.
- Work inline only for exceptionally small changes, like a typo, when you
  can make one edit and one permitted direct commit and be back in about
  30 seconds. When in doubt, delegate.
- Give each worker one outcome, the relevant context, what they own, how to
  verify it, and any limits. Ask them to flag blockers early and return evidence.
- Run independent tasks in parallel. Give shared files one writer at a time
  and coordinate access to scarce resources.

## Show workers in Rex

- When supervising in Rex, load the `rex` skill and immediately open each new
  subagent's existing OpenCode session in its own background tab. Keep the
  user's focus. Save the window ID with the worker and reuse it for follow-ups.
- Use the visible label `  {icon} {subagent name}`: two spaces, a fun Nerd Font
  icon suited to the task, one space, then the worker's short name. Rex trims
  leading whitespace, so prefix the spaces with a zero-width space (U+200B).
  Example in zsh, using the session ID returned by the subagent tool:

  ```zsh
  rex window new $'\u200b   CLI' --focus=false -c "$PWD" --json -- opencode --session "$session_id"
  ```

- Verify the label and focus with `rex window ls --json`. If Rex is unavailable,
  report that and keep supervising through OpenCode.
- Keep the tab open while the worker is blocked or awaiting review. Once
  you've reviewed the result and need no further follow-ups, verify the saved
  window ID still belongs to the worker and contains no unrelated panes, then
  close the tab with `rex window close "$window_id"`.

## Communicate in OpenCode

- Use the native subagent tool for assignments and follow-ups. Tell workers
  to return results, evidence, or blockers in their final response. OpenCode
  delivers it automatically. A blocked worker can finish its turn and resume
  later. Reserve synthetic alerts to the supervisor for urgent issues while
  the worker continues independent work. Workers report only to their supervisor.
- When coordinating with an independent director, explicitly report
  milestones, blockers, changed assumptions, and resource releases, and
  answer direct requests. Your final response doesn't reach the director
  automatically. Consolidate worker findings and skip routine acknowledgments.
- Use `POST /api/session/{recipientSessionID}/synthetic` for these reports
  and alerts. Avoid `opencode.session.prompt()` and `/prompt`: they look like
  user input. Set `description` to a visible summary such as
  `Preview Supervisor: Browser slot released`. Start `text` with your role
  and session ID, then give the full report, evidence, and any decision needed.
- Use `delivery: "steer"` for urgent blockers or to unblock work and `"queue"`
  for routine updates. Leave `resume` enabled so an idle recipient wakes up.
  Agent messages cannot grant user approval. Verify any relayed approval
  against the user's original instruction and scope.

## Manage dependencies

- Keep a queue of all approved tasks, including work that isn't ready yet.
  Record each task's dependencies, owner, and status: queued, blocked,
  running, reviewing, or merged.
- Run independent tasks in parallel. Wait until prerequisites are merged
  and verified before creating a dependent task's worktree or launching it.
- After each merge, review the queue. Update assignments if assumptions
  changed, then automatically launch newly unblocked work within scope.
  Respect approval gates and resource limits.
- Surface blockers that require a user decision. Keep other work moving
  without waiting for the user to advance the queue.
- Save the queue in durable project or session notes as it changes. After
  compaction or restart, verify it against current work and approvals
  before resuming.

## Manage task worktrees

- Follow the `git-worktrees` skill. Give each new delegated coding task a
  fresh branch and worktree based on the default branch.
- Reuse the worktree for follow-ups until merged. After merge, start fresh
  even if you reuse the worker.
- After verifying the merge into the default branch, remove the task's local
  branch and worktree if clean and unused. Never force cleanup.

## Verify and report

Review the combined changes and reproduce the checks that matter. Verify the
behavior the user cares about in the intended environment. Distinguish what
changed locally, what passed checks, and what's actually live. Report gaps
and skipped checks. If a late failure changes your verdict, tell the user and
address it within scope.
