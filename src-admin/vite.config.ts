import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { federation } from "@module-federation/vite";
import { moduleFederationShared } from "@iobroker/gui-components/modulefederation.admin.config";
import commonjs from "vite-plugin-commonjs";
import { defineConfig } from "vite";

// Regel-Editor als Custom Component von JSON-Config (Module Federation).
// `name` muss eindeutig sein und dem ersten Teil von `name` in admin/jsonConfig.json entsprechen.
export default defineConfig({
	plugins: [
		federation({
			manifest: true,
			name: "CalendarRulesComponentsSet",
			filename: "customComponents.js",
			exposes: {
				"./Components": "./src/Components.tsx",
			},
			remotes: {},
			shared: moduleFederationShared(JSON.parse(readFileSync("./package.json").toString())),
		}),
		react(),
		commonjs(),
	],
	base: "./",
	build: {
		target: "chrome89",
		outDir: "build",
	},
	server: {
		port: 3000,
	},
});
