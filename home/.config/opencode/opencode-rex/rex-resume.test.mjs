import assert from "node:assert/strict"
import test from "node:test"

import plugin, { body, command, reportable, sequence, tokenFrom } from "./rex-resume.mjs"

// The token and the two reports below are the examples in the protocol's specification.
const TOKEN = "dummy-token-replace-me"
const STASH = Symbol.for("opencode.rex.resume.token")
const READ_STARTUP = Symbol.for("opencode.rex.resume.readStartup")
const NOW = 1795543200
const decoder = new TextDecoder()

function harness(t, { route = { type: "session", sessionID: "ses_root" }, token = TOKEN, fresh = true, startup } = {}) {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: NOW * 1000 })
  if (fresh) delete globalThis[STASH]
  // Whatever terminal runs the tests, the startup environment holds the token only when asked.
  globalThis[READ_STARTUP] = () => startup
  // null means the terminal set no token.
  if (token === null) delete process.env.OSC7577_TOKEN
  else process.env.OSC7577_TOKEN = token

  const sent = []
  const state = { route, accept: true }
  const sessions = new Map([
    ["ses_root", { id: "ses_root" }],
    ["ses_other", { id: "ses_other" }],
    ["ses_child", { id: "ses_child", parentID: "ses_root" }],
  ])
  const context = {
    options: {},
    renderer: {
      isDestroyed: false,
      nativeSession: {
        write(bytes) {
          if (!state.accept) return false
          sent.push(decoder.decode(bytes))
          return true
        },
      },
    },
    data: {
      session: {
        get: (id) => sessions.get(id),
        root(id) {
          let session = sessions.get(id)
          while (session?.parentID) session = sessions.get(session.parentID)
          return session?.id
        },
      },
    },
    ui: { router: { current: () => state.route } },
  }

  return {
    sent,
    context,
    cleanup: plugin.setup(context),
    go: (next) => (state.route = next),
    accept: (value) => (state.accept = value),
    tick: (ms = 1000) => t.mock.timers.tick(ms),
  }
}

// What the plugin should have sent at `seconds` after the start, for a session or for a clear.
function expected(sessionID, seconds = 0) {
  const argv = sessionID ? command(sessionID) : undefined
  return sequence(body({ pid: process.pid, time: NOW + seconds, argv }), TOKEN)
}

test("signs reports the way the protocol's examples do", () => {
  assert.equal(
    sequence(body({ pid: 74877, time: NOW }), TOKEN),
    "\x1b]7577;pid=74877:time=1795543200:clear=1:mac=c30603369f98fef581a4098be889175b0c74f0641e49f8b25f4326cb38f97c93\x1b\\",
  )
  assert.equal(
    sequence(
      body({ pid: 74877, time: NOW, argv: ["nvim", "-S", "/home/user/.local/state/nvim/sessions/8f2c1d.vim"] }),
      TOKEN,
    ),
    "\x1b]7577;pid=74877:time=1795543200:argv=bnZpbQ==,LVM=,L2hvbWUvdXNlci8ubG9jYWwvc3RhdGUvbnZpbS9zZXNzaW9ucy84ZjJjMWQudmlt:mac=9dbb99bfb856749a87563839d7ce9062818d78cf25909db93f309e0cd3b1909b\x1b\\",
  )
})

test("reports the command Rex's opencode rule trusts", () => {
  assert.deepEqual(command("ses_root"), ["opencode", "--session", "ses_root"])
  assert.equal(body({ pid: 7, time: NOW, argv: command("ses_root") }), "pid=7:time=1795543200:argv=b3BlbmNvZGU=,LS1zZXNzaW9u,c2VzX3Jvb3Q=")
})

test("only reports IDs that are safe as an argument", () => {
  assert.equal(reportable("ses_dcb30954effe6TuCOLrKqF9PJH"), true)
  assert.equal(reportable("--help"), false)
  assert.equal(reportable("ses_a\nb"), false)
  assert.equal(reportable("ses_" + "x".repeat(300)), false)
  assert.equal(reportable(undefined), false)
})

test("does nothing without a token", (t) => {
  const h = harness(t, { token: null })
  h.tick(10_000)
  assert.equal(h.cleanup, undefined)
  assert.deepEqual(h.sent, [])
})

test("does nothing with a token that isn't well formed", (t) => {
  const h = harness(t, { token: "too short" })
  h.tick(10_000)
  assert.equal(h.cleanup, undefined)
  assert.deepEqual(h.sent, [])
})

test("reports the session on screen as soon as it starts", (t) => {
  const h = harness(t)
  assert.deepEqual(h.sent, [expected("ses_root")])
  h.tick(5000)
  assert.deepEqual(h.sent, [expected("ses_root")])
  h.cleanup()
})

