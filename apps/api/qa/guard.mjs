// Stops the test scripts before they touch a live system.
//
// Every script here signs up customers, creates staff accounts, books jobs,
// sends quotes, publishes reviews and changes settings. Pointed at the real
// API — including from the production server itself, where localhost:4000 IS
// the real API — they would fill the dashboard with test customers and put
// "QA review …" on the public reviews page. So before the first request the
// script asks the API what it is, and refuses a production one.
//
// A disposable copy that runs as production (a staging server rebuilt from
// scratch) can be allowed explicitly with QA_TARGET_IS_DISPOSABLE=1.

export async function assertDisposable(base) {
  if (process.env.QA_TARGET_IS_DISPOSABLE === "1") return;

  let health;
  try {
    health = await (await fetch(`${base}/health`)).json();
  } catch (error) {
    stop(`cannot reach ${base}/health (${error.message}). Start the API with \`pnpm dev\` first.`);
  }

  if (health?.environment !== "development" && health?.environment !== "test") {
    stop(
      `${base} answers as "${health?.environment ?? "unknown"}". These scripts create test ` +
        "customers, bookings, staff accounts and public reviews, and must only run against " +
        "a development database. If this really is a throw-away copy, set QA_TARGET_IS_DISPOSABLE=1.",
    );
  }
}

function stop(message) {
  console.error(`\n✋ Refusing to run: ${message}\n`);
  process.exit(2);
}
