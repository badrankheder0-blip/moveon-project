/**
 * Pages left over from an earlier release.
 *
 * Every release has its own script files. A browser that still holds a page
 * of the previous one asks for scripts that no longer exist: the page stayed
 * blank, or broke at the next click, until someone thought of a hard reload.
 * The cure is always the same — fetch the page again — so it is done for the
 * visitor, at most once in RETRY_MS so a real outage cannot loop.
 */
const KEY = "mon.reloaded";
const RETRY_MS = 20_000;

export const isStaleRelease = (error: unknown) =>
  /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|Importing a module script failed|module factory is not available/i.test(
    error instanceof Error ? `${error.name} ${error.message}` : String(error),
  );

/** Loads the page again; false when that was just tried. */
export function reloadOnce(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < RETRY_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // Without a memory a loop could not be stopped.
    return false;
  }
  window.location.reload();
  return true;
}

/**
 * The same, for a page whose own scripts are the missing ones: inline at
 * the top of <body>, so it runs whatever else fails to load. Plain ES5, no imports.
 */
export const RECOVER_SCRIPT = `(function(){var k=${JSON.stringify(KEY)};function again(){try{var l=Number(sessionStorage.getItem(k)||0);if(Date.now()-l<${RETRY_MS})return;sessionStorage.setItem(k,String(Date.now()))}catch(e){return}location.reload()}addEventListener("error",function(e){var t=e.target;if(!t||t===window)return;var u=t.src||t.href||"";if((t.tagName==="SCRIPT"||t.tagName==="LINK")&&u.indexOf("/_next/static/")>-1)again()},true);addEventListener("unhandledrejection",function(e){var r=e.reason;if(r&&(r.name==="ChunkLoadError"||/Loading (CSS )?chunk/.test(String(r.message||""))))again()})})();`;
