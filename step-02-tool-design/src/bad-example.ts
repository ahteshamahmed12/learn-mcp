import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createNote } from "./notes.ts";

// BAD ON PURPOSE. This is create_note with its design taken away, for
// COMPARISON.md and its test. index.ts never imports it, so it isn't deployed.
export function createBadServer(notes: KVNamespace): McpServer {
	const server = new McpServer({ name: "bad-example", version: "1.0.0" });

	server.registerTool(
		// A vague name, and no description: nothing says that it saves a note.
		"process",
		{
			// A loose schema: everything is optional, and unknown fields are dropped.
			inputSchema: z.object({
				data: z.string().optional(),
				type: z.string().optional(),
			}),
		},
		async ({ data = "" }) => {
			// It fills the gaps with guesses instead of asking for what is missing.
			await createNote(notes, { customer: "unknown", kind: "other", text: data });
			// No ID, so the model can't open or delete what it just saved.
			return { content: [{ type: "text", text: "ok" }] };
		},
	);

	return server;
}
