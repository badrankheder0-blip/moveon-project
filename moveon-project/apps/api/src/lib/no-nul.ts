import type { RequestHandler } from "express";

import { AppError } from "./errors.js";

/**
 * The NUL character (U+0000) cannot be stored in a Postgres text column: a
 * name or a search with one in it would end in a server error. Nobody types
 * it; it only arrives from pasted binary or a probe. In a body it is dropped,
 * in the address (path or query) the request is refused as malformed.
 */
/** Walks the parsed body without recursion (a deeply nested body must not overflow the stack). */
function stripAll(root: object): void {
  const stack: object[] = [root];
  while (stack.length) {
    const node = stack.pop() as Record<string, unknown>;
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (typeof value === "string") {
        if (value.includes("\u0000")) node[key] = value.replaceAll("\u0000", "");
      } else if (value && typeof value === "object") {
        stack.push(value);
      }
    }
  }
}

export const noNul: RequestHandler = (req, _res, next) => {
  if (req.originalUrl.includes("%00") || req.originalUrl.includes("\u0000")) return next(AppError.badRequest("The address contains an invalid character."));
  if (req.body && typeof req.body === "object") stripAll(req.body);
  next();
};
