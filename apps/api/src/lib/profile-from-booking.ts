import { db, schema } from "@mon/db";
import { eq } from "drizzle-orm";

import { logger } from "./logger.js";

const { users } = schema;

/** "Hohe Straße 10, 50667 Köln" → its parts; null when the line does not read that way. */
export function parseGermanAddress(line: string | null | undefined): { street: string; houseNumber: string; zip: string; city: string } | null {
  const match = /^\s*(.+?)\s+(\d+\s?[a-zA-Z]?(?:\s?[-/]\s?\d+\s?[a-zA-Z]?)?)\s*,\s*(\d{5})\s+(.+?)\s*$/.exec(line ?? "");
  if (!match) return null;
  return { street: match[1]!, houseNumber: match[2]!.replace(/\s+/g, ""), zip: match[3]!, city: match[4]! };
}

/**
 * A customer who books before filling in their profile leaves it without a
 * phone and company name, and the office then finds an empty customer. What
 * they typed while booking fills those gaps — only the gaps: anything the
 * customer or the office already entered stays as it is.
 *
 * The addresses of a job (where a move starts or ends, where the work is
 * done) are not taken over: they are not the customer's own address. The
 * billing address the customer gave for themselves is, and fills an empty
 * profile address (what later invoices and the account show). Never fails the
 * booking: a profile that could not be filled is logged and left for the office.
 */
export async function fillProfileFromBooking(userId: string | null | undefined, booking: { address?: string | null | undefined; phone?: string | null | undefined; company?: string | null | undefined; billingAddress?: string | null | undefined }): Promise<void> {
  if (!userId) return;
  try {
    const [user] = await db
      .select({ role: users.role, phone: users.phone, customerType: users.customerType, companyName: users.companyName, profileAddress: users.profileAddress })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user || user.role !== "customer") return;

    const patch: Partial<typeof users.$inferInsert> = {};
    const phone = booking.phone?.trim();
    if (!user.phone && phone) patch.phone = phone;
    const company = booking.company?.trim();
    if (user.customerType === "business" && !user.companyName && company) patch.companyName = company;
    const own = parseGermanAddress(booking.billingAddress);
    const hasAddress = Boolean(user.profileAddress && (user.profileAddress.street || user.profileAddress.city));
    if (own && !hasAddress) patch.profileAddress = own;
    if (Object.keys(patch).length === 0) return;

    await db.update(users).set({ ...patch, updatedAt: new Date() }).where(eq(users.id, userId));
  } catch (err) {
    logger.warn({ err, userId }, "Profile could not be filled from the booking");
  }
}
