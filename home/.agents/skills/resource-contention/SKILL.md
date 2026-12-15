---
name: resource-contention
description: Use before launching any expensive local operation, including Rust compilation (cargo build, check, test, clippy, run), other builds, large test suites, indexing, and bulk CPU or disk work.
---

# Resource contention

Before each expensive local command, check for overlapping work across agents,
terminals, and worktrees. Include parallel jobs you are about to launch.

```sh
ps -A -o pid,ppid,state,%cpu,comm -r | head -30
pgrep -l '^(cargo|rustc|clang|ld|make|ninja)$'
```

- Run normally only if you are confident this is the only comparable heavy job.
- Prefer serial execution for your own heavy jobs. Recheck before each one.
- Count a compiler and its workers as one build. An idle editor or agent alone
  is not a competing build.
- Leave lightweight commands alone.

On macOS, prefix the top-level executable so its children inherit the policy.
Replace `cargo test --locked` below with the command to run.

If another heavy job is running or planned, or you are unsure, use utility
QoS, passive disk I/O, and lower CPU priority to keep interactive work responsive:

```sh
taskpolicy -c utility -d passive nice -n 5 cargo test --locked
```

Only when the user explicitly requests idle priority, use background mode,
maintenance QoS, throttled disk I/O, and the lowest CPU priority:

```sh
taskpolicy -b -c maintenance -d throttle nice -n 19 cargo test --locked
```
