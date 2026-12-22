// Runs `next build` or `next start` as production, whatever NODE_ENV says.
//
// The root .env sets NODE_ENV=development for `pnpm dev`. When that value
// reaches a build (a shell that sourced the file, a host that exports it),
// Next prerenders with development React and fails with "<Html> should not
// be imported outside of pages/_document". A build and a start are only ever
// production, so the choice is not left to the environment.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

// Every build gets its own name, baked into the pages and into /version.json,
// so an open tab can tell that a newer release is live (lib/build.ts). Set
// here because Next reads its config in several processes.
const release = process.argv[2] === "build" ? { NEXT_PUBLIC_BUILD: Date.now().toString(36) } : {};

const child = spawn(process.execPath, [nextBin, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, ...release, NODE_ENV: "production" },
});
child.on("exit", (code, signal) => (signal ? process.kill(process.pid, signal) : process.exit(code ?? 1)));
