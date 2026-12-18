import assert from "node:assert/strict"
import test from "node:test"

import plugin, { isAction } from "./session-return.mjs"

const HOME = { type: "home" }
const A = { type: "session", sessionID: "ses_a" }
const B = { type: "session", sessionID: "ses_b" }

// Lets the plugin's pending read of the session finish.
const settle = () => new Promise((resolve) => setImmediate(resolve))

function harness(t, { route = A, navigate = true, stdin = true } = {}) {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 1_800_000_000_000 })

  const state = { route, serverUp: true, reads: 0, connected: undefined, stopped: 0 }
  const navigations = []
  const sessions = new Map([
    ["ses_a", { id: "ses_a" }],
    ["ses_b", { id: "ses_b" }],
  ])
  const listeners = new Set()
  const context = {
    options: {},
    renderer: {
      isDestroyed: false,
      stdin: stdin
        ? { on: (name, listener) => name === "data" && listeners.add(listener), off: (name, listener) => listeners.delete(listener) }
        : undefined,
    },
    data: {
      on(name, handler) {
        assert.equal(name, "server.connected")
        state.connected = handler
        return () => {
          state.connected = undefined
          state.stopped++
        }
      },
      session: {
        get: (id) => sessions.get(id),
        async sync() {
          state.reads++
          if (!state.serverUp) throw new Error("503 service_starting")
        },
      },
    },
    ui: {
      router: {
        current: () => state.route,
        ...(navigate
          ? {
              navigate(next) {
                navigations.push(next)
                state.route = next
              },
            }
          : {}),
      },
    },
  }

  const cleanup = plugin.setup(context)
  return {
    state,
    sessions,
    navigations,
    listeners,
    cleanup,
    go: (next) => (state.route = next),
    type: (chunk) => listeners.forEach((listener) => listener(chunk)),
    reconnect: () => state.connected?.({ type: "server.connected" }),
    // One poll at a time, so each read of the session can finish before the next poll, as it does
    // outside a test.
    async tick(ms = 250) {
      for (let left = ms; left > 0; left -= 250) {
        t.mock.timers.tick(Math.min(250, left))
        await settle()
      }
    },
  }
}

// Long enough after starting that the start no longer counts as a reconnect.
const LATER = 30_000

test("tells key presses and clicks from what the terminal reports by itself", () => {
  assert.equal(isAction("x"), true)
  assert.equal(isAction("\r"), true)
  assert.equal(isAction("\x18n"), true, "a keybind")
  assert.equal(isAction("\x1b[<0;10;5M"), true, "a click")
  assert.equal(isAction("\x1b[I"), false, "focus in")
  assert.equal(isAction("\x1b[O"), false, "focus out")
  assert.equal(isAction("\x1b[<35;10;5M"), false, "the mouse moving")
  assert.equal(isAction("\x1b[<64;10;5M"), false, "scrolling")
  assert.equal(isAction("\x1b[<0;10;5m"), false, "the button released")
  assert.equal(isAction("\x1b[I\x1b[<35;1;1M"), false)
  assert.equal(isAction("\x1b[<35;1;1Mq"), true, "a key among reports")
  assert.equal(isAction(""), false)
})

test("goes back when the session gives way right after a reconnect", async (t) => {
  const h = harness(t)
  await h.tick(LATER)
  h.reconnect()
  h.go(HOME)
  await h.tick()
  assert.deepEqual(h.navigations, [A])
  assert.deepEqual(h.state.route, A)

  // It held, so that is the end of it: leaving later is not undone.
  await h.tick(5_000)
  h.go(HOME)
  h.type("x")
  await h.tick(5_000)
  assert.equal(h.navigations.length, 1)
})

test("goes back when the reconnect is noticed just after the session gave way", async (t) => {
  const h = harness(t)
  await h.tick(LATER)
  h.go(HOME)
  await h.tick(1_000)
  assert.equal(h.navigations.length, 0, "no reconnect yet")
  h.reconnect()
  await h.tick()
  assert.deepEqual(h.navigations, [A])
})

test("waits for the server to answer before going back", async (t) => {
  const h = harness(t)
  await h.tick(LATER)
  h.state.serverUp = false
  h.reconnect()
  h.go(HOME)
  await h.tick(3_000)
  assert.equal(h.navigations.length, 0)
  assert.ok(h.state.reads >= 3, "it kept asking, once a second")
  assert.ok(h.state.reads <= 4)

  h.state.serverUp = true
  await h.tick(1_000)
  assert.deepEqual(h.navigations, [A])
})

