import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";
import { z } from "zod";

const rpcReply = z.object({
	error: z.object({ message: z.string() }).optional(),
	result: z
		.object({
			tools: z
				.array(
					z.object({
						name: z.string(),
						inputSchema: z.object({ required: z.array(z.string()).optional() }),
					}),
				)
				.optional(),
			isError: z.boolean().optional(),
			content: z.array(z.object({ text: z.string() })).optional(),
			structuredContent: z.record(z.string(), z.string()).optional(),
		})
		.optional(),
});

async function rpc(method: string, params: object): Promise<z.infer<typeof rpcReply>> {
	const response = await exports.default.fetch("http://localhost/mcp", {
		method: "POST",
		headers: {
			Host: "localhost",
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
	});
	// The reply can be plain JSON or a one-message event stream.
	const body = await response.text();
	const data = body.split("\n").find((line) => line.startsWith("data: "));
	return rpcReply.parse(JSON.parse(data ? data.slice(6) : body));
}

const call = (name: string, args: object) => rpc("tools/call", { name, arguments: args });

it("lists both tools, and only greet has a required input", async () => {
	const { result } = await rpc("tools/list", {});
	const required = Object.fromEntries(
		(result?.tools ?? []).map((t) => [t.name, t.inputSchema.required ?? []]),
	);
	expect(required).toEqual({ greet: ["name"], get_time: [] });
});

it("greets by name", async () => {
	const { result } = await call("greet", { name: "Ayesha" });
	expect(result?.structuredContent?.greeting).toContain("Ayesha");
	expect(result?.content?.[0]?.text).toContain("Ayesha");
});

it.each([{}, { name: "   " }])("refuses greet with %j", async (args) => {
	const { result, error } = await call("greet", args);
	expect(Boolean(error) || result?.isError).toBe(true);
	expect(result?.structuredContent).toBeUndefined();
});

it("uses UTC when no timezone is given", async () => {
	const { result } = await call("get_time", {});
	expect(result?.structuredContent?.timezone).toBe("UTC");
	const utc = Date.parse(result?.structuredContent?.utc_time ?? "");
	expect(Math.abs(Date.now() - utc)).toBeLessThan(60_000);
});

it("converts to the timezone it is given", async () => {
	const { result } = await call("get_time", { timezone: "Asia/Karachi" });
	const { local_time = "", utc_time = "" } = result?.structuredContent ?? {};
	// Karachi is UTC+5 all year, so this is worked out without Intl.
	const expected = new Date(Date.parse(utc_time) + 5 * 3_600_000).toISOString().slice(11, 19);
	expect(local_time).toContain(expected);
});

it("explains how to fix an unknown timezone", async () => {
	const { result } = await call("get_time", { timezone: "Karachi" });
	expect(result?.isError).toBe(true);
	expect(result?.content?.[0]?.text).toContain("Asia/Karachi");
});

it("keeps 20 concurrent greet calls apart", async () => {
	const names = Array.from({ length: 20 }, (_, i) => `Person-${i + 1}`);

	// Every call uses the same JSON-RPC id, as separate clients often do, so
	// only a server per request keeps the replies apart.
	const replies = await Promise.all(names.map((name) => call("greet", { name })));

	expect(replies.map((r) => r.result?.structuredContent?.greeting)).toEqual(
		names.map((name) => `Hello, ${name}! Nice to meet you.`),
	);
});
