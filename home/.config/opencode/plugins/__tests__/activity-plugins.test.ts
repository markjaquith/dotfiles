import {
	afterAll,
	afterEach,
	beforeEach,
	describe,
	expect,
	spyOn,
	test,
} from "bun:test"
import { watch } from "node:fs"
import {
	chmod,
	mkdtemp,
	readFile,
	realpath,
	rm,
	writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Plugin } from "@opencode/plugin"
import Worktrunk from "../worktrunk"

type Item =
	ReturnType<Plugin.Context["event"]["subscribe"]> extends AsyncIterable<
		infer T
	>
		? T
		: never

function deferred<T>() {
	let resolve!: (value: T) => void
	const promise = new Promise<T>((done) => {
		resolve = done
	})
	return { promise, resolve }
}

// emit resolves when the consumer asks for the next event, not just on delivery.
function events() {
	let pending = deferred<IteratorResult<Item>>()
	let ready = deferred<void>()
	let consumed: (() => void) | undefined
	let closed = false
	let signal: AbortSignal | undefined
	const close = () => {
		closed = true
		signal?.removeEventListener("abort", close)
		pending.resolve({ done: true, value: undefined })
		consumed?.()
		return Promise.resolve({ done: true as const, value: undefined })
	}
	return {
		get closed() {
			return closed
		},
		subscribe(options?: { signal?: AbortSignal }) {
			signal = options?.signal
			signal?.addEventListener("abort", close, { once: true })
			if (signal?.aborted) void close()
			return {
				[Symbol.asyncIterator]() {
					return {
						next() {
							consumed?.()
							consumed = undefined
							if (closed)
								return Promise.resolve({
									done: true as const,
									value: undefined,
								})
							ready.resolve()
							return pending.promise
						},
						return: close,
					}
				},
			}
		},
		async emit(item: unknown) {
			await ready.promise
			if (closed) return
			const done = deferred<void>()
			consumed = () => done.resolve()
			const current = pending
			pending = deferred<IteratorResult<Item>>()
			ready = deferred<void>()
			current.resolve({ done: false, value: item as Item })
			await done.promise
		},
	}
}

function harness() {
	const stream = events()
	const context = {
		location: { directory: "/test", workspaceID: "ws_test" },
		event: { subscribe: stream.subscribe },
	}
	return {
		context,
		stream,
		setup: (plugin: Plugin.Plugin) =>
			plugin.setup(context as unknown as Plugin.Context),
	}
}

const status = (type = "idle", location?: unknown) => ({
	type: "session.status",
	data: { sessionID: "ses_test", status: { type } },
	location,
})
const deleted = { type: "session.deleted", data: { sessionID: "ses_test" } }

let directory: string
let previous: NodeJS.ProcessEnv
const cleanups: Plugin.Cleanup[] = []
const errors = spyOn(console, "error").mockImplementation(() => {})

afterAll(() => errors.mockRestore())

beforeEach(async () => {
	previous = { ...process.env }
	directory = await realpath(
		await mkdtemp(join(tmpdir(), "opencode-activity-")),
	)
	for (const name of ["wt"]) {
		const executable = join(directory, name)
		await writeFile(
			executable,
			'#!/bin/sh\nprintf "%s\\n" "$PWD|$*" >> "$PLUGIN_TEST_LOG"\n',
		)
		await chmod(executable, 0o755)
	}
	process.env.PATH = `${directory}:${process.env.PATH}`
	process.env.PLUGIN_TEST_LOG = join(directory, "calls")
	errors.mockClear()
})

afterEach(async () => {
	for (const cleanup of cleanups.splice(0)) await cleanup()
	process.env = previous
	await rm(directory, { recursive: true, force: true })
})

async function setup(plugin: Plugin.Plugin, host = harness()) {
	const cleanup = await host.setup(plugin)
	if (cleanup) cleanups.push(cleanup)
	return { ...host, cleanup: cleanup ?? (() => {}) }
}

async function calls() {
	return (await readFile(join(directory, "calls"), "utf8").catch(() => ""))
		.trim()
		.split("\n")
		.filter(Boolean)
}

describe("worktrunk Promise plugin", () => {
	test("sets busy/retry/idle markers in the plugin location, clears on delete, and closes the stream", async () => {
		const host = harness()
		host.context.location.directory = directory
		const running = await setup(Worktrunk, host)
		await host.stream.emit(status("busy"))
		await host.stream.emit(status("retry"))
		await host.stream.emit(status())
		await host.stream.emit(status("busy", { directory: "/other" }))
		await host.stream.emit(deleted)
		expect(await calls()).toEqual([
			`${directory}|config state marker set \u{1f916}`,
			`${directory}|config state marker set \u{1f916}`,
			`${directory}|config state marker set \u{1f4ac}`,
			`${directory}|config state marker clear`,
		])
		await running.cleanup()
		expect(host.stream.closed).toBe(true)
		await host.stream.emit(status())
		expect(await calls()).toHaveLength(4)
	})

	test("missing wt is harmless and does not terminate the stream", async () => {
		await rm(join(directory, "wt"))
		process.env.PATH = directory
		const host = harness()
		host.context.location.directory = directory
		await setup(Worktrunk, host)
		await host.stream.emit(status("busy"))
		await host.stream.emit(deleted)
		expect(errors).not.toHaveBeenCalled()
	})
})

test.each([Worktrunk])(
	"%s unload aborts an in-flight subprocess without leaving the listener running",
	async (plugin) => {
		const executable = join(directory, "wt")
		await writeFile(
			executable,
			'#!/bin/sh\nprintf started >> "$PLUGIN_TEST_LOG"\nexec /bin/sleep 60\n',
		)
		const started = deferred<void>()
		const watcher = watch(directory, (_event, name) => {
			if (name === "calls") started.resolve()
		})
		try {
			const host = harness()
			host.context.location.directory = directory
			const running = await setup(plugin, host)
			const pending = host.stream.emit(status("busy"))
			await started.promise
			await running.cleanup()
			await pending
			expect(host.stream.closed).toBe(true)
			expect(errors).not.toHaveBeenCalled()
		} finally {
			watcher.close()
		}
	},
)
