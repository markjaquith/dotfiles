// Keeps a tab on its session when OpenCode's server restarts or the connection drops.
//
// After a reconnect the TUI reads the session on screen again. If that one read fails, because the
// server is still starting or restarts again, the TUI leaves the session for the home screen and
// stays there, where the next prompt starts a new session. The conversation itself is intact.
// https://github.com/anomalyco/opencode/issues/59542 and https://github.com/anomalyco/opencode/issues/63359
//
// This watches for exactly that: the session on screen giving way to the home screen around a
// reconnect, with nothing typed or clicked just before. It then waits until the server answers for
// that session and goes back to it. Leaving a session yourself always takes a key or a click, so
// that is left alone, and any input while it is on its way back calls it off. Once OpenCode
// recovers by itself, this never has anything to do.

const POLL_MS = 250
// How close to a reconnect the session has to give way for the reconnect to be the cause. The read
// that fails follows the reconnect, so the window after it is the longer one. The one before it
// only covers the reconnect being noticed a moment late.
const AFTER_CONNECT_MS = 10_000
const BEFORE_CONNECT_MS = 5_000
// Input this shortly before the session gives way means you left it yourself.
const QUIET_MS = 2_000
// How long to keep trying, counted from the last reconnect, and how often.
const GIVE_UP_MS = 60_000
const RETRY_MS = 1_000
// Back on the session for this long means it held.
const SETTLED_MS = 3_000
// A session that keeps giving way is not coming back; stop instead of fighting over the screen.
const MAX_RETURNS = 10

// Reports the terminal sends by itself, which are not you doing something: focus in and out, and
// the mouse moving, scrolling or being released. A click still counts.
const FOCUS = /\x1b\[[IO]/g
const MOUSE = /\x1b\[<(\d+);\d+;\d+([Mm])/g

// True when a chunk of terminal input holds a key press or a click.
export function isAction(chunk) {
  const rest = String(chunk ?? "")
    .replace(FOCUS, "")
    .replace(MOUSE, (report, code, end) => (end === "M" && (Number(code) & 96) === 0 ? report : ""))
  return rest.length > 0
}

export default {
  id: "session.return",
  setup(context) {
    const router = context.ui?.router
    if (typeof router?.navigate !== "function" || typeof context.data?.on !== "function") return

    // Starting counts as a connection: a tab opened on a session while the server is still starting
    // falls to the home screen the same way.
    let connectedAt = Date.now()
    let inputAt = -Infinity
    let shown // the ID of the session last seen on screen
    let dropped // { sessionID, at }: it gave way to the home screen, cause not yet known
    let pending // { sessionID, returns, nextAt, backAt }: going back to it
    let busy = false

    function forget() {
      shown = undefined
      dropped = undefined
      pending = undefined
    }

    // Whether the reconnect explains the session giving way at that moment.
    function caused(at) {
      const after = at - connectedAt
      return after >= 0 ? after <= AFTER_CONNECT_MS : -after <= BEFORE_CONNECT_MS
    }

    function consider(now) {
      if (!dropped) return
      if (caused(dropped.at)) {
        pending = { sessionID: dropped.sessionID, returns: 0, nextAt: 0, backAt: undefined }
        dropped = undefined
        return
      }
      // No reconnect came soon enough.
      if (now - dropped.at > BEFORE_CONNECT_MS) dropped = undefined
    }

    async function goBack(now) {
      if (busy || now < pending.nextAt) return
      if (now - connectedAt > GIVE_UP_MS || pending.returns >= MAX_RETURNS) return forget()
      pending.nextAt = now + RETRY_MS
      const sessionID = pending.sessionID
      busy = true
      try {
        // Ask the server for the session first. While it is still starting this fails, and going
        // back now would only fall to the home screen again.
        await context.data.session.sync?.(sessionID)
        if (pending?.sessionID !== sessionID || !context.data.session.get(sessionID)) return
        if (router.current().type !== "home") return
        pending.returns++
        router.navigate({ type: "session", sessionID })
      } catch {
        // Not ready yet. The next try is a second away.
      } finally {
        busy = false
      }
    }

    function tick() {
      try {
        if (context.renderer?.isDestroyed) return
        const now = Date.now()
        const route = router.current()

        if (route.type === "session") {
          // Somewhere else than where we were heading: you picked another session.
          if (pending && route.sessionID !== pending.sessionID) pending = undefined
          if (pending) {
            pending.backAt ??= now
            if (now - pending.backAt >= SETTLED_MS) pending = undefined
          }
          shown = route.sessionID
          dropped = undefined
          return
        }

        // A plugin's page or anything else that is not the home screen is somewhere you went.
        if (route.type !== "home") return forget()

        if (pending) {
          pending.backAt = undefined
          void goBack(now)
          return
        }
        if (shown) {
          // You typed or clicked just before: you left the session yourself.
          if (now - inputAt > QUIET_MS) dropped = { sessionID: shown, at: now }
          shown = undefined
        }
        consider(now)
        if (pending) void goBack(now)
      } catch {
        // Watching the screen must never break the TUI.
      }
    }

    function onInput(chunk) {
      try {
        if (!isAction(chunk)) return
        inputAt = Date.now()
        // You are at the keyboard, so where this tab goes is up to you.
        dropped = undefined
        pending = undefined
      } catch {
        // Reading input must never break the TUI.
      }
    }

    const stdin = context.renderer?.stdin
    stdin?.on?.("data", onInput)
    const stopConnected = context.data.on("server.connected", () => {
      connectedAt = Date.now()
      tick()
    })
    tick()
    const timer = setInterval(tick, POLL_MS)
    timer.unref?.()

    return () => {
      clearInterval(timer)
      stopConnected?.()
      stdin?.off?.("data", onInput)
    }
  },
}
