import type { Context } from "@opencode/plugin/tui/context"
import type { SessionMessageInfo } from "@opencode/client"
import {
	bold,
	BoxRenderable,
	fg,
	RGBA,
	ScrollBoxRenderable,
	t,
	TextRenderable,
	type Renderable,
} from "@opentui/core"

// OpenCode 2.5.1 routes/session/rows.ts: the first row of a message
// gets its ID. Subsequent parts get a composite ID; footers are anonymous.
function messageID(row: Renderable) {
	return row.id?.startsWith("session-part:") ? row.id.split(":")[1] : row.id
}

// Anonymous rows (including shell output) have an explicit undefined ID.
// Leave Solid's slot placeholders and navigation spacers alone.
function rowsOf(scroll: ScrollBoxRenderable) {
	return scroll
		.getChildren()
		.filter(
			(row) =>
				!row.id ||
				row.id.startsWith("msg_") ||
				row.id.startsWith("session-part:"),
		)
}

function transcript(
	node: Renderable,
	ids: Set<string>,
): ScrollBoxRenderable | undefined {
	if (!node.visible) return
	if (node instanceof ScrollBoxRenderable) {
		const rows = rowsOf(node)
		if (
			rows.some((row) => ids.has(messageID(row) ?? "")) ||
			(ids.size &&
				node.stickyStart === "bottom" &&
				rows.length &&
				rows.every((row) => row.getMargin(1).value === 1))
		)
			return node
		return
	}
	for (const child of node.getChildren()) {
		const match = transcript(child, ids)
		if (match) return match
	}
}

function summary(messages: SessionMessageInfo[]) {
	let users = 0,
		steps = 0,
		tools = 0,
		cost = 0,
		elapsed = 0
	const agents = new Set<string>()
	for (const message of messages) {
		if (message.type === "user" || message.type === "shell") users++
		if (message.type !== "assistant") continue
		steps++
		agents.add(message.agent)
		tools += message.content.filter((part) => part.type === "tool").length
		cost += message.cost ?? 0
		if (message.time.completed)
			elapsed += message.time.completed - message.time.created
	}
	const seconds = Math.round(elapsed / 1000)
	const duration =
		seconds >= 3600
			? `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m`
			: seconds >= 60
				? `${Math.floor(seconds / 60)}m ${seconds % 60}s`
				: `${seconds}s`
	const stats = [
		{ value: String(users), label: users === 1 ? " prompt" : " prompts" },
	]
	if (agents.size)
		stats.push({
			value: String(agents.size),
			label: agents.size === 1 ? " agent" : " agents",
		})
	if (tools)
		stats.push({
			value: String(tools),
			label: tools === 1 ? " tool" : " tools",
		})
	if (elapsed) stats.push({ value: duration, label: "" })
	if (cost) stats.push({ value: `$${cost.toFixed(2)}`, label: "" })
	return { count: users + steps, stats }
}

