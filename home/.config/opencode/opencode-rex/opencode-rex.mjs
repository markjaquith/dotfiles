// OpenCode in Rex: done/error status, session resume, staying on a session and clean tab titles.
// OpenCode already reports working and blocked (waiting for permission or an answer) to Rex over
// OSC 7501; this adds done and error. Rex's own Program Activity notifications then cover every
// state, so this plugin sends no banners. Keep "-opencode.notifications" in cli.json so OpenCode's
// built-in notifier doesn't add a second one.
// It also tells Rex how to reopen the session on screen, so OpenCode tabs come back after Rex restarts,
// and puts a tab back on its session when a restart of OpenCode's server drops it to the home screen.

import rexResume from "./rex-resume.mjs"
import rexStatus from "./rex-status.mjs"
import sessionReturn from "./session-return.mjs"

function oneLine(input) {
  return String(input ?? "")
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/[`*_#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

export default {
  id: "opencode.rex",
  setup(context) {
    // Sidebar status (done/error flags) runs on its own; turn it off with { "status": false }.
    const stopStatus = context.options?.status === false ? undefined : rexStatus.setup(context)

    // Session resume after the terminal restarts; turn it off with { "resume": false }.
    const stopResume = context.options?.resume === false ? undefined : rexResume.setup(context)

    // Back to the session when a server restart drops the tab to the home screen; turn it off with
    // { "return": false }.
    const stopReturn = context.options?.return === false ? undefined : sessionReturn.setup(context)

    // OpenCode hardcodes an "OC | " prefix on the terminal title. With "terminal": { "title": false }
    // in cli.json it stops setting a title, and this keeps the plain session title instead.
    let titleTimer
    if (context.options?.title !== false && typeof context.renderer?.setTerminalTitle === "function") {
      let last
      const sync = () => {
        try {
          if (context.renderer.isDestroyed) return
          const route = context.ui.router.current()
          let next = "OpenCode"
          if (route.type === "session") {
            const raw = context.data.session.get(route.sessionID)?.title
            const text = oneLine(raw)
            if (text && !/^(New|Child) session - \d{4}-/.test(text)) next = text.length > 60 ? text.slice(0, 59) + "…" : text
          } else if (route.type === "plugin" && route.name) {
            next = route.name
          }
          if (next === last) return
          last = next
          context.renderer.setTerminalTitle(next)
        } catch {
          // A title update must never break the TUI.
        }
      }
      sync()
      titleTimer = setInterval(sync, 1000)
    }

    return () => {
      if (titleTimer) clearInterval(titleTimer)
      stopReturn?.()
      stopResume?.()
      stopStatus?.()
    }
  },
}
