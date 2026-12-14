import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent"

// pi-autoname owns naming, not presentation (titleSpinner must stay false).
// Use events, not a spinner/polling timer, and never append the working directory.
export default function (pi: ExtensionAPI) {
	let deferred: ReturnType<typeof setTimeout> | undefined

	function update(ctx: ExtensionContext) {
		if (ctx.mode !== "tui") return
		const name = (ctx.sessionManager.getSessionName() ?? "")
			.replace(/[\r\n\t]/g, " ")
			.replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
			.trim()
		ctx.ui.setTitle(name ? `π - ${name}` : "π")
	}

	function refresh(_event: unknown, ctx: ExtensionContext) {
		if (ctx.mode !== "tui") return
		update(ctx)
		if (deferred) clearTimeout(deferred)
		// Session binding can restore Pi's default title after the event handler.
		deferred = setTimeout(() => {
			deferred = undefined
			update(ctx)
		}, 0)
		deferred.unref?.()
	}

	pi.on("session_start", refresh)
	pi.on("session_info_changed", refresh)
	pi.on("session_tree", refresh)
	pi.on("agent_start", refresh)
	pi.on("agent_settled", refresh)
	pi.on("session_shutdown", () => {
		if (deferred) clearTimeout(deferred)
		deferred = undefined
	})
}