export default {
	id: "wipe",
	setup({ renderer, ui, keymap, data, theme }: Context) {
		let expand: (() => void) | undefined
		let sweptScroll: ScrollBoxRenderable | undefined

		function wipe() {
			const route = ui.router.current()
			if (route.type !== "session") return
			const id = route.sessionID
			const revert = data.session.get(id)?.revert?.messageID
			const messages = data.session.message
				.list(id)
				.filter((m) => !revert || m.id < revert)
			const ids = new Set<string>(messages.map((m) => m.id))
			const scroll = transcript(renderer.root, ids)
			if (!scroll?.parent) {
				ui.toast.show({
					message: "No transcript rows found to fold",
					variant: "info",
				})
				return
			}
			if (scroll === sweptScroll && rowsOf(scroll).every((row) => !row.visible))
				return expand?.()
			expand?.()
			const hidden = new Set<Renderable>()
			const hide = (row: Renderable) => {
				if (!row.visible) return
				hidden.add(row)
				row.visible = false
			}
			const { count, stats } = summary(messages)
			const accent = fg(theme.text.feedback.info.base)
			const muted = fg(theme.text.muted)
			const base = theme.background.raised.base
			const lift = (channel: number) => channel + (1 - channel) * 0.05
			const highlight = RGBA.fromValues(
				lift(base.r),
				lift(base.g),
				lift(base.b),
			)
			let hovered = false
			function label(width: number) {
				const title = `${count} previous message${count === 1 ? "" : "s"}`
				const action = "expand"
				const gap = width - title.length - action.length - 8
				const hint = gap > 0 ? " ".repeat(gap) + action : ""
				const ink = hovered ? accent : muted
				const content = t`  ${ink("▶")}  ${bold(title)}${ink(hint)}`
				let used = 0
				for (const stat of stats) {
					const size = stat.value.length + stat.label.length
					const wrap = !used || used + 3 + size > width - 7
					content.chunks.push(
						muted(wrap ? "\n     " : " · "),
						fg(theme.text.base)(stat.value),
						muted(stat.label),
					)
					used = (wrap ? 0 : used + 3) + size
				}
				return content
			}
			const text = new TextRenderable(renderer, {
				content: label(scroll.width),
				fg: theme.text.base,
				selectable: false,
			})
			const card = new BoxRenderable(renderer, {
				width: "100%",
				border: ["left"],
				borderStyle: "heavy",
				borderColor: theme.text.feedback.info.base,
				backgroundColor: base,
				paddingRight: 1,
				paddingY: 1,
				flexShrink: 0,
				onSizeChange() {
					text.content = label(this.width)
				},
				onMouseOver() {
					hovered = true
					this.backgroundColor = highlight
					text.content = label(this.width)
				},
				onMouseOut() {
					hovered = false
					this.backgroundColor = base
					text.content = label(this.width)
				},
				onMouseUp: (event) => {
					if (event.button === 0) expand?.()
				},
			})
			card.add(text)
			// Stay outside the virtual list: OpenCode indexes its children
			// directly for scrolling, resizing and jump-to-message.
			scroll.parent.insertBefore(card, scroll)
			rowsOf(scroll).forEach(hide)
			const restore = () => {
				renderer.removeFrameCallback(refresh)
				for (const row of hidden) if (!row.isDestroyed) row.visible = true
				if (!card.isDestroyed) card.destroyRecursively()
				expand = undefined
				sweptScroll = undefined
			}
			// Scrolling can mount earlier pages after the wipe.
			const cutoff = messages.at(-1)!.id
			const refresh = async () => {
				const current = ui.router.current()
				if (
					current.type !== "session" ||
					current.sessionID !== id ||
					scroll.isDestroyed ||
					card.isDestroyed
				)
					return restore()
				for (const row of hidden) if (row.isDestroyed) hidden.delete(row)
				const rows = rowsOf(scroll)
				let end = rows.findLastIndex((row) => hidden.has(row))
				for (const [index, row] of rows.entries()) {
					const key = messageID(row)
					if (!key?.startsWith("msg_")) continue
					if (key > cutoff) break
					end = Math.max(end, index)
				}
				for (let i = 0; i <= end; i++) hide(rows[i]!)
			}
			expand = restore
			sweptScroll = scroll
			renderer.setFrameCallback(refresh)
			void refresh()
		}

		const remove = ui.slot({
			append: "app",
			render: () => {
				keymap.layer(() => ({
					mode: "global",
					commands: [
						{
							id: "wipe.collapse",
							title: "Sweep messages or expand if all are swept",
							slash: { name: "sweep" },
							run: wipe,
						},
						{
							id: "wipe.expand",
							title: "Expand previous messages",
							slash: { name: "unsweep" },
							run: () => expand?.(),
						},
					],
				}))
				return null
			},
		})
		return () => {
			expand?.()
			remove()
		}
	},
}
