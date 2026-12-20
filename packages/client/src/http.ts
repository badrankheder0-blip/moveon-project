/**
 * The shared HTTP client.
 *
 * The frontend talks to the Express API **directly** through this client.
 * There are deliberately no Next.js route handlers proxying the backend: a
 * proxy layer would duplicate every endpoint, hide the real status codes, and
 * add a network hop for no benefit.
 *
 * Responsibilities kept here rather than in components:
 *   - attaching the access token,
 *   - refreshing it once, transparently, when it expires,
 *   - turning the API's error envelope into a typed exception,
 *   - timing requests out instead of hanging.
 */

export interface TokenPair {
  accessToken: string;
  /**
   * Absent in the browser.
   *
   * The API returns the refresh token in the body *and* as an httpOnly cookie.
   * A browser store keeps only the access token and lets the cookie travel by
   * itself, so there is nothing to put here. A client with no cookie jar — a
   * native app, a test harness — holds the token and passes it explicitly.
   */
  refreshToken?: string | undefined;
}

/**
 * Where tokens live. The web app supplies an implementation — the access token
 * in memory, the refresh token left to the httpOnly cookie, never
 * `localStorage`, which is readable by any injected script.
 */
export interface TokenStore {
  get(): TokenPair | null;
  set(tokens: TokenPair): void;
  clear(): void;
}

export interface ApiClientOptions {
  baseUrl: string;
  tokens?: TokenStore;
  /** Called when refresh fails and the session is genuinely over. */
  onSessionExpired?: () => void;
  timeoutMs?: number;
  /** Forwarded as Accept-Language so the API can localise messages. */
  locale?: () => string;
}

export type ApiErrorCode =
  | "VALIDATION_FAILED"
  | "INVALID_INPUT"
  | "UNAUTHENTICATED"
  | "TOKEN_EXPIRED"
  | "INVALID_CREDENTIALS"
  | "EMAIL_NOT_VERIFIED"
  | "ACCOUNT_BLOCKED"
  | "FORBIDDEN"
  | "INSUFFICIENT_ROLE"
  | "APPROVAL_REQUIRED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "ACCOUNT_TYPE_MISMATCH"
  | "EMAIL_TAKEN"
  | "SLOT_TAKEN"
  | "INVALID_STATE_TRANSITION"
  | "CANCELLATION_FEE_CHANGED"
  | "COMPLETED_BEFORE_SERVICE_DAY"
  | "CANCELLATION_WINDOW_CLOSED"
  | "QUOTE_EXPIRED"
  | "QUOTE_ALREADY_USED"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "UNPROCESSABLE"
  | "PRICING_FAILED"
  | "OUTSIDE_SERVICE_AREA"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR"
  | "SERVICE_UNAVAILABLE"
  | "NETWORK_ERROR";

/**
 * A failed request, carrying the API's machine-readable code.
 *
 * Callers branch on `code`, never on the message text — the legacy frontend
 * did `message.includes("Invalid login")`, which broke the moment the wording
 * changed and could never be translated.
 */
