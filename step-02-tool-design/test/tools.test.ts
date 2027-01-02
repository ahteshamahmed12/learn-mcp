import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { beforeEach, expect, it } from "vite-plus/test";
import { createServer } from "../src/server.ts";
import type { Send } from "./mcp.ts";
import { call, rpc } from "./mcp.ts";

async function save(customer: string, text = "Wants a price list on Friday."): Promise<string> {
	const reply = await call("create_note", { customer, kind: "call", text });
	const id = /note_[0-9a-f]{12}/.exec(reply.text)?.[0];
	if (!id) {
		throw new Error(`No ID in: ${reply.text}`);
	}
	return id;
}

// Each test starts with empty storage. This is the local copy of KV, not the
// one at Cloudflare.
beforeEach(async () => {
	const { keys } = await env.NOTES.list();
	await Promise.all(keys.map((key) => env.NOTES.delete(key.name)));
});

it("offers the four notes tools with the right required inputs", async () => {
	const { result } = await rpc("tools/list", {});
	const required = Object.fromEntries(
		(result?.tools ?? []).map((t) => [t.name, t.inputSchema.required ?? []]),
	);
	expect(required).toEqual({
		list_notes: [],
		get_note: ["id"],
		create_note: ["customer", "kind", "text"],
		delete_note: ["id"],
	});
});

it("labels each tool with what it can change", async () => {
	const { result } = await rpc("tools/list", {});
	const tools = result?.tools ?? [];
	expect(Object.fromEntries(tools.map((t) => [t.name, t.annotations]))).toMatchObject({
		list_notes: { readOnlyHint: true, destructiveHint: false },
		get_note: { readOnlyHint: true, destructiveHint: false },
		create_note: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
		delete_note: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
	});
	expect(tools.every((t) => t.outputSchema?.type === "object")).toBe(true);
});

it("returns the same facts as data and as text", async () => {
	const input = { customer: "Karachi Foods", kind: "visit", text: "Wants a price list." };
	const created = await call("create_note", input);
	expect(created.data).toMatchObject(input);
	const id = String(created.data?.id);
	expect(created.text).toContain(id);

	const read = await call("get_note", { id });
	expect(read.data).toEqual(created.data);
	expect(read.text).toContain(input.text);

	const listed = await call("list_notes", {});
	const { text: preview, ...rest } = input;
	expect(listed.data).toMatchObject({ total: 1, notes: [{ id, ...rest, preview }] });
	expect(listed.text).toContain(id);

	const deleted = await call("delete_note", { id });
	expect(deleted.data).toEqual({ id, customer: input.customer });
	expect(deleted.text).toContain(id);
});

it("returns an empty list, not an error, when nothing matches", async () => {
	const { failed, data, text } = await call("list_notes", { customer: "Nobody" });
	expect(failed).toBe(false);
	expect(data).toEqual({ notes: [], total: 0 });
	expect(text).toContain("No notes found");
});

it("saves a note and reads it back in a separate request", async () => {
	const id = await save("Karachi Foods", "Called Ali. He wants a price list on Friday.");
	const { text } = await call("get_note", { id });
	expect(text).toContain("Karachi Foods");
	expect(text).toContain("Called Ali. He wants a price list on Friday.");
});

it("keeps the notes in KV", async () => {
	const id = await save("Karachi Foods");
	expect(await env.NOTES.get(`note:${id}`)).toContain("Karachi Foods");
});

it("lists only one customer's notes, whatever the capital letters", async () => {
	const wanted = await save("Karachi Foods");
	const other = await save("Lahore Traders");
	const { text } = await call("list_notes", { customer: "karachi" });
	expect(text).toContain(wanted);
	expect(text).not.toContain(other);
});

it("lists the newest notes first, and says how many there are", async () => {
	const dates = { old: "2026-01-01", newest: "2026-03-01", middle: "2026-02-01" };
	await Promise.all(
		Object.entries(dates).map(([customer, day]) =>
			env.NOTES.put(`note:${customer}`, "{}", {
				metadata: { customer, kind: "call", created_at: `${day}T00:00:00.000Z`, preview: "Hi" },
			}),
		),
	);
	const { text } = await call("list_notes", { limit: 2 });
	expect(text).toContain("Showing 2 of 3");
	expect(text.indexOf("newest")).toBeLessThan(text.indexOf("middle"));
	expect(text).not.toContain("old");
});

