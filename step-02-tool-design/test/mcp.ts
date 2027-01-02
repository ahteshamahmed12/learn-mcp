import { exports } from "cloudflare:workers";
import { z } from "zod";

// Helpers that send MCP requests the way a client does.

const rpcReply = z.object({
	error: z.object({ message: z.string() }).optional(),
	result: z
		.object({
			tools: z
				.array(
					z.object({
						name: z.string(),
						inputSchema: z.object({ required: z.array(z.string()).optional() }),
						outputSchema: z.object({ type: z.string() }).optional(),
						annotations: z.record(z.string(), z.boolean()).optional(),
					}),
				)
				.optional(),
			isError: z.boolean().optional(),
			content: z.array(z.object({ text: z.string() })).optional(),
			structuredContent: z.record(z.string(), z.unknown()).optional(),
		})
		.optional(),
});

export type Send = (url: string, init: RequestInit) => Promise<Response>;
const sendToWorker: Send = (url, init) => exports.default.fetch(url, init);

export async function rpc(
	method: string,
	params: object,
	send = sendToWorker,
): Promise<z.infer<typeof rpcReply>> {
	const response = await send("http://localhost/mcp", {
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

export async function call(name: string, args: object, send = sendToWorker) {
	const { result, error } = await rpc("tools/call", { name, arguments: args }, send);
	return {
		failed: Boolean(error) || result?.isError === true,
		text: result?.content?.[0]?.text ?? error?.message ?? "",
		data: result?.structuredContent,
	};
}
