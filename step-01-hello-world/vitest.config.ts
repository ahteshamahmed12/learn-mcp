import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [cloudflareTest({ config: true })],
	// The first test also loads the whole Worker, which can take several seconds.
	test: { testTimeout: 30_000 },
});
