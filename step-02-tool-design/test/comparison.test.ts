import { env } from "cloudflare:workers";
import { createMcpHandler } from "agents/mcp/server";
import { beforeEach, expect, it } from "vite-plus/test";
import { createBadServer } from "../src/bad-example.ts";
import type { Send } from "./mcp.ts";
import { call } from "./mcp.ts";

// Sends the same mistakes to the bad tool and to create_note, so that
// COMPARISON.md describes what really happens.
const bad = createMcpHandler(() => createBadServer(env.NOTES), { route: "/mcp" });
const sendToBad: Send = (url, init) => bad.fetch(new Request(url, init));

const countNotes = async () => (await env.NOTES.list()).keys.length;

beforeEach(async () => {
	const { keys } = await env.NOTES.list();
	await Promise.all(keys.map((key) => env.NOTES.delete(key.name)));
});

it.each([
	["nothing at all", {}],
	["a good note under field names it guessed", { company: "Karachi Foods", note: "Wants prices." }],
	["a note with no customer", { data: "Wants a price list.", type: "fax" }],
])("given %s, the bad tool says ok and the good one refuses", async (_, args) => {
	const badReply = await call("process", args, sendToBad);
	expect(badReply).toMatchObject({ failed: false, text: "ok" });
	expect(await countNotes()).toBe(1);

	const goodReply = await call("create_note", args);
	expect(goodReply.failed).toBe(true);
	expect(goodReply.text).toContain("business name");
	// Still one: the good tool saved nothing.
	expect(await countNotes()).toBe(1);
});

it("only the good tool returns an ID the model can use next", async () => {
	expect((await call("process", { data: "Hi" }, sendToBad)).text).not.toMatch(/note_/);

	const saved = await call("create_note", { customer: "A", kind: "call", text: "Hi" });
	expect((await call("get_note", { id: saved.data?.id })).failed).toBe(false);
});
