import { AppError } from "./errors.js";

type CustomerType = "private" | "business";

export function assertBookingAccountType(accountType: CustomerType, bookingType: CustomerType): void {
  if (accountType !== bookingType) {
    throw AppError.conflict("ACCOUNT_TYPE_MISMATCH", "The booking type must match the customer account.", { accountType, bookingType });
  }
}
