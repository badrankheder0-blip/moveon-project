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

const child = spawn(process.execPath, [nextBin, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production" },
});
child.on("exit", (code, signal) => (signal ? process.kill(process.pid, signal) : process.exit(code ?? 1)));
