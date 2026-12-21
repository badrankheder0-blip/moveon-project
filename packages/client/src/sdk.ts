import type { DayAvailability, PriceBreakdown, QuoteInput, Role } from "@mon/core";

import { ApiClient, type ApiClientOptions } from "./http.js";

/**
 * The typed SDK.
 *
 * One method per API operation, grouped by domain. The frontend imports this
 * and calls the backend directly — `sdk.orders.list({ status: "confirmed" })`
 * rather than a hand-written `fetch("/api/orders?...")` in a component, and
 * with no Next.js route handler in between.
 *
 * Request and response types come from `@mon/core`, so the same
 * definitions that the pricing engine uses are what the UI compiles against.
 * A change to `QuoteInput` breaks the frontend build instead of failing at
 * runtime in production.
 */

/**
 * Kept as an alias of the shared `Role` rather than a second list. The union
 * spelled out here had drifted — it still named `staff`, a role the database
 * no longer has — and a frontend that branches on a role the server can never
 * return is branching on nothing.
 */
export type UserRole = Role;
export type OrderStatus = "quoted" | "confirmed" | "cancelled" | "completed";
/** As the database has it: an accepted renovation quote becomes a renovation order. */
export type ServiceType = "moving" | "disposal" | "cleaning" | "renovation";
export type CustomerType = "private" | "business";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  locale: string;
  customerType: CustomerType;
  /** Whether the address has been proven (confirm link, login code or reset). */
  emailVerified?: boolean;
}

export interface AuthResult {
  accessToken: string;
  /**
   * Only for clients without a cookie jar (native apps). A browser gets it as
   * an httpOnly cookie instead, and the API leaves it out of the body.
   */
  refreshToken?: string;
  user: AuthUser;
}

export interface QuoteResult {
  id: string;
  breakdown: PriceBreakdown;
  expiresAt: string;
}

export interface OrderSummary {
  id: string;
  reference: string;
  status: OrderStatus;
  serviceType: ServiceType;
  contactName: string;
  contactFirstName?: string | null;
  contactLastName?: string | null;
  contactEmail: string;
  scheduledDate: string | null;
  scheduledSecondDate?: string | null;
  totalGross: string;
  paidAmount: string;
  depositAmount?: string;
  /** Where the job is (or starts): tells two jobs of the same kind apart. */
  originAddress?: string;
  destinationAddress?: string | null;
  cancellationFee: string | null;
  createdAt: string;
}

export interface Paginated<T> {
  items: T[];
  /** Pass back as `cursor` to fetch the next page. Absent on the last page. */
  nextCursor?: string;
}

export interface ListOrdersQuery {
  status?: OrderStatus;
  search?: string;
  limit?: number;
  cursor?: string;
  /** By creation time. The server defaults to newest first. */
  sort?: "newest" | "oldest";
}

export type UserStatus = "active" | "blocked";

/** A user as the administration screens see them. Never includes the hash. */
export interface ManagedUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface ListUsersQuery {
  search?: string;
  role?: UserRole;
  status?: UserStatus;
  limit?: number;
}

export interface CreateUserInput {
  email: string;
  fullName: string;
  role: UserRole;
  phone?: string;
  locale?: string;
  /** Omit to have the server generate one and return it once. */
  password?: string;
}

export interface CreateUserResult {
  user: ManagedUser;
  /**
   * Present only when the server generated it. Shown once and never
   * retrievable again — it is not stored anywhere in plaintext.
   */
  temporaryPassword?: string;
}

export class MonSdk {
  readonly http: ApiClient;

  constructor(options: ApiClientOptions) {
    this.http = new ApiClient(options);
  }

  readonly auth = {
    register: (body: {
      email: string;
      password: string;
      customerType: CustomerType;
      fullName: string;
      firstName?: string;
      lastName?: string;
      companyName?: string;
      phone?: string;
      locale?: string;
      /** Attaches a quote calculated before signup, so nothing is retyped. */
      quoteId?: string;
    }): Promise<AuthResult> => this.http.post("/api/auth/register", body, { anonymous: true }),

    login: (body: { email: string; password: string }): Promise<AuthResult> =>
      this.http.post("/api/auth/login", body, { anonymous: true }),

    /**
     * Ends the session server-side and clears the session cookies.
     *
     * The argument is optional: in the browser the refresh cookie identifies
     * the session and the caller has no token to pass. A client without
     * cookies supplies it explicitly.
     */
    logout: (refreshToken?: string): Promise<void> =>
      this.http.post("/api/auth/logout", refreshToken ? { refreshToken } : {}, {
        anonymous: true,
      }),

    me: (): Promise<{ user: AuthUser }> => this.http.request("/api/auth/me", { method: "GET", sessionOnly: true }),

    sessions: (): Promise<{ sessions: Array<{ id: string; userAgent: string | null; createdAt: string }> }> =>
      this.http.get("/api/auth/sessions"),

    changePassword: (body: { currentPassword: string; newPassword: string }): Promise<void> =>
      this.http.post("/api/auth/change-password", body),

    /**
     * Asks for a reset link.
     *
     * Resolves whether or not the address has an account — the server answers
     * identically on purpose, so that this endpoint cannot be used to find out
     * which addresses are registered. A caller must therefore not tell the user
     * "we sent you an email" as a fact; the honest wording is "if that address
     * has an account, a link is on its way".
     */
    requestPasswordReset: (body: { email: string }): Promise<{ status: string }> =>
      this.http.post("/api/auth/request-password-reset", body, { anonymous: true }),

    confirmPasswordReset: (body: { token: string; newPassword: string }): Promise<void> =>
      this.http.post("/api/auth/confirm-password-reset", body, { anonymous: true }),

    /** Re-sends the address-confirmation link. Requires a session. */
    sendVerification: (): Promise<{ status: string }> =>
      this.http.post("/api/auth/send-verification", {}),

    /**
     * Confirms an address from the emailed link.
     *
     * Anonymous: the link is opened from a mail client, often on a device that
     * has never signed in. The token is the proof.
     */
    verifyEmail: (body: { token: string }): Promise<void> =>
      this.http.post("/api/auth/verify-email", body, { anonymous: true }),

    /** Emails a six-digit login code. Same non-committal answer as the reset. */
    requestOtp: (body: { email: string }): Promise<{
      email: string;
      expiresAt: string;
      /** False when the server recorded the mail instead of sending it. */
      delivered: boolean;
    }> => this.http.post("/api/auth/otp/request", body, { anonymous: true }),

    /** Exchanges a correct code for a full session. */
    verifyOtp: (body: { email: string; code: string }): Promise<AuthResult> =>
      this.http.post("/api/auth/otp/verify", body, { anonymous: true }),
  };

