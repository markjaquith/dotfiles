import { execFile, spawnSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

// ---------- state file ----------

export type Row = {
	ticket: string
	summary?: string
	// "owner/repo#123", or "<alias>#123" where the alias is defined in `repos`.
	pr?: string | null
	// Agency task id, or "task-id/phase-id".
	task?: string | null
	// "rex:<block-id>", "herdr:<pane-id>", or a bare Rex block id.
	worker?: string | null
	// Shown in the AGENT / NOTE column when there's no worker.
	note?: string | null
}

export type Group = { title?: string; rows: Row[] }
export type Section = { title: string; items: string[]; bullet?: string }

export type State = {
	title: string
	refresh_seconds?: number
	// Directory containing agency.json. Defaults to the nearest ancestor of the
	// state file that has one.
	agency_root?: string
	// Short labels for PR repos, e.g. { "api": "acme/api-server" }.
	repos?: Record<string, string>
	// Owner for bare "repo#N" refs. Falls back to $WORKDASH_DEFAULT_OWNER.
	default_owner?: string
	groups: Group[]
	sections?: Section[]
}

export function readState(path: string): State {
	const raw = JSON.parse(readFileSync(path, "utf8")) as Partial<State>
	if (typeof raw.title !== "string") throw new Error("state needs a title")
	if (!Array.isArray(raw.groups)) throw new Error("state needs a groups array")
	return raw as State
}

export function findAgencyRoot(start: string): string | undefined {
	let dir = resolve(start)
	for (;;) {
		if (existsSync(join(dir, "agency.json"))) return dir
		const parent = dirname(dir)
		if (parent === dir) return undefined
		dir = parent
	}
}

// ---------- refs ----------

export type PrRef = { repo: string; number: string; label: string }

export function parsePr(
	ref: string,
	repos: Record<string, string> = {},
	defaultOwner: string | undefined = process.env.WORKDASH_DEFAULT_OWNER,
): PrRef | undefined {
	const match = /^([^#\s]+)#(\d+)$/.exec(ref.trim())
	if (!match) return undefined
	const [, name, number] = match as unknown as [string, string, string]
	const aliased = repos[name]
	if (aliased) return { repo: aliased, number, label: `${name}#${number}` }
	if (!name.includes("/") && !defaultOwner) return undefined
	const repo = name.includes("/") ? name : `${defaultOwner}/${name}`
	const alias = Object.entries(repos).find(([, full]) => full === repo)?.[0]
	const short = alias ?? repo.split("/").pop() ?? repo
	return { repo, number, label: `${short}#${number}` }
}

export function parseWorker(
	ref: string,
): { mux: "rex" | "herdr"; id: string } | undefined {
	if (ref.startsWith("herdr:")) return { mux: "herdr", id: ref.slice(6) }
	if (ref.startsWith("rex:")) return { mux: "rex", id: ref.slice(4) }
	if (ref.startsWith("block:")) return { mux: "rex", id: ref }
	return undefined
}

// ---------- live data ----------

export type PrInfo =
	| { error: true }
	| {
			error?: false
			state: "OPEN" | "MERGED" | "CLOSED"
			draft: boolean
			review: string
			queued: boolean
			failing: number
			pending: number
			checks: number
	  }

export type WorkerStatus = "working" | "input" | "idle" | "closed"

export type Live = {
	pr: Map<string, PrInfo>
	task: Map<string, string>
	worker: Map<string, WorkerStatus>
}

export type Exec = (
	argv: string[],
	timeoutMs: number,
) => Promise<string | undefined>

const exec: Exec = (argv, timeoutMs) =>
	new Promise((resolve) => {
		execFile(
			argv[0]!,
			argv.slice(1),
			{ encoding: "utf8", timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 },
			(error, stdout) => resolve(error ? undefined : stdout),
		)
	})

const FAILING = new Set(["FAILURE", "ERROR", "TIMED_OUT", "ACTION_REQUIRED"])
const PENDING = new Set([
	"PENDING",
	"IN_PROGRESS",
	"QUEUED",
	"EXPECTED",
	"WAITING",
	"",
])

export async function prInfo(pr: PrRef, run: Exec = exec): Promise<PrInfo> {
	const raw = await run(
		[
			"gh",
			"pr",
			"view",
			pr.number,
			"-R",
			pr.repo,
			"--json",
			"state,isDraft,reviewDecision,statusCheckRollup",
		],
		30_000,
	)
	if (raw === undefined) return { error: true }
	const data = JSON.parse(raw) as {
		state: "OPEN" | "MERGED" | "CLOSED"
		isDraft: boolean
		reviewDecision?: string | null
		statusCheckRollup?: { conclusion?: string | null; state?: string | null }[]
	}
	// CANCELLED is left out of failures: superseded housekeeping runs are noise.
	const states = (data.statusCheckRollup ?? []).map((check) =>
		(check.conclusion || check.state || "").toUpperCase(),
	)
	let queued = false
	if (data.state === "OPEN") {
		const [owner, name] = pr.repo.split("/")
		const entry = await run(
			[
				"gh",
				"api",
				"graphql",
				"-f",
				"query=query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){mergeQueueEntry{state}}}}",
				"-F",
				`o=${owner}`,
				"-F",
				`r=${name}`,
				"-F",
				`n=${pr.number}`,
				"--jq",
				'.data.repository.pullRequest.mergeQueueEntry.state // ""',
			],
			30_000,
		)
		queued = Boolean(entry?.trim())
	}
	return {
		state: data.state,
		draft: data.isDraft,
		review: data.reviewDecision ?? "",
		queued,
		failing: states.filter((s) => FAILING.has(s)).length,
		pending: states.filter((s) => PENDING.has(s)).length,
		checks: states.length,
	}
}

export function agencyStatus(root: string | undefined, task: string): string {
	if (!root) return "no agency root"
	const [taskId, phaseId] = task.split("/")
	const relative = phaseId
		? join(taskId!, "phases", phaseId, "PHASE.md")
		: join(taskId!, "TASK.md")
	for (const [base, archived] of [
		["tasks", false],
		[join("archive", "tasks"), true],
	] as const) {
		const path = join(root, base, relative)
		if (!existsSync(path)) continue
		const head = readFileSync(path, "utf8").slice(0, 4000)
		const status = /^status:\s*(\S+)/m.exec(head)?.[1] ?? "?"
		return archived ? `${status} (archived)` : status
	}
	return "missing"
}

export function classifyWorker(
	screen: string,
): Exclude<WorkerStatus, "closed"> {
	const tail = screen.split("\n").slice(-40).join("\n")
	if (/Questions|Select an option|\[y\/N\]|Permission/.test(tail))
		return "input"
	if (tail.includes("esc interrupt")) return "working"
	return "idle"
}

export async function workerStatus(
	ref: string,
	run: Exec = exec,
): Promise<WorkerStatus> {
	const worker = parseWorker(ref)
	if (!worker) return "closed"
	const argv =
		worker.mux === "rex"
			? [
					"rex",
					"capture",
					...(process.env.REX_SESSION ? ["-s", process.env.REX_SESSION] : []),
					"-b",
					worker.id,
					"--trim",
					"--unwrap",
				]
			: [
					"herdr",
					"pane",
					"read",
					worker.id,
					"--source",
					"recent",
					"--lines",
					"60",
				]
	const screen = await run(argv, 10_000)
	return screen === undefined ? "closed" : classifyWorker(screen)
}

export async function fetchLive(
	state: State,
	statePath: string,
	run: Exec = exec,
): Promise<Live> {
	const root = state.agency_root
		? resolve(dirname(statePath), state.agency_root)
		: findAgencyRoot(dirname(statePath))
	const live: Live = { pr: new Map(), task: new Map(), worker: new Map() }
	const jobs: Promise<void>[] = []
	for (const row of state.groups.flatMap((group) => group.rows)) {
		const pr = row.pr
			? parsePr(
					row.pr,
					state.repos,
					state.default_owner ?? process.env.WORKDASH_DEFAULT_OWNER,
				)
			: undefined
		const prRef = row.pr
		if (pr && prRef)
			jobs.push(prInfo(pr, run).then((info) => void live.pr.set(prRef, info)))
		if (row.task) live.task.set(row.task, agencyStatus(root, row.task))
		const worker = row.worker
		if (worker)
			jobs.push(
				workerStatus(worker, run).then(
					(status) => void live.worker.set(worker, status),
				),
			)
	}
	await Promise.all(jobs)
	return live
}

// ---------- rendering ----------

const RESET = "\x1b[0m"
const COLORS = {
	green: "\x1b[32m",
	red: "\x1b[31m",
	yellow: "\x1b[33m",
	blue: "\x1b[34m",
	magenta: "\x1b[35m",
	cyan: "\x1b[36m",
	grey: "\x1b[90m",
	brown: "\x1b[38;2;154;103;0m", // GitHub merge queue (#9a6700)
	purple: "\x1b[38;2;130;80;223m", // GitHub merged (#8250df)
} as const
type Color = keyof typeof COLORS

// Nerd Font Octicons.
const ICON_MERGED = "\uf419" // nf-oct-git_merge
const ICON_QUEUED = "\uf4db" // nf-oct-git_merge_queue
const ICON_DRAFT = "\uf4dd" // nf-oct-git_pull_request_draft

export function paint(text: string, color?: Color, bold = false): string {
	const prefix = (bold ? "\x1b[1m" : "") + (color ? COLORS[color] : "")
	return prefix ? `${prefix}${text}${RESET}` : text
}

const ANSI = /\x1b\[[0-9;]*m/g
export const visibleLength = (text: string) =>
	[...text.replace(ANSI, "")].length

export function pad(text: string, width: number): string {
	const length = visibleLength(text)
	if (length <= width) return text + " ".repeat(width - length)
	const plain = [...text.replace(ANSI, "")]
	return `${plain.slice(0, Math.max(0, width - 1)).join("")}…`
}

const NONE = paint("—", "grey")

function prCells(row: Row, state: State, live: Live): string[] {
	if (!row.pr) return [NONE, "", "", ""]
	const pr = parsePr(
		row.pr,
		state.repos,
		state.default_owner ?? process.env.WORKDASH_DEFAULT_OWNER,
	)
	if (!pr) return [paint(row.pr, "red"), paint("? bad ref", "red"), "", ""]
	const info = live.pr.get(row.pr)
	if (!info) return [pr.label, paint("…", "grey"), "", ""]
	if (info.error) return [pr.label, paint("? fetch failed", "red"), "", ""]
	if (info.state === "MERGED")
		return [pr.label, paint(`${ICON_MERGED} merged`, "purple"), "", ""]
	if (info.state === "CLOSED")
		return [pr.label, paint("✗ closed", "red"), "", ""]
	const prState = info.queued
		? paint(`${ICON_QUEUED} queued`, "brown")
		: info.draft
			? paint(`${ICON_DRAFT} draft`, "grey")
			: paint("○ open", "cyan")
	const ci = info.failing
		? paint(`✗ ${info.failing} failing`, "red")
		: info.pending
			? paint(`● ${info.pending} running`, "yellow")
			: info.checks
				? paint("✔ green", "green")
				: NONE
	// Drafts aren't asking for review yet.
	const review = info.draft
		? ""
		: info.review === "APPROVED"
			? paint("✔ approved", "green")
			: info.review === "CHANGES_REQUESTED"
				? paint("✗ changes", "red")
				: info.review === "REVIEW_REQUIRED"
					? paint("… needed", "yellow")
					: NONE
	return [pr.label, prState, ci, review]
}

function agencyCell(row: Row, live: Live): string {
	if (!row.task) return NONE
	const status = live.task.get(row.task) ?? "…"
	const archived = status.endsWith(" (archived)")
	const name = status.replace(" (archived)", "")
	const color: Color =
		name === "done" ? "green" : name === "working" ? "cyan" : "grey"
	return paint(name, color) + (archived ? paint(" ⌂", "grey") : "")
}

function agentCell(row: Row, live: Live): string {
	if (!row.worker) return row.note ? paint(row.note, "yellow") : ""
	switch (live.worker.get(row.worker)) {
		case "working":
			return paint("● working", "green")
		case "input":
			return paint("? needs input", "yellow", true)
		case "idle":
			return paint("◌ idle", "grey")
		case "closed":
			return paint("✗ tab closed", "grey")
		default:
			return paint("…", "grey")
	}
}

const HEADERS = [
	"TICKET",
	"SUMMARY",
	"PR",
	"STATE",
	"CI",
	"REVIEW",
	"AGENCY",
	"AGENT / NOTE",
]
const SUMMARY = 1
const GAP = 2

export type View = {
	cols: number
	rows: number
	updated?: Date
	refreshing?: boolean
	help?: boolean
	statePath?: string
}

export function render(state: State, live: Live, view: View): string[] {
	const { cols } = view
	const out: string[] = []
	const stamp = view.updated
		? view.updated.toTimeString().slice(0, 8)
		: "--:--:--"
	const right = `updated ${stamp}${view.refreshing ? " ⟳" : ""}`
	out.push(
		` ${paint(state.title, "blue", true)}${" ".repeat(Math.max(1, cols - visibleLength(state.title) - right.length - 3))}${paint(right, "grey")}`,
	)
	out.push(paint("─".repeat(Math.max(0, cols - 1)), "grey"))

	// Hide the PR columns when no row has a PR, and AGENCY when no row has a task.
	const allRows = state.groups.flatMap((group) => group.rows)
	const hasPr = allRows.some((row) => row.pr)
	const hasTask = allRows.some((row) => row.task)
	const keep = HEADERS.map((_, i) =>
		i >= 2 && i <= 5 ? hasPr : i === 6 ? hasTask : true,
	)
	const headers = HEADERS.filter((_, i) => keep[i])

	const tables = state.groups.map((group) => ({
		title: group.title,
		rows: group.rows.map((row) =>
			[
				paint(row.ticket, group.title ? "magenta" : undefined, !group.title),
				row.summary ?? "",
				...prCells(row, state, live),
				agencyCell(row, live),
				agentCell(row, live),
			].filter((_, i) => keep[i]),
		),
	}))

	// Each column is exactly as wide as its widest cell; only SUMMARY shrinks.
	let widths = headers.map((header) => header.length)
	for (const cells of tables.flatMap((table) => table.rows))
		widths = widths.map((width, i) =>
			Math.max(width, visibleLength(cells[i] ?? "")),
		)
	const overflow =
		widths.reduce((a, b) => a + b, 0) + GAP * (widths.length - 1) + 2 - cols
	if (overflow > 0) widths[SUMMARY] = Math.max(8, widths[SUMMARY]! - overflow)

	const line = (cells: string[]) =>
		` ${cells.map((cell, i) => pad(cell, widths[i]!)).join(" ".repeat(GAP))}`.trimEnd()

	out.push(line(headers.map((header) => paint(header, "grey", true))))
	tables.forEach((table, index) => {
		if (index > 0 || table.title) out.push("")
		if (table.title)
			out.push(` ${paint(table.title.toUpperCase(), "grey", true)}`)
		for (const cells of table.rows) out.push(line(cells))
	})

	for (const section of state.sections ?? []) {
		if (!section.items.length) continue
		out.push("", ` ${paint(section.title.toUpperCase(), "grey", true)}`)
		const bullet = section.bullet ?? "›"
		for (const item of section.items)
			out.push(` ${paint(`${bullet} `, "cyan")}${item}`)
	}

	if (view.help) {
		out.push("", ` ${paint("KEYS", "grey", true)}`)
		for (const [key, desc] of [
			["r", "refresh now"],
			["?", "toggle this help"],
			["Esc", "close help"],
			["C-c", "quit"],
		])
			out.push(`   ${paint(pad(key!, 5), "cyan")}${desc}`)
		if (view.statePath)
			out.push(`   ${paint(`state: ${view.statePath}`, "grey")}`)
	}

	return out
		.slice(0, Math.max(1, view.rows - 1))
		.map((row) => (visibleLength(row) < cols ? row : pad(row, cols - 1)))
}

// ---------- CLI ----------

const USAGE = `Usage: workdash [STATE]              live dashboard (default: $WORKDASH_STATE or ./workdash.json)
       workdash --once [STATE]       render once to stdout and exit
       workdash init STATE --title T create a starter state file
       workdash open [STATE]         run the dashboard in a split to the right (Rex or Herdr), unfocused
Keys: r refresh · ? help · Esc close help · C-c quit`

function statePathFrom(arg: string | undefined): string {
	return resolve(arg ?? process.env.WORKDASH_STATE ?? "workdash.json")
}

export function starterState(title: string): State {
	return {
		title,
		repos: {},
		groups: [{ rows: [] }],
		sections: [
			{ title: "Up next", items: [] },
			{ title: "Notes", items: [], bullet: "·" },
			{ title: "Watching", items: [], bullet: "◉" },
		],
	}
}

function openSplit(path: string): number {
	const command = ["workdash", path]
	const argv = process.env.HERDR_ENV
		? [
				"herdr",
				"pane",
				"split",
				"--current",
				"--direction",
				"right",
				"--",
				...command,
			]
		: process.env.REX_SESSION
			? [
					"rex",
					"split",
					"-s",
					process.env.REX_SESSION,
					...(process.env.REX_BLOCK ? ["-b", process.env.REX_BLOCK] : []),
					"--split=right",
					"--focus=false",
					"--label",
					"workdash",
					"--",
					...command,
				]
			: undefined
	if (!argv) {
		console.error("workdash open needs Rex (REX_SESSION) or Herdr (HERDR_ENV)")
		return 1
	}
	const result = spawnSync(argv[0]!, argv.slice(1), { stdio: "inherit" })
	return result.status ?? 1
}

async function runLive(path: string): Promise<number> {
	const stdin = process.stdin
	const stdout = process.stdout
	let state: State = { title: "loading…", groups: [] }
	let live: Live = { pr: new Map(), task: new Map(), worker: new Map() }
	let updated: Date | undefined
	let refreshing = false
	let help = false
	let timer: ReturnType<typeof setTimeout> | undefined

	const draw = () => {
		const cols = stdout.columns || 100
		const rows = stdout.rows || 30
		const body = render(state, live, {
			cols,
			rows,
			updated,
			refreshing,
			help,
			statePath: path,
		})
		const footer = paint(
			` r refresh · ? help · C-c quit · auto every ${state.refresh_seconds ?? 45}s`,
			"grey",
		)
		stdout.write(
			`\x1b[H${body.map((line) => `${line}\x1b[K`).join("\n")}\x1b[J\x1b[${rows};1H${footer}\x1b[K`,
		)
	}

	const refresh = async () => {
		clearTimeout(timer)
		refreshing = true
		draw()
		try {
			const next = readState(path)
			live = await fetchLive(next, path)
			state = next
		} catch (error) {
			state = { title: `state error: ${(error as Error).message}`, groups: [] }
		}
		updated = new Date()
		refreshing = false
		draw()
		timer = setTimeout(refresh, (state.refresh_seconds ?? 45) * 1000)
	}

	let done: () => void = () => {}
	const finished = new Promise<void>((resolve) => (done = resolve))
	const restore = () => {
		clearTimeout(timer)
		if (stdin.isTTY) stdin.setRawMode(false)
		stdout.write("\x1b[?25h\x1b[?1049l")
	}
	process.on("SIGTERM", () => {
		restore()
		process.exit(0)
	})
	stdout.write("\x1b[?1049h\x1b[?25l\x1b[2J")
	if (stdin.isTTY) stdin.setRawMode(true)
	stdin.resume()
	stdin.on("data", (chunk: Buffer) => {
		const key = chunk.toString()
		if (key === "\x03") return done()
		if (key === "r" || key === "R") void refresh()
		else if (key === "?") help = !help
		else if (key === "\x1b") help = false
		draw()
	})
	stdout.on("resize", draw)
	void refresh()
	await finished
	restore()
	stdin.pause()
	return 0
}

export async function main(args: string[]): Promise<number> {
	const [first, ...rest] = args
	if (first === "-h" || first === "--help") {
		console.log(USAGE)
		return 0
	}
	if (first === "init") {
		const path = rest[0]
		const titleIndex = rest.indexOf("--title")
		const title = titleIndex >= 0 ? rest[titleIndex + 1] : undefined
		if (!path || !title) {
			console.error(USAGE)
			return 2
		}
		if (existsSync(path)) {
			console.error(`${path} already exists`)
			return 1
		}
		writeFileSync(path, `${JSON.stringify(starterState(title), null, "\t")}\n`)
		console.log(resolve(path))
		return 0
	}
	if (first === "open") return openSplit(statePathFrom(rest[0]))
	if (first === "--once") {
		const path = statePathFrom(rest[0])
		const state = readState(path)
		const live = await fetchLive(state, path)
		const lines = render(state, live, {
			cols: process.stdout.columns || 160,
			rows: 1000,
			updated: new Date(),
		})
		console.log(lines.join("\n"))
		return 0
	}
	return runLive(statePathFrom(first))
}
