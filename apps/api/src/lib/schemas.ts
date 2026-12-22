import { isCalendarDate } from "@mon/core";
import { z } from "zod";

/**
 * A calendar day, "YYYY-MM-DD", that exists: "2027-02-31" is refused here with
 * a field error (422) instead of failing later as a server error when the
 * date is converted.
 */
export const calendarDay = z.string().refine(isCalendarDate, "Expected a real date (YYYY-MM-DD).");

export const PLAIN_ADDRESS = "Please enter the address only, without links or markup.";

/** No links or markup pasted along with an address: it is printed on invoices. Same rule as the planner's plainAddress. */
export const isPlainAddress = (text: string) => !/https?:|www\.|[*[\]<>{}|]/i.test(text);
