import { BUILD } from "@/lib/build";

/**
 * A photo the site ships, offered in the widths a screen actually needs.
 *
 * The photos under public/images are 1,200–2,900 px wide; a phone showing one
 * at 360 px downloaded all of it (1.7 MB too much on the home page alone).
 * `srcSet` lists the same file through Next's image optimizer at three widths,
 * and `sizes` tells the browser how wide the image is drawn, so it picks the
 * smallest that is sharp enough. Remote images (an S3 upload) and anything
 * that is not a raster photo are left as they are.
 *
 * Spread onto an <img>: `<img {...responsive(src, "(max-width: 768px) 100vw, 50vw")} alt="" />`.
 */
/** Browsers keep these for a month, so a photo replaced under the same name needs a new address: `v`. */
const WIDTHS = [640, 828, 1080, 1920] as const;
const RASTER = /\.(?:jpe?g|png|webp)$/i;

export function responsive(src: string | undefined, sizes: string): { src?: string; srcSet?: string; sizes?: string } {
  if (!src) return {};
  if (!src.startsWith("/images/") || !RASTER.test(src)) return { src };
  const url = encodeURIComponent(src);
  return { src, srcSet: WIDTHS.map((width) => `/_next/image?url=${url}&w=${width}&q=75&v=${BUILD} ${width}w`).join(", "), sizes };
}
