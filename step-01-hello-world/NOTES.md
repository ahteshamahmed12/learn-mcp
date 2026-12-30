# Step 01 notes: Hello World: A Minimal Remote MCP Server on Cloudflare

Live server: https://learn-mcp-step-01.ahtesham-mcp.workers.dev/mcp
Route: Semester edition / On my own / FDE Hackathon (keep one)
Hours: in class ___ · at home ___ · total ___

## What I built and how to run it

A remote MCP server on Cloudflare Workers with two read-only tools:

- `greet` takes a required `name` and returns a greeting.
- `get_time` takes an optional IANA `timezone` and returns the current time. Without one, it uses UTC and says so.

`src/index.ts` creates the handler once and serves `/mcp`. `src/server.ts` builds a new `McpServer` for every request. There is no sign-in, storage or secret in this step.

Run these from `step-01-hello-world/`:

| Job                              | Command                                                                                              |
| -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Install                          | `npm install`                                                                                        |
| Run locally                      | `npm run dev -- --port 8788`, then use `http://localhost:8788/mcp`                                   |
| Open the MCP Inspector           | `npx @modelcontextprotocol/inspector@2.21.0 --server-url http://localhost:8788/mcp --transport http` |
| Check types                      | `npm run typecheck`                                                                                  |
| Check formatting, lint and types | `npm run check`                                                                                      |
| Test                             | `npm test -- --run`                                                                                  |
| Sign in to Cloudflare (once)     | `npx cf auth login`                                                                                  |
| Deploy                           | `npm run deploy`                                                                                     |

The tests run in the Workers runtime. They cover both tools, bad inputs, and 20 `greet` calls at once, which shows that no request sees another's data. Opening the server's address without `/mcp` gives "Not Found", as it should.

The first deploy on a new Cloudflare account asks for a `workers.dev` subdomain, so a person has to run it in a terminal. HTTPS on a new subdomain can take a few minutes to start working.

## My decisions

(in my own words: for example, what `get_time` does without a timezone, and why)

## Practice

Practice:

## Reflection

I have learned how a stateless mcp server give each request a fresh server while the handler itself stays at module scope.
The hard part was moving from Wrangler to cf 1.0 config and how to push a code in fork github.
Next i will learn how authentication adds a verified user and company to these tools.