export class ApiError extends Error {
  constructor(
    public readonly code: ApiErrorCode,
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** True when retrying the same request could plausibly succeed. */
  get isRetryable(): boolean {
    return this.status >= 500 || this.code === "RATE_LIMITED" || this.code === "NETWORK_ERROR";
  }

  /** True when the user must sign in again. */
  get isAuthFailure(): boolean {
    return this.code === "UNAUTHENTICATED" || this.code === "TOKEN_EXPIRED";
  }

  /** Field-level issues from a validation failure, for form rendering. */
  get fieldIssues(): Array<{ path: string; message: string }> {
    const details = this.details as { issues?: Array<{ path: string; message: string }> } | undefined;
    return details?.issues ?? [];
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  /** Skips the Authorization header — used by login and register. */
  anonymous?: boolean;
  signal?: AbortSignal;
  /** Overrides the client's timeout — an upload takes longer than a JSON call. */
  timeoutMs?: number;
  /** Extra request headers, e.g. a one-off key for an upload. */
  headers?: Record<string, string>;
  /**
   * Only meaningful with a session (the caller's own profile). When the
   * page-load restore found none, the request is answered here as
   * "not signed in" instead of going out to collect a 401 — which every
   * visitor's browser console showed as an error.
   */
  sessionOnly?: boolean;
}

const DEFAULT_TIMEOUT_MS = 15_000;

export class ApiClient {
  private refreshInFlight: Promise<string | null | typeof UNREACHABLE> | null = null;
  /** The one refresh after a page load, which every first request waits for. */
  private restoring: Promise<unknown> | null = null;

  constructor(private readonly options: ApiClientOptions) {}

  /**
   * The access token currently in use, or an empty string when signed out.
   *
   * Exposed for transports that cannot go through `request` — the WebSocket
   * handshake in particular, which needs the token at connect time.
   */
  getAccessToken(): string {
    return this.options.tokens?.get()?.accessToken ?? "";
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    // The access token lives in memory, so every page load starts without
    // one: each first request went out bare, came back 401 and was sent again
    // after a refresh — a dozen failed calls per dashboard page. Restoring the
    // session once, before the first such request, sends them signed in.
    if (!options.anonymous && !this.options.tokens?.get()?.accessToken) {
      this.restoring ??= this.refreshAccessToken();
      const restored = await this.restoring;
      if (restored === UNREACHABLE) {
        // The server could not answer: that says nothing about the session.
        // Ask again next time instead of concluding "signed out".
        this.restoring = null;
        throw new ApiError("NETWORK_ERROR", 0, "The server can't be reached right now.");
      }
      if (options.sessionOnly && !this.options.tokens?.get()?.accessToken) {
        throw new ApiError("UNAUTHENTICATED", 401, "Not signed in.");
      }
    }

    const hadToken = Boolean(this.options.tokens?.get()?.accessToken);
    const response = await this.send(path, options);

    // One transparent refresh attempt, then give up. Retrying repeatedly on a
    // dead session would loop forever. Sent without a token, the restore just
    // above already asked and there is no session: no second refresh.
    if (response.status === 401 && !options.anonymous) {
      const refreshed = hadToken ? await this.refreshAccessToken() : null;

      if (refreshed === UNREACHABLE) {
        throw new ApiError("NETWORK_ERROR", 0, "The server can't be reached right now.");
      }
      if (refreshed) {
        return this.parse<T>(await this.send(path, options));
      }

      this.options.tokens?.clear();
      this.options.onSessionExpired?.();
    }

    return this.parse<T>(response);
  }

  get<T>(path: string, query?: RequestOptions["query"]): Promise<T> {
    return this.request<T>(path, { method: "GET", ...(query ? { query } : {}) });
  }

  post<T>(path: string, body?: unknown, options?: Partial<RequestOptions>): Promise<T> {
    return this.request<T>(path, { method: "POST", body, ...options });
  }

  patch<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, { method: "PATCH", body });
  }

