import { z } from "zod";

// Everything that touches storage is in this file, so the tools never need to
// know how or where the notes are kept.

export const noteKinds = ["call", "visit", "email", "other"] as const;

export const noteSchema = z.object({
	id: z.string(),
	customer: z.string(),
	kind: z.enum(noteKinds),
	text: z.string().describe("The full text of the note."),
	created_at: z.string().describe("When the note was saved, in UTC, as ISO 8601."),
});
export type Note = z.infer<typeof noteSchema>;

// The short form of a note, for lists.
export const noteSummarySchema = noteSchema
	.omit({ text: true })
	.extend({ preview: z.string().describe("The first words of the note.") });
export type NoteSummary = z.infer<typeof noteSummarySchema>;

// KV keeps the summary beside the key. The ID is already in the key.
const metadataSchema = noteSummarySchema.omit({ id: true });

const PREFIX = "note:";
const PREVIEW_LENGTH = 80;

function makePreview(text: string): string {
	const oneLine = text.replaceAll(/\s+/g, " ");
	return oneLine.length > PREVIEW_LENGTH ? `${oneLine.slice(0, PREVIEW_LENGTH)}…` : oneLine;
}

export async function createNote(
	kv: KVNamespace,
	input: Pick<Note, "customer" | "kind" | "text">,
): Promise<Note> {
	const note: Note = {
		id: `note_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`,
		...input,
		created_at: new Date().toISOString(),
	};
	// KV returns metadata together with the key names, so a list can show a
	// summary of each note without reading every note one by one.
	const metadata = {
		customer: note.customer,
		kind: note.kind,
		created_at: note.created_at,
		preview: makePreview(note.text),
	};
	await kv.put(PREFIX + note.id, JSON.stringify(note), { metadata });
	return note;
}

export async function getNote(kv: KVNamespace, id: string): Promise<Note | null> {
	const stored = await kv.get(PREFIX + id, "json");
	return stored === null ? null : noteSchema.parse(stored);
}

export async function deleteNote(kv: KVNamespace, id: string): Promise<Note | null> {
	// KV's delete doesn't say whether the key existed, so look first.
	const note = await getNote(kv, id);
	if (note) {
		await kv.delete(PREFIX + id);
	}
	return note;
}

export async function listNotes(
	kv: KVNamespace,
	{ customer, limit }: { customer?: string | undefined; limit: number },
): Promise<{ notes: Array<NoteSummary>; total: number }> {
	const found: Array<NoteSummary> = [];
	const wanted = customer?.toLowerCase();

	// KV returns at most 1,000 keys at a time, with a cursor for the next ones.
	let cursor: string | null = null;
	do {
		const page: KVNamespaceListResult<unknown> = await kv.list({ prefix: PREFIX, cursor });
		for (const key of page.keys) {
			const { success, data: summary } = metadataSchema.safeParse(key.metadata);
			if (!success) {
				// One damaged note must not hide all the others.
				console.warn(`Skipped a damaged note: ${key.name}`);
				continue;
			}
			if (wanted && !summary.customer.toLowerCase().includes(wanted)) {
				continue;
			}
			found.push({ id: key.name.slice(PREFIX.length), ...summary });
		}
		cursor = page.list_complete ? null : page.cursor;
	} while (cursor);

	// KV sorts by key, and our keys are random, so sort by date here.
	found.sort((a, b) => b.created_at.localeCompare(a.created_at));
	return { notes: found.slice(0, limit), total: found.length };
}
