/** The planner's extras, in the order the step shows them. */
export const EXTRA_IDS = ["insurance", "packing", "parkingZone", "secondVan"] as const;
export type ExtraId = (typeof EXTRA_IDS)[number];

/** The add-ons the office took off the screen (`extras.<id>.shown` = "0"). */
export function hiddenExtras(images: Record<string, string>): ExtraId[] {
  return EXTRA_IDS.filter((id) => images[`extras.${id}.shown`]?.trim() === "0");
}