  delete<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: "DELETE" });
  }

  // ── internals ─────────────────────────────────────────────────────────

  private async send(path: string, options: RequestOptions): Promise<Response> {
    const url = new URL(path.replace(/^\//, ""), ensureTrailingSlash(this.options.baseUrl));

    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const headers: Record<string, string> = { Accept: "application/json", ...(options.headers ?? {}) };

    // A FormData body is sent as-is: the browser writes the multipart
    // Content-Type itself, boundary included, and a hand-set one lacks it.
    const isForm = typeof FormData !== "undefined" && options.body instanceof FormData;

    if (options.body !== undefined && !isForm) {
      headers["Content-Type"] = "application/json";
    }

    if (this.options.locale) {
      headers["Accept-Language"] = this.options.locale();
    }

    if (!options.anonymous) {
      const token = this.options.tokens?.get()?.accessToken;
      if (token) headers["Authorization"] = `Bearer ${token}`;
    }

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      options.timeoutMs ?? this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    );

    // Honour a caller-supplied signal alongside our own timeout.
    options.signal?.addEventListener("abort", () => controller.abort(), { once: true });

    try {
      return await fetch(url, {
        method: options.method ?? "GET",
        headers,
        ...(options.body !== undefined
          ? { body: isForm ? (options.body as FormData) : JSON.stringify(options.body) }
          : {}),
        signal: controller.signal,
        // Sent on every request, not only on refresh: the API is a different
        // origin, so without this the browser would withhold the session
        // cookies and refresh could never work.
        credentials: "include",
      });
    } catch (error) {
      const aborted = error instanceof Error && error.name === "AbortError";

      throw new ApiError(
        "NETWORK_ERROR",
        0,
        aborted ? "The request timed out." : "Could not reach the server.",
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private async parse<T>(response: Response): Promise<T> {
    if (response.status === 204) {
      return undefined as T;
    }

    const text = await response.text();
    const payload: unknown = text.length > 0 ? safeJsonParse(text) : null;

    if (!response.ok) {
      const envelope = payload as
        | { error?: { code?: string; message?: string; details?: unknown; requestId?: string } }
        | null;

      throw new ApiError(
        (envelope?.error?.code as ApiErrorCode) ?? "INTERNAL_ERROR",
        response.status,
        envelope?.error?.message ?? `Request failed with status ${response.status}.`,
        envelope?.error?.details,
        envelope?.error?.requestId,
      );
    }

    return payload as T;
  }

  /**
   * Refreshes the access token for a transport that cannot retry a 401.
   *
   * `request` recovers from an expired token by itself; a WebSocket handshake
   * cannot — it is refused outright, and reconnecting with the same expired
   * token loops. Sharing the in-flight refresh with `request` matters here:
   * a reconnect racing a REST call must not rotate the refresh token twice,
   * because the server's reuse detection would correctly read that as theft.
   */
  async renewAccessToken(): Promise<string | null> {
    const token = await this.refreshAccessToken();
    // Unreachable: no new token now; the socket tries again on its next reconnect.
    return token === UNREACHABLE ? null : token;
  }

  /**
   * Refreshes the access token.
   *
   * Concurrent 401s share one in-flight refresh. Without this, several
   * simultaneous requests would each rotate the refresh token, and the
   * server's reuse detection would correctly read that as a stolen token and
   * revoke every session.
   */
  private async refreshAccessToken(): Promise<string | null | typeof UNREACHABLE> {
    this.refreshInFlight ??= this.performRefresh().finally(() => {
      this.refreshInFlight = null;
    });

    return this.refreshInFlight;
  }

  /** The new access token; null when there is no session; UNREACHABLE when the server could not say. */
  private async performRefresh(): Promise<string | null | typeof UNREACHABLE> {
    const refreshToken = this.options.tokens?.get()?.refreshToken;

    try {
      /**
       * No token in the store is the normal browser case, not a reason to give
       * up: the refresh token is an httpOnly cookie this code cannot read, and
       * `send` includes credentials on every request, so the browser attaches
       * it. Only a client without cookies puts the token in the body.
       *
       * The cost is one request for a visitor who has no session at all — the
       * server answers 204 (no session) and nothing is restored. That is
       * unavoidable: whether an httpOnly cookie exists is a question only the
       * server can answer.
       */
      const response = await this.send("/api/auth/refresh", {
        method: "POST",
        body: refreshToken ? { refreshToken } : {},
        anonymous: true,
      });

      // Down, overloaded or throttled is not "signed out": the session may be fine.
      if (response.status >= 500 || response.status === 429) return UNREACHABLE;
      if (!response.ok || response.status === 204) return null;

      const tokens = (await response.json()) as TokenPair;
      this.options.tokens?.set(tokens);

      return tokens.accessToken;
    } catch {
      return UNREACHABLE;
    }
  }
}

/** The refresh could not be answered (network down, 5xx, 429): the session's state is unknown. */
const UNREACHABLE = Symbol("unreachable");

function ensureTrailingSlash(url: string): string {
  return url.endsWith("/") ? url : `${url}/`;
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