it("shows only the start of a long note in the list", async () => {
	await save("Karachi Foods", `${"a".repeat(200)}END`);
	const { text } = await call("list_notes", {});
	expect(text).toContain("aaa…");
	expect(text).not.toContain("END");
});

it("lists more notes than KV returns in one page", async () => {
	const metadata = { customer: "Many", kind: "call", created_at: "2026-01-01", preview: "Hi" };
	await Promise.all(
		Array.from({ length: 1001 }, (_, i) => env.NOTES.put(`note:${i}`, "{}", { metadata })),
	);
	expect((await call("list_notes", {})).text).toContain("Showing 10 of 1001");
	// Leave nothing behind: beforeEach clears only one page of keys.
	await Promise.all(Array.from({ length: 1001 }, (_, i) => env.NOTES.delete(`note:${i}`)));
});

it("deletes one note and leaves the others", async () => {
	const gone = await save("Karachi Foods");
	const kept = await save("Karachi Foods");
	expect((await call("delete_note", { id: gone })).failed).toBe(false);
	expect((await call("get_note", { id: gone })).failed).toBe(true);
	expect((await call("get_note", { id: kept })).failed).toBe(false);
});

it.each([
	["create_note", { customer: "Karachi Foods", kind: "call" }, "Say what to remember"],
	["create_note", { customer: "   ", kind: "call", text: "Hi" }, "business name"],
	["create_note", { customer: "Karachi Foods", kind: "fax", text: "Hi" }, '"visit"'],
	["create_note", { customer: "A", kind: "call", text: "a".repeat(1001) }, "Shorten it"],
	["get_note", {}, "Use list_notes"],
	["get_note", { id: "Karachi Foods" }, "Use list_notes"],
	["delete_note", { id: "*" }, "Use list_notes"],
	["list_notes", { limit: 51 }, "from 1 to 50"],
	// A mistyped filter must not quietly list every customer's notes.
	["list_notes", { client: "Karachi Foods" }, '"client"'],
])("refuses a bad call to %s %j and says how to fix it", async (name, args, advice) => {
	const { failed, text } = await call(name, args);
	expect(failed).toBe(true);
	expect(text).toContain(advice);
	expect((await env.NOTES.list()).keys).toHaveLength(0);
});

it.each(["get_note", "delete_note"])("says what to do when %s finds no note", async (name) => {
	const { failed, text } = await call(name, { id: "note_000000000000" });
	expect(failed).toBe(true);
	expect(text).toContain("note_000000000000");
	expect(text).toContain("Use list_notes");
});

it("still lists the good notes when one is damaged", async () => {
	const good = await save("Karachi Foods");
	const damaged = "note_aaaaaaaaaaaa";
	await env.NOTES.put(`note:${damaged}`, '{"broken":true}', { metadata: { broken: true } });

	const listed = await call("list_notes", {});
	expect(listed.failed).toBe(false);
	expect(listed.data).toMatchObject({ total: 1, notes: [{ id: good }] });

	const read = await call("get_note", { id: damaged });
	expect(read.failed).toBe(true);
	expect(read.text).toContain("tell the user");
	// The model gets advice, not our validation details.
	expect(read.text).not.toContain("invalid_type");
});

const fail = () => Promise.reject(new Error("KV PUT failed: 503 secret-detail"));

it("gives advice, not internal details, when storage doesn't answer", async () => {
	// Looks like the real storage, but every method fails.
	const brokenKv = new Proxy(env.NOTES, { get: () => fail });
	const broken = createMcpHandler(() => createServer(brokenKv), { route: "/mcp" });
	const send: Send = (url, init) => broken.fetch(new Request(url, init));

	const id = "note_000000000000";
	const replies = await Promise.all([
		call("list_notes", {}, send),
		call("get_note", { id }, send),
		call("delete_note", { id }, send),
		call("create_note", { customer: "Karachi Foods", kind: "call", text: "Hi" }, send),
	]);
	for (const { failed, text } of replies) {
		expect(failed).toBe(true);
		expect(text).toContain("Your input was fine");
		expect(text).not.toContain("secret-detail");
	}
	// A save may have worked before the error, so the model must check first.
	expect(replies[3]?.text).toContain("Use list_notes to check");
});
