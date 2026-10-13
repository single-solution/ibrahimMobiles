/**
 * E2E infrastructure process — Playwright's first `webServer` entry.
 *
 * Playwright starts `webServer` entries BEFORE `globalSetup`, and the apps
 * need a seeded database at build time (static pages are prerendered from
 * it) and at start, so the database lives here rather than in globalSetup:
 *
 *   1. start a single-node `MongoMemoryReplSet` (replica set → transactions)
 *      on a fixed loopback port,
 *   2. run the deterministic seed (`e2e/seed.ts`),
 *   3. `next build` both apps in parallel (skipped with E2E_DEV=1 / E2E_SKIP_BUILD=1),
 *   4. answer `GET /ready` so Playwright moves on to the app servers.
 *
 * Run through jiti (TypeScript + workspace `.ts` packages):
 *   npx jiti e2e/support/stack.ts
 */

import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

import { MongoMemoryReplSet } from "mongodb-memory-server";

import { appEnv, assertLoopbackMongoUri, IS_DEV_MODE, MONGO_DB_NAME, MONGO_PORT, MONGO_REPLSET, MONGODB_URI, SKIP_BUILD, STACK_PORT, TEST_SECRETS } from "./env";

const REPO_ROOT = path.resolve(__dirname, "..", "..");

function log(message: string): void {
	console.log(`[e2e:stack] ${message}`);
}

function runBuild(app: "web" | "admin"): Promise<void> {
	return new Promise((resolve, reject) => {
		const started = Date.now();
		const child = spawn("npx", ["next", "build"], {
			cwd: path.join(REPO_ROOT, "apps", app),
			env: { ...process.env, ...appEnv(app) },
			stdio: ["ignore", "pipe", "pipe"],
		});
		const prefix = `[build:${app}] `;
		const pipe = (chunk: Buffer, stream: NodeJS.WriteStream) => {
			for (const line of chunk.toString().split("\n")) {
				if (line.trim()) stream.write(`${prefix}${line}\n`);
			}
		};
		child.stdout.on("data", (chunk: Buffer) => pipe(chunk, process.stdout));
		child.stderr.on("data", (chunk: Buffer) => pipe(chunk, process.stderr));
		child.on("error", reject);
		child.on("exit", (code) => {
			if (code === 0) {
				log(`${app} built in ${Math.round((Date.now() - started) / 1000)}s`);
				resolve();
			} else {
				reject(new Error(`next build (${app}) exited with ${code}`));
			}
		});
	});
}

async function main(): Promise<void> {
	assertLoopbackMongoUri(MONGODB_URI);

	const replSet = await MongoMemoryReplSet.create({
		replSet: { name: MONGO_REPLSET, count: 1, storageEngine: "wiredTiger", dbName: MONGO_DB_NAME, ip: "127.0.0.1" },
		instanceOpts: [{ port: MONGO_PORT }],
	});
	log(`MongoDB replica set up on 127.0.0.1:${MONGO_PORT}`);

	let isStopping = false;
	const stop = async (signal: string) => {
		if (isStopping) return;
		isStopping = true;
		log(`${signal} — stopping MongoDB`);
		await replSet.stop({ doCleanup: true, force: true }).catch(() => undefined);
		process.exit(0);
	};
	process.on("SIGINT", () => void stop("SIGINT"));
	process.on("SIGTERM", () => void stop("SIGTERM"));

	// The seed hashes admin passwords with AUTH_SECRET as the pepper — it must
	// match what the apps run with.
	process.env.MONGODB_URI = MONGODB_URI;
	process.env.AUTH_SECRET = TEST_SECRETS.AUTH_SECRET;
	const { seedDatabase } = await import("../seed");
	await seedDatabase();
	const mongoose = (await import("mongoose")).default;
	await mongoose.disconnect();
	log("database seeded");

	// Next's data cache (`unstable_cache` entries) survives between builds and
	// would serve catalog data from a previous run's database — drop it.
	for (const app of ["web", "admin"]) {
		rmSync(path.join(REPO_ROOT, "apps", app, ".next", "cache", "fetch-cache"), { recursive: true, force: true });
	}

	if (!IS_DEV_MODE && !SKIP_BUILD) {
		log("building storefront + admin (production)…");
		await Promise.all([runBuild("web"), runBuild("admin")]);
	}

	createServer((request, response) => {
		response.writeHead(request.url === "/ready" ? 200 : 404, { "content-type": "text/plain" });
		response.end(request.url === "/ready" ? "ready" : "not found");
	}).listen(STACK_PORT, "127.0.0.1", () => log(`ready on :${STACK_PORT}`));
}

main().catch((error: unknown) => {
	console.error("[e2e:stack] failed:", error);
	process.exit(1);
});
