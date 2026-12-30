import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// The handler calls this factory for every request, so no request can see
// another request's server.
export function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-01",
		version: "1.0.0",
	});

	server.registerTool(
		"greet",
		{
			title: "Greet a person",
			description:
				"Returns a friendly greeting for one person. Use it when the user asks to greet or say hello to someone by name.",
			inputSchema: z.object({
				name: z
					.string()
					.trim()
					.min(1)
					.max(100)
					.describe("The name of the person to greet, for example 'Ayesha'."),
			}),
			outputSchema: z.object({ greeting: z.string() }),
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				openWorldHint: false,
			},
		},
		({ name }) => {
			const greeting = `Hello, ${name}! Nice to meet you.`;
			return {
				content: [{ type: "text", text: greeting }],
				structuredContent: { greeting },
			};
		},
	);

	server.registerTool(
		"get_time",
		{
			title: "Get the current time",
			description:
				"Returns the current date and time in one timezone. The server can't tell where the user is: if you know their location, pass its timezone. Without a timezone, the time is in UTC, so say that it is UTC.",
			inputSchema: z.object({
				timezone: z
					.string()
					.trim()
					.min(1)
					.max(64)
					.optional()
					.describe(
						"IANA timezone name, for example 'Asia/Karachi' or 'Europe/London'. Defaults to 'UTC'.",
					),
			}),
			outputSchema: z.object({
				timezone: z.string().describe("The timezone used for local_time."),
				local_time: z.string().describe("The time in that timezone."),
				utc_time: z.string().describe("The same moment in UTC, as ISO 8601."),
			}),
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				openWorldHint: false,
			},
		},
		({ timezone = "UTC" }) => {
			const now = new Date();

			let localTime: string;
			try {
				localTime = new Intl.DateTimeFormat("en-GB", {
					dateStyle: "full",
					timeStyle: "long",
					timeZone: timezone,
				}).format(now);
			} catch {
				// Intl throws on an unknown timezone. Tell the model how to fix its
				// call, so it can try again without asking the user.
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Unknown timezone '${timezone}'. Use an IANA name such as 'Asia/Karachi', or leave timezone out to get UTC.`,
						},
					],
				};
			}

			return {
				content: [{ type: "text", text: `${localTime} (${timezone})` }],
				structuredContent: {
					timezone,
					local_time: localTime,
					utc_time: now.toISOString(),
				},
			};
		},
	);

	return server;
}
