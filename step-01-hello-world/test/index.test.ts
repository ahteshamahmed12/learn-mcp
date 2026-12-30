import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

// The 2026-07-28 spec dropped the `initialize` handshake, but some clients still
// send it, so this checks that the server keeps answering them.
it("answers an older client's handshake at /mcp", async () => {
	const response = await exports.default.fetch("http://localhost/mcp", {
		method: "POST",
		headers: {
			// A real client always sends Host. The handler checks it on localhost.
			Host: "localhost",
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "initialize",
			params: {
				protocolVersion: "2025-06-18",
				capabilities: {},
				clientInfo: { name: "test", version: "1.0.0" },
			},
		}),
	});
	expect(response.status).toBe(200);
	expect(await response.text()).toContain("learn-mcp-step-01");
});

it("serves nothing outside /mcp", async () => {
	const response = await exports.default.fetch("http://localhost/");
	expect(response.status).toBe(404);
});
