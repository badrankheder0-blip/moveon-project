"use client";

import {
  can as roleCan,
  isStaffRole,
  ROLE_RANK,
  type Permission,
} from "@mon/core";
import {
  ApiError,
  createBrowserTokenStore,
  createSdk,
  type AuthUser,
  type MonSdk,
} from "@mon/client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { HINT_COOKIE } from "./access/cookies";
import { trackDraftWrite } from "@/lib/admin/pending";
import { clearPlanDraft } from "@/lib/booking/draft";

/**
 * The single point at which this app talks to the backend.
 *
 * There are deliberately no Next.js route handlers here: components use the
 * typed SDK, which calls the Express API directly. Nothing in this app imports
 * a database client, and no page computes a price — both of which the previous
 * version did throughout.
 */

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/**
 * Set while a sign-out has been asked for but not confirmed by the API.
 *
 * Only the API can clear the refresh cookie, so a logout that never arrives
 * leaves a live session that the next page load silently resumes — the user
 * pressed "sign out" and came back signed in. The intent is remembered here
 * and carried out before any session is restored.
 */
const PENDING_SIGN_OUT_KEY = "mon.signout-pending";

function rememberPendingSignOut(pending: boolean): void {
  try {
    if (pending) globalThis.localStorage?.setItem(PENDING_SIGN_OUT_KEY, "1");
    else globalThis.localStorage?.removeItem(PENDING_SIGN_OUT_KEY);
  } catch {
    // Private mode, or a browser blocking site data. The sign-out still
    // happens; only the ability to finish it after a reload is lost.
  }
}

function hasPendingSignOut(): boolean {
  try {
    return globalThis.localStorage?.getItem(PENDING_SIGN_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Ends the session on the server, which is the only place it can be ended.
 *
 * Two attempts, because the failure this exists for is a dropped connection
 * rather than a refusal — the endpoint accepts an unauthenticated call and
 * clears the cookies regardless of what it finds.
 */
async function endServerSession(sdk: MonSdk): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await sdk.auth.logout();
      rememberPendingSignOut(false);
      return true;
    } catch {
      // Retried once, then left to the pending flag above.
    }
  }

  return false;
}

/**
 * Drops the session hint from this browser.
 *
 * The hint is not httpOnly precisely so this is possible. When a sign-out
 * cannot reach the API the refresh cookie survives — nothing here can touch
 * it — but the hint is what the edge middleware routes on, and a browser that
 * keeps being sent into /admin after the user asked to leave is the part they
 * can see. Deleting a cookie means matching the attributes it was set with,
 * and the hint carries a parent domain in production, so each candidate is
 * tried.
 */
function dropSessionHint(): void {
  if (typeof document === "undefined") return;

  const { hostname } = window.location;
  const parent = hostname.split(".").slice(-2).join(".");

  for (const domain of [null, hostname, `.${parent}`]) {
    document.cookie = `${HINT_COOKIE}=; Max-Age=0; path=/${domain ? `; domain=${domain}` : ""}`;
  }
}

/**
 * What the API resolved the signed-in user may do — the role's grants, or a
 * "Selected pages" member's pages — when it said so (`/api/auth/me` and the
 * sign-in responses do). Read off the user rather than added to the SDK's
 * `AuthUser` type, which the API is not the only producer of.
 */
function permissionsOf(user: AuthUser | null): readonly Permission[] | null {
  const list = (user as (AuthUser & { permissions?: unknown }) | null)?.permissions;
  return Array.isArray(list) ? list.filter((item): item is Permission => typeof item === "string") : null;
}

/** The pages a "Selected pages" member may open, or null when the role decides. */
export function pagePermissionsOf(user: AuthUser | null): readonly string[] | null {
  const list = (user as (AuthUser & { pagePermissions?: unknown }) | null)?.pagePermissions;
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : null;
}

interface AuthState {
  user: AuthUser | null;
  /** True until the initial session check has finished. */
  loading: boolean;
  /**
   * The server could not be reached while checking the session (down, a deploy,
   * no network). Still loading: nobody is sent to the sign-in page for it, and
   * the check is retried until it gets an answer.
   */
  unreachable?: boolean;
  isAdmin: boolean;
  isStaff: boolean;
}