  readonly quotes = {
    /**
     * Prices a job. The client sends the job description and receives a
     * breakdown — it never sends a price and never sees the rate card.
     */
    create: (input: QuoteInput): Promise<QuoteResult> =>
      this.http.post("/api/quotes", { input }),

    get: (id: string): Promise<QuoteResult> => this.http.get(`/api/quotes/${id}`),
  };

  readonly orders = {
    create: (body: {
      quoteId: string;
      contactName: string;
      contactFirstName?: string;
      contactLastName?: string;
      contactEmail: string;
      contactPhone: string;
      scheduledDate: string;
      scheduledTime: string;
      notes?: string;
      locale?: string;
      /** Answers to the office's custom booking questions, `extra.<step>.<id>`. */
      answers?: Record<string, string>;
      /** Booked together with other services: see `bundles.create`. */
      bundleId?: string;
      /** Who the invoice is addressed to: the customer ("self") or another person who pays. */
      billing?: { payer: "self" | "other"; name: string; email?: string; phone?: string; address: string };
    }): Promise<OrderSummary> => this.http.post("/api/orders", body),

    /**
     * Several services booked in one go share one overview email and one
     * deposit: open a bundle first, name it on each order, then send it.
     */
    bundles: {
      create: (): Promise<{ id: string; reference: string }> => this.http.post("/api/orders/bundles", {}),
      send: (id: string): Promise<{ reference: string }> => this.http.post(`/api/orders/bundles/${id}/send`, {}),
    },

    /** Customers receive only their own orders; the server enforces it. */
    list: (query?: ListOrdersQuery): Promise<Paginated<OrderSummary>> =>
      this.http.get("/api/orders", query as Record<string, string | number | undefined>),

    get: (id: string): Promise<OrderSummary> => this.http.get(`/api/orders/${id}`),

    /** Staff only. Rejected by the state machine if the move is not allowed. */
    changeStatus: (id: string, status: OrderStatus, reason?: string): Promise<OrderSummary> =>
      this.http.patch(`/api/orders/${id}/status`, { status, ...(reason ? { reason } : {}) }),

    /** The fee cancelling now would cost, and the terms it follows (Settings). */
    cancellationFee: (id: string): Promise<{ fee: string; freeHours?: number; policyFee?: string }> => this.http.get(`/api/orders/${id}/cancel`),

    cancel: (id: string, reason?: string, acceptedFee?: string): Promise<OrderSummary> =>
      this.http.post(`/api/orders/${id}/cancel`, { ...(reason ? { reason } : {}), ...(acceptedFee !== undefined ? { acceptedFee } : {}) }),
  };

  /**
   * User administration. Every one of these is capability-checked on the
   * server — `users.read` to list, `users.write` to create or edit, and
   * `roles.write` on top of that for anything that changes what someone may
   * do. The screens hide what the viewer cannot use; the API is what refuses.
   */
  readonly users = {
    list: (query?: ListUsersQuery): Promise<{ items: ManagedUser[] }> =>
      this.http.get("/api/users", query as Record<string, string | number | undefined>),

    create: (body: CreateUserInput): Promise<CreateUserResult> =>
      this.http.post("/api/users", body),

    /** Role and status. Rejected if the target is at or above the caller. */
    update: (
      id: string,
      patch: { role?: UserRole; status?: UserStatus },
    ): Promise<ManagedUser> => this.http.patch(`/api/users/${id}`, patch),
  };

  readonly availability = {
    /**
     * Advisory only — the calendar may be stale by the time the customer
     * books. The authoritative check happens inside the booking transaction,
     * which returns SLOT_TAKEN if the day filled up in the meantime.
     */
    month: (year: number, month: number, capacity = 1): Promise<{
      year: number;
      month: number;
      days: DayAvailability[];
    }> => this.http.get("/api/availability", { year, month, capacity }),

    block: (day: string, reason: string): Promise<void> =>
      this.http.post("/api/availability/blocked", { day, reason }),

    unblock: (day: string): Promise<void> =>
      this.http.delete(`/api/availability/blocked/${day}`),
  };

  readonly health = {
    ready: (): Promise<{ status: string; checks: { database: boolean; cache: boolean } }> =>
      this.http.get("/health/ready"),
  };
}

/** Convenience factory. */
export function createSdk(options: ApiClientOptions): MonSdk {
  return new MonSdk(options);
}
