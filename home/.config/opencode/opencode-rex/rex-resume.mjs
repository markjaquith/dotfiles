// Session resume for OpenCode: tells the terminal how to bring this session back after it restarts.
//
// Rex, like any terminal with the Program Resume Protocol (OSC 7577), restores its tabs after an
// update, a crash or a reboot, and starts a program again when that program has said how. OpenCode
// doesn't say, so its tabs come back as empty shells. This reports "opencode --session <id>" for the
// session on screen, which is the command Rex's built-in opencode rule trusts.
// https://www.superlogical.com/rex/docs/build/program-resume

import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { closeSync, openSync, writeSync } from "node:fs"

const TOKEN_ENV = "OSC7577_TOKEN"
const TOKEN = /^[A-Za-z0-9_-]{22,64}$/
const STASH = Symbol.for("opencode.rex.resume.token")
// Tests replace how the startup environment is read.
const READ_STARTUP = Symbol.for("opencode.rex.resume.readStartup")
const POLL_MS = 1000
const SETTLE_MS = 5000
const MAX_ID_BYTES = 256
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/
const encoder = new TextEncoder()

// Session IDs start with "ses", so one can't be read as a flag. An argument with a control
// character can't be reported at all.
export function reportable(sessionID) {
  return (
    typeof sessionID === "string" &&
    sessionID.startsWith("ses") &&
    !CONTROL.test(sessionID) &&
    encoder.encode(sessionID).byteLength <= MAX_ID_BYTES
  )
}

// What Rex's built-in opencode rule trusts: this command with nothing after the ID.
export function command(sessionID) {
  return ["opencode", "--session", sessionID]
}

// One report: who owns it, when it was made, and the command that brings it back. Without a
// command it removes the owner's record.
export function body({ pid, time, argv }) {
  const what = argv ? `argv=${argv.map((arg) => Buffer.from(arg, "utf8").toString("base64")).join(",")}` : "clear=1"
  return `pid=${pid}:time=${time}:${what}`
}

// The mac proves the sender knows the terminal's token without sending it: the SHA-256 of
// "<body>:<token>". It is a plain hash by design, not an HMAC.
export function sequence(report, token) {
  const mac = createHash("sha256").update(`${report}:${token}`).digest("hex")
  return `\x1b]7577;${report}:mac=${mac}\x1b\\`
}

// OpenCode 2.5 and later delete the token from process.env at startup, before plugins load, so
// nothing OpenCode starts inherits it. The environment this process was started with still holds it,
// and the system shows that to the same user, so read it from there. Only this process's own entry
// is read, and nothing is passed on.
export function tokenFrom(text) {
  const match = /(?:^|\s)OSC7577_TOKEN=([A-Za-z0-9_-]{22,64})(?=\s|$)/.exec(text ?? "")
  return match?.[1]
}

function startupToken() {
  if (process.platform === "win32") return undefined
  try {
    const text = execFileSync("ps", ["-E", "-ww", "-o", "command=", "-p", String(process.pid)], {
      encoding: "utf8",
      timeout: 2000,
      stdio: ["ignore", "pipe", "ignore"],
    })
    return tokenFrom(text)
  } catch {
    return undefined
  }
}

// The terminal puts the token in the environment of what it starts. A program that reports takes it
// out of what it starts in turn, so a child can't register itself to come back instead. It is kept
// here for when the plugin is set up again in the same process, such as after a config reload.
function takeToken() {
  const value = process.env[TOKEN_ENV] ?? globalThis[STASH] ?? (globalThis[READ_STARTUP] ?? startupToken)()
  if (typeof value !== "string" || !TOKEN.test(value)) return undefined
  globalThis[STASH] = value
  delete process.env[TOKEN_ENV]
  return value
}

// True once the terminal has the bytes. False means try again later.
function toTerminal(renderer, text) {
  const bytes = encoder.encode(text)
  // Through OpenTUI's own output queue when it has one, so the report can't land inside a frame
  // that is being drawn. It answers false while that queue is full.
  const session = renderer?.nativeSession
  if (typeof session?.write === "function") {
    try {
      return session.write(bytes) === true
    } catch {
      // Closed or suspended. The terminal itself still takes the report.
    }
  }
  try {
    const tty = openSync("/dev/tty", "w")
    try {
      let offset = 0
      while (offset < bytes.byteLength) offset += writeSync(tty, bytes, offset)
    } finally {
      closeSync(tty)
    }
    return true
  } catch {
    return false
  }
}

export default {
  id: "rex.resume",
  setup(context) {
    const token = takeToken()
    if (!token) return

    const started = Date.now()
    let sent // the session last reported, "" once cleared, undefined before any report
    let time = 0

    // Dotfiles: a child launched in its own pane must reopen there. Only a
    // subagent visited from another conversation should resolve to its root.
    const args = process.argv.slice(1)
    const flag = args.findIndex((arg) => /^(?:--session|-s)(?:=|$)/.test(arg))
    const launched = flag < 0 ? undefined : (args[flag].split("=")[1] ?? args[flag + 1])

    function current() {
      const route = context.ui.router.current()
      if (route.type !== "session") return ""
      if (route.sessionID === launched && reportable(launched)) return launched
      const sessions = context.data.session
      const sessionID = sessions.get(route.sessionID) ? (sessions.root(route.sessionID) ?? route.sessionID) : route.sessionID
      return reportable(sessionID) ? sessionID : ""
    }

    function sync() {
      try {
        if (context.renderer?.isDestroyed) return
        const next = current()
        if (next === sent) return
        // Nothing is reported yet and a session may still be opening. Wait before clearing, so a
        // record the terminal kept for this process when it resumed it isn't dropped by mistake.
        if (!next && sent === undefined && Date.now() - started < SETTLE_MS) return
        // A report older than the last one accepted for this process is ignored.
        time = Math.max(time, Math.floor(Date.now() / 1000))
        const report = body({ pid: process.pid, time, argv: next ? command(next) : undefined })
        if (toTerminal(context.renderer, sequence(report, token))) sent = next
      } catch {
        // A report must never break the TUI.
      }
    }

    sync()
    const timer = setInterval(sync, POLL_MS)
    timer.unref?.()

    // No clear on the way out. The terminal closing is exactly when the record is needed, and the
    // terminal drops the record by itself when the process exits for any other reason.
    return () => clearInterval(timer)
  },
}
