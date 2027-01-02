import type { CallToolResult } from "@modelcontextprotocol/server";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
	createNote,
	deleteNote,
	getNote,
	listNotes,
	noteKinds,
	noteSchema,
	noteSummarySchema,
} from "./notes.ts";

// The messages below are written for the model: each says what to send instead.
const NOTE_ID_HELP =
	"This must be a note ID such as 'note_3f9a1c07be52', not a customer's name. Use list_notes to find it.";

const noteId = z
	.string(NOTE_ID_HELP)
	.regex(/^note_[0-9a-f]{12}$/, NOTE_ID_HELP)
	.describe(
		"The note's ID, for example 'note_3f9a1c07be52'. list_notes and create_note return it.",
	);

const CUSTOMER_HELP = "Give the customer's business name, from 1 to 80 characters.";
const customerName = z.string(CUSTOMER_HELP).trim().min(1, CUSTOMER_HELP).max(80, CUSTOMER_HELP);

const LIMIT_HELP = "Use a whole number from 1 to 50.";
const TEXT_HELP = "Say what to remember about the customer, from 1 to 1,000 characters.";

// Annotations are hints for the app (Claude or ChatGPT), which can use them to
// decide when to ask the user first. They don't block anything by themselves.
// openWorldHint is false everywhere: the tools only reach our own storage.
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };

function toolError(text: string): CallToolResult {
	return { isError: true, content: [{ type: "text", text }] };
}

function noteNotFound(id: string): CallToolResult {
	return toolError(
		`There is no note with the ID '${id}'. It may be deleted already, or it was saved less than a minute ago and can't be read yet. Use list_notes to see the notes and their IDs.`,
	);
}

// Catches what the model can't fix, such as storage that doesn't answer. The
// details go to our log. The model gets only what it can do next.
async function safely(
	tool: string,
	work: () => Promise<CallToolResult>,
	nextStep = "Try the same call once more. If it fails again, tell the user.",
): Promise<CallToolResult> {
	try {
		return await work();
	} catch (error) {
		console.error(`${tool} failed:`, error);
		return toolError(`The notes storage had a problem. Your input was fine. ${nextStep}`);
	}
}

// The handler calls this factory for every request, so no request can see
// another request's server. The notes live in KV, never in this file.
export function createServer(notes: KVNamespace): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-02",
		version: "1.0.0",
	});

	server.registerTool(
		"list_notes",
		{
			title: "List customer notes",
			description:
				"Lists saved notes about customers, newest first. Use it to find the notes about one customer, or to see the latest notes, when you don't have a note's ID. Returns each note's ID, customer, kind, date and first words, not its full text: to read a whole note, use get_note. A note saved or deleted in the last minute may not show correctly yet.",
			inputSchema: z.strictObject({
				customer: customerName
					.optional()
					.describe(
						"All or part of a customer's name, for example 'Karachi Foods'. Capital letters don't matter. Leave it out to list notes about every customer.",
					),
				limit: z
					.number(LIMIT_HELP)
					.int(LIMIT_HELP)
					.min(1, LIMIT_HELP)
					.max(50, LIMIT_HELP)
					.default(10)
					.describe("The most notes to return, from 1 to 50."),
			}),
			outputSchema: z.object({
				notes: z.array(noteSummarySchema),
				total: z.number().int().describe("How many notes match, including any not returned."),
			}),
			annotations: readOnly,
		},
		({ customer, limit }) =>
			safely("list_notes", async () => {
				const { notes: found, total } = await listNotes(notes, { customer, limit });
				const about = customer ? ` about '${customer}'` : "";
				const structuredContent = { notes: found, total };
				if (total === 0) {
					const hint = customer
						? " Try a shorter part of the name, or leave customer out to list every note."
						: "";
					return {
						content: [{ type: "text", text: `No notes found${about}.${hint}` }],
						structuredContent,
					};
				}

				const lines = found.map(
					(n) =>
						`- ${n.id} | ${n.created_at.slice(0, 10)} | ${n.kind} | ${n.customer}: ${n.preview}`,
				);
				const text = [`Showing ${found.length} of ${total} notes${about}:`, ...lines].join("\n");
				return { content: [{ type: "text", text }], structuredContent };
			}),
	);

	server.registerTool(
		"get_note",
		{
			title: "Read one customer note",
			description:
				"Returns the full text of one saved note. Use it when you have the note's ID and need all of its details. If you only know the customer or the topic, use list_notes to find the ID.",
			inputSchema: z.strictObject({ id: noteId }),
			outputSchema: noteSchema,
			annotations: readOnly,
		},
		({ id }) =>
			safely("get_note", async () => {
				const note = await getNote(notes, id);
				if (!note) {
					return noteNotFound(id);
				}

				const text = `${note.id} | ${note.created_at} | ${note.kind} | ${note.customer}\n\n${note.text}`;
				return { content: [{ type: "text", text }], structuredContent: note };
			}),
	);

	server.registerTool(
		"create_note",
		{
			title: "Save a customer note",
			description:
				"Saves one new note about a customer and returns its ID. Use it when the user wants to write down, log or remember something about a customer, such as a call, a visit or a request. Each call adds a new note: it doesn't change an existing one.",
			inputSchema: z.strictObject({
				customer: customerName.describe(
					"The customer's business name, for example 'Karachi Foods'.",
				),
				kind: z
					.enum(noteKinds)
					.describe(
						"How the contact happened: 'call', 'visit' or 'email'. 'other' is for anything else, or when the user didn't say.",
					),
				text: z
					.string(TEXT_HELP)
					.trim()
					.min(1, TEXT_HELP)
					.max(
						1000,
						"The note is too long. Shorten it to 1,000 characters, or save it as two notes.",
					)
					.describe(
						"What to remember, for example 'Called Ali. He wants a price list on Friday.' Up to 1,000 characters.",
					),
			}),
			outputSchema: noteSchema,
			annotations: {
				readOnlyHint: false,
				// It only adds: no existing note is changed or lost.
				destructiveHint: false,
				// The same call twice saves two notes.
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		(input) =>
			safely(
				"create_note",
				async () => {
					const note = await createNote(notes, input);
					const text = `Saved note ${note.id} about ${note.customer}.`;
					return { content: [{ type: "text", text }], structuredContent: note };
				},
				// It may have been saved before the error, so repeating it could save it twice.
				"Use list_notes to check whether the note was saved before you try again.",
			),
	);

	server.registerTool(
		"delete_note",
		{
			title: "Delete a customer note",
			description:
				"Permanently deletes one saved note. It can't be undone. Use it only when the user asks to delete or remove a note. It needs the note's exact ID: use list_notes to find it.",
			inputSchema: z.strictObject({ id: noteId }),
			outputSchema: noteSchema.pick({ id: true, customer: true }),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				// Deleting the same note again changes nothing more.
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		({ id }) =>
			safely("delete_note", async () => {
				const note = await deleteNote(notes, id);
				if (!note) {
					return noteNotFound(id);
				}

				const text = `Deleted note ${note.id} about ${note.customer}.`;
				return {
					content: [{ type: "text", text }],
					structuredContent: { id: note.id, customer: note.customer },
				};
			}),
	);

	return server;
}