const SIGNED_OUT: AuthState = {
  user: null,
  loading: false,
  isAdmin: false,
  isStaff: false,
};

interface ApiContextValue extends AuthState {
  sdk: MonSdk;
  signIn: (email: string, password: string) => Promise<AuthUser>;
  /**
   * Signs in with a one-time code emailed to the address.
   *
   * Separate from `signIn` because the credential is different, but it must
   * store the token pair exactly as `signIn` does — a page that called
   * `sdk.auth.verifyOtp` itself would get a valid session from the API and then
   * fail on the next request, because nothing put the access token where the
   * client reads it.
   */
  signInWithCode: (email: string, code: string) => Promise<AuthUser>;
  signUp: (input: {
    email: string;
    password: string;
    customerType: AuthUser["customerType"];
    fullName: string;
    firstName?: string;
    lastName?: string;
    companyName?: string;
    phone?: string;
    locale?: string;
    quoteId?: string;
  }) => Promise<AuthUser>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
  /**
   * Whether the signed-in user holds a capability, answered from the same
   * table the API enforces against.
   *
   * This is for *rendering*: hide a control nobody can use, rather than show
   * one that returns 403. It decides nothing. Every endpoint behind these
   * screens re-reads the role from the database and checks the capability
   * itself, so a user who forces this to return true gains a button and
   * nothing else.
   */
  can: (permission: Permission) => boolean;
}

const ApiContext = createContext<ApiContextValue | null>(null);