test("a tab opened on a session while the server is starting goes back too", async (t) => {
  const h = harness(t)
  h.state.serverUp = false
  h.go(HOME)
  await h.tick(2_000)
  h.state.serverUp = true
  await h.tick(1_000)
  assert.deepEqual(h.navigations, [A])
})

test("leaves you alone when you left the session yourself", async (t) => {
  const h = harness(t)
  await h.tick(LATER)
  h.reconnect()
  await h.tick(1_000)
  h.type("\x18n")
  h.go(HOME)
  await h.tick(10_000)
  assert.equal(h.navigations.length, 0)
})

test("does nothing when no reconnect is near", async (t) => {
  const h = harness(t)
  await h.tick(LATER)
  h.go(HOME)
  await h.tick(6_000)
  h.reconnect()
  await h.tick(5_000)
  assert.equal(h.navigations.length, 0)
})

test("input while it is on its way back calls it off", async (t) => {
  const h = harness(t)
  await h.tick(LATER)
  h.state.serverUp = false
  h.reconnect()
  h.go(HOME)
  await h.tick(2_000)
  h.type("h")
  const reads = h.state.reads
  h.state.serverUp = true
  await h.tick(10_000)
  assert.equal(h.navigations.length, 0)
  assert.equal(h.state.reads, reads, "it stopped asking")
})

test("focus changes and mouse movement do not call it off", async (t) => {
  const h = harness(t)
  await h.tick(LATER)
  h.state.serverUp = false
  h.reconnect()
  h.go(HOME)
  await h.tick(1_000)
  h.type("\x1b[O")
  h.type("\x1b[<35;4;4M")
  h.state.serverUp = true
  await h.tick(1_000)
  assert.deepEqual(h.navigations, [A])
})

test("opening another session calls it off", async (t) => {
  const h = harness(t)
  await h.tick(LATER)
  h.state.serverUp = false
  h.reconnect()
  h.go(HOME)
  await h.tick(1_000)
  h.go(B)
  await h.tick(1_000)
  h.state.serverUp = true
  await h.tick(5_000)
  assert.equal(h.navigations.length, 0)
  assert.deepEqual(h.state.route, B)
})

test("does not go back to a session that no longer exists, and gives up after a minute", async (t) => {
  const h = harness(t)
  await h.tick(LATER)
  h.reconnect()
  h.sessions.delete("ses_a")
  h.go(HOME)
  await h.tick(61_000)
  const reads = h.state.reads
  assert.ok(reads > 10)
  await h.tick(30_000)
  assert.equal(h.state.reads, reads, "it stopped asking")
  assert.equal(h.navigations.length, 0)
})

test("goes back again when the session gives way again, a bounded number of times", async (t) => {
  const h = harness(t)
  await h.tick(LATER)
  h.reconnect()
  for (let round = 0; round < 15; round++) {
    h.go(HOME)
    await h.tick(1_000)
  }
  assert.equal(h.navigations.length, 10)
  assert.deepEqual(h.state.route, HOME)
})

test("a plugin's page is somewhere you went", async (t) => {
  const h = harness(t)
  await h.tick(LATER)
  h.reconnect()
  h.go({ type: "plugin", name: "dashboard" })
  await h.tick(1_000)
  h.go(HOME)
  await h.tick(5_000)
  assert.equal(h.navigations.length, 0)
})

test("works without a terminal input stream", async (t) => {
  const h = harness(t, { stdin: false })
  await h.tick(LATER)
  h.reconnect()
  h.go(HOME)
  await h.tick()
  assert.deepEqual(h.navigations, [A])
})

test("stays out of the way on an OpenCode that cannot navigate", (t) => {
  const h = harness(t, { navigate: false })
  assert.equal(h.cleanup, undefined)
  assert.equal(h.state.connected, undefined)
  assert.equal(h.listeners.size, 0)
})

test("cleanup stops everything", async (t) => {
  const h = harness(t)
  await h.tick(LATER)
  h.cleanup()
  assert.equal(h.listeners.size, 0)
  assert.equal(h.state.stopped, 1)
  h.go(HOME)
  await h.tick(5_000)
  assert.equal(h.navigations.length, 0)
})
