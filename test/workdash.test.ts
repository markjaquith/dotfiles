import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
	agencyStatus,
	classifyWorker,
	fetchLive,
	findAgencyRoot,
	type Exec,
	type Live,
	pad,
	parsePr,
	parseWorker,
	render,
	type State,
	visibleLength,
} from "../bin/workdash.ts"

const plain = (lines: string[]) =>
	lines.map((line) => line.replace(/\x1b\[[0-9;]*m/g, ""))

const emptyLive = (): Live => ({
	pr: new Map(),
	task: new Map(),
	worker: new Map(),
})

describe("parsePr", () => {
	test("full repo ref uses the repo name as its label", () => {
		expect(parsePr("acme/api-server#123")).toEqual({
			repo: "acme/api-server",
			number: "123",
			label: "api-server#123",
		})
	})

	test("aliases resolve both ways", () => {
		const repos = { api: "acme/api-server" }
		expect(parsePr("api#1", repos)?.repo).toBe("acme/api-server")
		expect(parsePr("acme/api-server#1", repos)?.label).toBe("api#1")
	})

	test("bare repo names need a default owner", () => {
		expect(parsePr("web#9", {}, "acme")?.repo).toBe("acme/web")
		expect(parsePr("web#9", {}, undefined)).toBeUndefined()
	})

	test("rejects junk", () => {
		expect(parsePr("not a pr")).toBeUndefined()
	})
})

describe("parseWorker", () => {
	test("accepts prefixed and bare Rex block ids", () => {
		expect(parseWorker("rex:block:1")).toEqual({ mux: "rex", id: "block:1" })
		expect(parseWorker("block:1")).toEqual({ mux: "rex", id: "block:1" })
		expect(parseWorker("herdr:p3")).toEqual({ mux: "herdr", id: "p3" })
		expect(parseWorker("nope")).toBeUndefined()
	})
})

describe("classifyWorker", () => {
	test("detects questions, work in progress, and idle", () => {
		expect(classifyWorker("…\n  Questions\n  1. Pick one")).toBe("input")
		expect(classifyWorker("⬝⬝ esc interrupt  12K")).toBe("working")
		expect(classifyWorker("Build · done")).toBe("idle")
	})
})

describe("agency status", () => {
	const root = mkdtempSync(join(tmpdir(), "workdash-"))
	writeFileSync(join(root, "agency.json"), "{}")
	mkdirSync(join(root, "tasks", "t1", "phases", "p1"), { recursive: true })
	mkdirSync(join(root, "archive", "tasks", "t2"), { recursive: true })
	writeFileSync(
		join(root, "tasks", "t1", "TASK.md"),
		"---\nstatus: working\n---\n",
	)
	writeFileSync(
		join(root, "tasks", "t1", "phases", "p1", "PHASE.md"),
		"---\nstatus: open\n---\n",
	)
	writeFileSync(
		join(root, "archive", "tasks", "t2", "TASK.md"),
		"---\nstatus: done\n---\n",
	)

	test("finds the nearest agency root", () => {
		mkdirSync(join(root, "tmp", "deep"), { recursive: true })
		expect(findAgencyRoot(join(root, "tmp", "deep"))).toBe(root)
	})

	test("reads tasks, phases, and archived tasks", () => {
		expect(agencyStatus(root, "t1")).toBe("working")
		expect(agencyStatus(root, "t1/p1")).toBe("open")
		expect(agencyStatus(root, "t2")).toBe("done (archived)")
		expect(agencyStatus(root, "missing")).toBe("missing")
		expect(agencyStatus(undefined, "t1")).toBe("no agency root")
	})
})

describe("render", () => {
	const state: State = {
		title: "Effort",
		repos: { api: "acme/api-server" },
		groups: [
			{
				rows: [
					{ ticket: "ABC-1", summary: "Merged thing", pr: "api#1" },
					{ ticket: "ABC-2", summary: "Draft thing", pr: "api#2" },
					{ ticket: "ABC-3", summary: "Queued thing", pr: "api#3" },
					{
						ticket: "next",
						summary: "Later",
						note: "starts when ABC-2 merges",
					},
				],
			},
			{
				title: "Related",
				rows: [{ ticket: "ABC-9", summary: "Someone else" }],
			},
		],
		sections: [
			{ title: "Up next", items: ["Do the thing"] },
			{ title: "Empty", items: [] },
		],
	}
	const live = emptyLive()
	live.pr.set("api#1", {
		state: "MERGED",
		draft: false,
		review: "APPROVED",
		queued: false,
		failing: 0,
		pending: 0,
		checks: 3,
	})
	live.pr.set("api#2", {
		state: "OPEN",
		draft: true,
		review: "REVIEW_REQUIRED",
		queued: false,
		failing: 1,
		pending: 0,
		checks: 3,
	})
	live.pr.set("api#3", {
		state: "OPEN",
		draft: false,
		review: "APPROVED",
		queued: true,
		failing: 0,
		pending: 0,
		checks: 3,
	})

	const lines = plain(render(state, live, { cols: 160, rows: 100 }))

	test("shows PR states and leaves review blank for drafts", () => {
		const draft = lines.find((line) => line.includes("ABC-2"))!
		expect(draft).toContain("draft")
		expect(draft).toContain("1 failing")
		expect(draft).not.toContain("needed")
		expect(lines.find((line) => line.includes("ABC-1"))).toContain("merged")
		expect(lines.find((line) => line.includes("ABC-3"))).toContain("queued")
	})

	test("shows notes in full", () => {
		expect(lines.find((line) => line.includes("next"))).toContain(
			"starts when ABC-2 merges",
		)
	})

	test("renders group titles and non-empty sections only", () => {
		expect(lines).toContain(" RELATED")
		expect(lines).toContain(" UP NEXT")
		expect(lines).not.toContain(" EMPTY")
	})

	test("columns are as wide as their content", () => {
		const header = lines.find((line) => line.startsWith(" TICKET"))!
		expect(header.indexOf("SUMMARY")).toBe(" TICKET  ".length)
	})

	test("hides PR and AGENCY columns no row uses", () => {
		const bare = {
			title: "t",
			groups: [{ rows: [{ ticket: "X-1", summary: "s", note: "n" }] }],
		}
		const header = plain(
			render(bare, emptyLive(), { cols: 160, rows: 100 }),
		).find((line) => line.startsWith(" TICKET"))!
		expect(header).not.toContain("PR")
		expect(header).not.toContain("AGENCY")
		expect(header).toContain("AGENT / NOTE")
		const full = lines.find((line) => line.startsWith(" TICKET"))!
		expect(full).toContain("REVIEW")
	})

	test("only the summary column shrinks when narrow", () => {
		const narrow = plain(render(state, live, { cols: 80, rows: 100 }))
		const row = narrow.find((line) => line.includes("ABC-1"))!
		expect(row).toContain("api#1")
		expect(visibleLength(row)).toBeLessThan(80)
	})
})

describe("pad", () => {
	test("pads and truncates by visible width", () => {
		expect(pad("\x1b[31mab\x1b[0m", 4)).toBe("\x1b[31mab\x1b[0m  ")
		expect(pad("abcdef", 4)).toBe("abc…")
	})
})

describe("fetchLive", () => {
	test("queries PRs and workers in parallel through the injected runner", async () => {
		const root = mkdtempSync(join(tmpdir(), "workdash-live-"))
		const statePath = join(root, "workdash.json")
		const calls: string[][] = []
		const run: Exec = async (argv) => {
			calls.push(argv)
			if (argv[0] === "gh" && argv[1] === "pr")
				return JSON.stringify({
					state: "OPEN",
					isDraft: false,
					reviewDecision: "APPROVED",
					statusCheckRollup: [
						{ conclusion: "SUCCESS" },
						{ conclusion: "CANCELLED" },
					],
				})
			if (argv[0] === "gh") return "QUEUED\n"
			if (argv[0] === "rex") return "… esc interrupt"
			return undefined
		}
		const live = await fetchLive(
			{
				title: "t",
				groups: [
					{ rows: [{ ticket: "A", pr: "acme/web#5", worker: "block:9" }] },
				],
			},
			statePath,
			run,
		)
		expect(live.pr.get("acme/web#5")).toMatchObject({
			queued: true,
			failing: 0,
			checks: 2,
		})
		expect(live.worker.get("block:9")).toBe("working")
		expect(calls.some((argv) => argv.includes("graphql"))).toBe(true)
	})
})
