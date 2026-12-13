/**
 * Sends the photos chosen in the planner to the bookings and requests it
 * just made, where the office and the team see them.
 *
 * Each photo is made smaller first (at most 1600 px, JPEG), so ten phone
 * photos upload in seconds rather than minutes; one the browser cannot
 * decode is sent as it is. A photo that fails is skipped — the booking is
 * already made, and the customer is told how many arrived.
 */
type Poster = (path: string, body: FormData, options: { timeoutMs: number; headers?: Record<string, string> }) => Promise<unknown>;

export interface PhotoTarget {
  /** e.g. "/api/orders/<id>/photos" or "/api/requests/mine/<id>/photos". */
  path: string;
  headers?: Record<string, string>;
}

const MAX_SIDE = 1600;

/** A photo at most 1600 px on its longer side, as JPEG; the original when it cannot be decoded. */
export async function smaller(file: File): Promise<Blob> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 1_500_000 && /jpe?g|png|webp/i.test(file.type)) {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    return blob ?? file;
  } catch {
    return file;
  }
}

/** Uploads every photo to every target; resolves with how many arrived per target. */
export async function uploadPlannerPhotos(post: Poster, files: readonly File[], targets: readonly PhotoTarget[]): Promise<number[]> {
  if (files.length === 0 || targets.length === 0) return targets.map(() => 0);
  const prepared = await Promise.all(files.map(async (file) => ({ blob: await smaller(file), name: file.name.replace(/\.[^.]+$/, "") || "foto" })));
  const counts: number[] = [];
  for (const target of targets) {
    let sent = 0;
    for (const { blob, name } of prepared) {
      const form = new FormData();
      const extension = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
      form.append("file", blob, `${name}.${extension}`);
      try {
        await post(target.path, form, { timeoutMs: 120_000, ...(target.headers ? { headers: target.headers } : {}) });
        sent += 1;
      } catch {
        // Skipped: the booking stands; the count tells the customer.
      }
    }
    counts.push(sent);
  }
  return counts;
}