test("reports a subagent's view as its root session", (t) => {
  const h = harness(t, { route: { type: "session", sessionID: "ses_child" } })
  assert.deepEqual(h.sent, [expected("ses_root")])
  h.cleanup()
})

for (const args of [["--session", "ses_child"], ["-s", "ses_child"], ["--session=ses_child"]]) {
  test(`keeps a dedicated child pane with ${args.join(" ")} and follows session switches`, (t) => {
    const previous = process.argv
    t.after(() => { process.argv = previous })
    process.argv = ["opencode", ...args]
    const h = harness(t, { route: { type: "session", sessionID: "ses_child" } })
    assert.deepEqual(h.sent, [expected("ses_child")])
    h.go({ type: "session", sessionID: "ses_other" })
    h.tick()
    assert.deepEqual(h.sent, [expected("ses_child"), expected("ses_other", 1)])
    h.cleanup()
  })
}

test("reports a session that hasn't loaded yet by its own ID", (t) => {
  const h = harness(t, { route: { type: "session", sessionID: "ses_unknown" } })
  assert.deepEqual(h.sent, [expected("ses_unknown")])
  h.cleanup()
})

test("reports again when the session changes", (t) => {
  const h = harness(t)
  h.go({ type: "session", sessionID: "ses_other" })
  h.tick()
  assert.deepEqual(h.sent, [expected("ses_root"), expected("ses_other", 1)])
  h.cleanup()
})

test("clears the record when no session is on screen", (t) => {
  const h = harness(t)
  h.go({ type: "home" })
  h.tick()
  assert.deepEqual(h.sent, [expected("ses_root"), expected(undefined, 1)])
  h.go({ type: "plugin", id: "p", name: "Plugin page" })
  h.tick()
  assert.equal(h.sent.length, 2)
  h.cleanup()
})

test("clears the record for an ID it can't report", (t) => {
  const h = harness(t)
  h.go({ type: "session", sessionID: "ses_a\nb" })
  h.tick()
  assert.deepEqual(h.sent, [expected("ses_root"), expected(undefined, 1)])
  h.cleanup()
})

test("waits before clearing when nothing was reported yet", (t) => {
  const h = harness(t, { route: { type: "home" } })
  h.tick(4000)
  assert.deepEqual(h.sent, [])
  h.tick(1000)
  assert.deepEqual(h.sent, [expected(undefined, 5)])
  h.cleanup()
})

test("reports a session that opens while it waits", (t) => {
  const h = harness(t, { route: { type: "home" } })
  h.tick(1000)
  h.go({ type: "session", sessionID: "ses_root" })
  h.tick(1000)
  assert.deepEqual(h.sent, [expected("ses_root", 2)])
  h.cleanup()
})

test("keeps trying while the output queue is full", (t) => {
  const h = harness(t)
  h.accept(false)
  h.go({ type: "session", sessionID: "ses_other" })
  h.tick(3000)
  assert.deepEqual(h.sent, [expected("ses_root")])
  h.accept(true)
  h.tick()
  assert.deepEqual(h.sent, [expected("ses_root"), expected("ses_other", 4)])
  h.cleanup()
})

test("takes the token out of the environment and still works after a reload", (t) => {
  const first = harness(t)
  assert.equal(process.env.OSC7577_TOKEN, undefined)
  first.cleanup()

  t.mock.timers.reset()
  const second = harness(t, { token: null, fresh: false })
  assert.deepEqual(second.sent, [expected("ses_root")])
  second.cleanup()
})

test("does not clear the record when it stops", (t) => {
  const h = harness(t)
  h.cleanup()
  h.go({ type: "home" })
  h.tick(10_000)
  assert.deepEqual(h.sent, [expected("ses_root")])
})

test("stays quiet once the renderer is gone", (t) => {
  const h = harness(t)
  h.context.renderer.isDestroyed = true
  h.go({ type: "home" })
  h.tick(10_000)
  assert.deepEqual(h.sent, [expected("ses_root")])
  h.cleanup()
})

test("finds the token in the environment the process started with", () => {
  const token = "abcdefghijklmnopqrstuv12"
  assert.equal(tokenFrom(`opencode -s ses_x TERM=xterm OSC7577_TOKEN=${token} HOME=/Users/me`), token)
  assert.equal(tokenFrom(`opencode OSC7577_TOKEN=${token}`), token)
  assert.equal(tokenFrom("opencode HOME=/Users/me"), undefined)
  assert.equal(tokenFrom("opencode XOSC7577_TOKEN=abcdefghijklmnopqrstuv12"), undefined)
  assert.equal(tokenFrom("opencode OSC7577_TOKEN=short"), undefined)
  assert.equal(tokenFrom(undefined), undefined)
})

test("uses the startup environment when OpenCode already removed the token", (t) => {
  const h = harness(t, { token: null, startup: TOKEN })
  assert.deepEqual(h.sent, [expected("ses_root")])
  h.cleanup()
})
