import type { Context } from "@opencode/plugin/tui/context"

type Status = { state: string; id?: string }

export default {
	id: "mute",
	setup({ renderer, ui, keymap }: Context) {
		// OpenCode sends both an aggregate status and one per active session.
		const terminal = renderer as { setProgramStatus(status: Status): boolean }
		const original = terminal.setProgramStatus
		const send = (status: Status) => original.call(terminal, status)
		const latest = new Map<string | undefined, Status>()
		let muted = false

		function intercept(status: Status) {
			if (!muted && !send(status)) return false
			if (status.state !== "clear") latest.set(status.id, status)
			else if (status.id === undefined) latest.clear()
			else latest.delete(status.id)
			// OpenCode caches successful writes, so replay them on unmute.
			return true
		}

		function toggle() {
			muted = !muted
			if (muted) send({ state: "clear" })
			else latest.forEach(send)
			ui.toast.show({
				message: muted ? "Terminal status muted" : "Terminal status restored",
				variant: "info",
			})
		}

		const removeSlot = ui.slot({
			append: "app",
			render: () => {
				keymap.layer(() => ({
					mode: "global",
					commands: [
						{
							id: "mute.toggle",
							title: "Toggle terminal status updates",
							slash: { name: "mute" },
							run: toggle,
						},
					],
				}))
				return null
			},
		})
		terminal.setProgramStatus = intercept
		return () => {
			removeSlot()
			if (terminal.setProgramStatus !== intercept) return
			terminal.setProgramStatus = original
			if (muted) latest.forEach(send)
		}
	},
}
