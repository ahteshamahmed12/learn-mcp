import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "learn-mcp-step-02",
		// Node.js compatibility is on by default from 2026-08-04, so no flag is needed.
		compatibilityDate: "2026-12-31",
		entrypoint,
		env: {
			// Shared storage that every copy of the Worker can read.
			NOTES: bindings.kv({ id: "2efbee39b4394e8092dac873519726fd" }),
		},
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
	},
});