export function ApiProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    loading: true,
    isAdmin: false,
    isStaff: false,
  });

  // The token store and SDK are created once. Recreating them per render would
  // discard the in-memory access token on every state change.
  const tokensRef = useRef(createBrowserTokenStore());

  const sdk = useMemo(() => {
    const created = createSdk({
      baseUrl: API_URL,
      tokens: tokensRef.current,
      onSessionExpired: () => setState(SIGNED_OUT),
      // The page's language (not the browser's): the API answers error messages in it.
      locale: () => (typeof document !== "undefined" && document.documentElement.lang) || "de",
    });
    // Draft writes are tracked so "Save & publish" can wait for the last one
    // (lib/admin/pending.ts).
    const http = created.http as unknown as Record<"post" | "patch" | "delete", (path: string, ...rest: unknown[]) => Promise<unknown>>;
    for (const method of ["post", "patch", "delete"] as const) {
      const original = http[method].bind(created.http);
      http[method] = (path: string, ...rest: unknown[]) => {
        const write = original(path, ...rest);
        return /\/drafts(\/|\?|$)/.test(path) ? trackDraftWrite(write) : write;
      };
    }
    return created;
  }, []);

  const applyUser = useCallback((user: AuthUser | null) => {
    if (!user) {
      setState(SIGNED_OUT);
      return;
    }

    setState({
      user,
      loading: false,
      // Derived from rank, not from a list of role names: a role added above
      // admin (super_admin was exactly that) is included without this line
      // being revisited, which is how the old literal check went stale.
      isAdmin: ROLE_RANK[user.role] >= ROLE_RANK.admin,
      isStaff: isStaffRole(user.role),
    });
  }, []);

  const retry = useRef<{ timer: ReturnType<typeof setTimeout> | null; attempt: number }>({ timer: null, attempt: 0 });
  const refreshUser = useCallback(async (): Promise<void> => {
    if (retry.current.timer) clearTimeout(retry.current.timer);
    retry.current.timer = null;
    try {
      const { user } = await sdk.auth.me();
      retry.current.attempt = 0;
      applyUser(user);
    } catch (error) {
      // No answer from the server (network, 5xx, 429): the session may be fine.
      // Keep whoever is signed in signed in; before the first answer, keep
      // waiting and try again (1, 2, 4, 8 s, then every 15 s).
      if (error instanceof ApiError && error.isRetryable) {
        const attempt = retry.current.attempt++;
        setState((current) => (current.user ? current : { ...current, loading: true, unreachable: attempt >= 1 }));
        retry.current.timer = setTimeout(() => void refreshUser(), [1000, 2000, 4000, 8000][attempt] ?? 15_000);
        return;
      }
      // An expired or absent session is the normal anonymous case, not a bug.
      // The hint cookie may still be valid while the session behind it is not
      // (ended elsewhere, or by a password reset). Left in place, the edge
      // keeps sending the browser from the sign-in page back to the dashboard,
      // which finds no session and sends it to the sign-in page again: a loop
      // with an empty menu. The API has the last word, so the hint goes.
      if (error instanceof ApiError && error.isAuthFailure) {
        dropSessionHint();
        applyUser(null);
        return;
      }

      applyUser(null);
    }
  }, [sdk, applyUser]);

  // Restore the session on mount. The SDK refreshes the access token from the
  // stored refresh token transparently, so a reload keeps the user signed in.
  useEffect(() => {
    void (async () => {
      // Unless a sign-out is still owed. Finishing it here is what stops a
      // failed logout from being undone by a page reload: the refresh cookie
      // outlives the browser's own state, so restoring first would hand back
      // the session the user asked to end.
      if (hasPendingSignOut() && !(await endServerSession(sdk))) {
        applyUser(null);
        return;
      }

      await refreshUser();
    })();
  }, [sdk, refreshUser, applyUser]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const result = await sdk.auth.login({ email, password });

      tokensRef.current.set({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      });
      applyUser(result.user);

      return result.user;
    },
    [sdk, applyUser],
  );

  const signInWithCode = useCallback(
    async (email: string, code: string) => {
      const result = await sdk.auth.verifyOtp({ email, code });

      tokensRef.current.set({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      });
      applyUser(result.user);

      return result.user;
    },
    [sdk, applyUser],
  );

  const signUp = useCallback<ApiContextValue["signUp"]>(
    async (input) => {
      const result = await sdk.auth.register(input);

      tokensRef.current.set({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
      });
      applyUser(result.user);

      return result.user;
    },
    [sdk, applyUser],
  );

  const signOut = useCallback(async () => {
    // Always called, with no token to pass: the refresh token is an httpOnly
    // cookie, so this code can neither read it nor delete it — only the API
    // can. Skipping the call would leave the cookie in place and the next page
    // load would quietly restore the session.
    //
    // The intent is written down before the attempt, so a failure is finished
    // on the next mount rather than forgotten. It used to be swallowed
    // outright: local state was cleared, the user was told they were signed
    // out, and both cookies stayed live for as long as they lasted.
    rememberPendingSignOut(true);

    if (!(await endServerSession(sdk))) {
      // The server session survives and nothing here can end it. What this can
      // do is stop the browser behaving as though it were still signed in.
      dropSessionHint();
    }

    // Cleared either way. The user asked to be out.
    tokensRef.current.clear();
    // A booking begun under this account is theirs, not the next person's.
    clearPlanDraft();
    applyUser(null);
  }, [sdk, applyUser]);

  const role = state.user?.role;
  const permissions = useMemo(() => permissionsOf(state.user), [state.user]);

  // Depends on the role and its grants alone, so a screen that asks about a
  // capability does not re-render every time some other part of the session
  // changes. The API's resolved list wins when it sent one: for a "Selected
  // pages" member it is narrower than the role's, and the role's table would
  // offer controls the server refuses.
  const can = useCallback(
    (permission: Permission) =>
      permissions ? permissions.includes(permission) : role ? roleCan(role, permission) : false,
    [role, permissions],
  );

  const value = useMemo<ApiContextValue>(
    () => ({ ...state, sdk, signIn, signInWithCode, signUp, signOut, refreshUser, can }),
    [state, sdk, signIn, signInWithCode, signUp, signOut, refreshUser, can],
  );

  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>;
}

export function useApi(): ApiContextValue {
  const context = useContext(ApiContext);

  if (!context) {
    throw new Error("useApi must be used inside <ApiProvider>.");
  }

  return context;
}

/**
 * Convenience: one capability, for a screen that only needs to ask about one.
 *
 * `const mayPrice = useCan("pricing.write");`
 */
export function useCan(permission: Permission): boolean {
  return useApi().can(permission);
}

/** Convenience: the SDK on its own, for components that do not need auth state. */
export function useSdk(): MonSdk {
  return useApi().sdk;
}

export { ApiError };

