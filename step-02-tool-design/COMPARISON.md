# A bad tool and a good one

`process` in `src/bad-example.ts` and `create_note` in `src/server.ts` do the same job: they save a note about a customer. Only the design is different. The bad one is never deployed.

## What the model sees

The model never sees our code. This is everything it knows about the bad tool:

```json
{
	"name": "process",
	"inputSchema": {
		"type": "object",
		"properties": { "data": { "type": "string" }, "type": { "type": "string" } }
	}
}
```

And this is part of what it knows about the good one:

```json
{
	"name": "create_note",
	"description": "Saves one new note about a customer and returns its ID. Use it when the user wants to write down, log or remember something about a customer...",
	"inputSchema": {
		"type": "object",
		"properties": {
			"customer": { "type": "string", "minLength": 1, "maxLength": 80 },
			"kind": { "type": "string", "enum": ["call", "visit", "email", "other"] },
			"text": { "type": "string", "minLength": 1, "maxLength": 1000 }
		},
		"required": ["customer", "kind", "text"],
		"additionalProperties": false
	}
}
```

## The same mistakes, sent to both

`test/comparison.test.ts` sends each call to both tools.

| The call                                  | `process`                                      | `create_note`                           |
| ----------------------------------------- | ---------------------------------------------- | --------------------------------------- |
| Nothing at all: `{}`                      | Says "ok" and saves an empty note              | Refuses, and says what is missing       |
| Guessed field names: `company` and `note` | Says "ok", but loses the customer and the text | Refuses, and names the right fields     |
| A note with no customer, `type: "fax"`    | Says "ok" and saves it under "unknown"         | Refuses, and asks for the business name |
| A correct call                            | Says "ok", with no ID                          | Returns the new note's ID               |

## Why the good version should be called correctly more often

1. **The model can find it.** A user says "write down" or "note". Those words are in the good tool's name and description, and nowhere in `process`.
2. **The model knows what to send.** Clear field names, required fields and a fixed list of kinds leave little to guess.
3. **A wrong call can be repaired.** The good tool refuses it and says how to fix it. The bad one says "ok", so nobody learns that the note was lost.
4. **The next step works.** With an ID, the model can open or delete the note later.
5. **The app knows how careful to be.** The good tool is labelled as one that only adds. The bad one has no labels, so by the MCP defaults an app should treat it as possibly destructive.

## What this doesn't prove yet

The table shows what each tool does with a call. It doesn't measure how often a model picks the right tool. We check that with real requests in Claude and ChatGPT after the deploy.
