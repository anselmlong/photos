/**
 * Shared incremental photo ingestion pipeline for add-photos.mjs and drop-photos.mjs.
 * Mirrors the sharp optimization and media.ts read/write logic from sync-drive-images.mjs
 * so existing entries and hand-edited alt/category/featured fields are never clobbered.
 */
import sharp from "sharp";
import { access, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "../..");
export const MEDIA_TS = path.join(REPO_ROOT, "src/lib/media.ts");
export const OUT_DIR = path.join(REPO_ROOT, "public/gallery");
export const MAX_W = 2560;

export const CATEGORIES = [
  "portraits",
  "weddings",
  "events",
  "sports",
  "landscape",
  "street",
];

export const SUPPORTED_EXTS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".tif",
  ".tiff",
]);

export const RAW_EXTS = new Set([
  ".arw",
  ".cr2",
  ".cr3",
  ".nef",
  ".raf",
  ".dng",
  ".orf",
  ".rw2",
]);

export function expandHome(filePath) {
  if (!filePath) return filePath;
  if (filePath === "~") return os.homedir();
  if (filePath.startsWith("~/")) {
    return path.join(os.homedir(), filePath.slice(2));
  }
  return filePath;
}

export function slugify(name) {
  return name
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function titleize(slug) {
  return slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function inferCategoryFromPath(filePath) {
  const parts = path.dirname(path.resolve(filePath)).split(path.sep);
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const segment = parts[i].toLowerCase();
    if (CATEGORIES.includes(segment)) return segment;
  }
  return null;
}

export async function exists(targetPath) {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Recursively collect supported image files and count camera RAW files from input paths.
 */
export async function collectImageFiles(inputPaths, { recursive = true } = {}) {
  const images = [];
  const rawFiles = [];

  async function walk(targetPath) {
    const resolved = path.resolve(expandHome(targetPath));
    const info = await stat(resolved);

    if (info.isFile()) {
      const filename = path.basename(resolved);
      if (filename.startsWith(".")) return;
      const ext = path.extname(filename).toLowerCase();
      if (SUPPORTED_EXTS.has(ext)) {
        images.push({
          filePath: resolved,
          filename,
          parentDir: path.basename(path.dirname(resolved)),
        });
      } else if (RAW_EXTS.has(ext)) {
        rawFiles.push(resolved);
      }
      return;
    }

    if (info.isDirectory()) {
      const entries = await readdir(resolved, { withFileTypes: true });
      entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      for (const entry of entries) {
        if (entry.name.startsWith(".") || entry.name === "_processed") continue;
        const childPath = path.join(resolved, entry.name);
        if (entry.isDirectory()) {
          if (recursive) await walk(childPath);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (SUPPORTED_EXTS.has(ext)) {
            images.push({
              filePath: childPath,
              filename: entry.name,
              parentDir: path.basename(resolved),
            });
          } else if (RAW_EXTS.has(ext)) {
            rawFiles.push(childPath);
          }
        }
      }
    }
  }

  for (const input of inputPaths) {
    await walk(input);
  }

  return { images, rawFiles };
}

export function warnIfRawFiles(rawFiles) {
  if (!rawFiles || rawFiles.length === 0) return;
  const exts = [...new Set(rawFiles.map((f) => path.extname(f).toLowerCase()))].join(", ");
  console.warn(
    `\nWarning: skipped ${rawFiles.length} camera RAW file${rawFiles.length === 1 ? "" : "s"} (${exts}) — export JPGs from Lightroom first.`
  );
}

function parseExportedJsonArray(text, exportName, nextExportName) {
  const startMarker = `export const ${exportName}`;
  const start = text.indexOf(startMarker);
  if (start === -1) throw new Error(`Could not find ${startMarker} in ${MEDIA_TS}`);

  const equals = text.indexOf("= ", start);
  const endMarker = `;\n\nexport const ${nextExportName}`;
  const end = text.indexOf(endMarker, equals);
  if (equals === -1 || end === -1) {
    throw new Error(`Could not parse ${exportName} from ${MEDIA_TS}`);
  }

  return JSON.parse(text.slice(equals + 2, end));
}

export async function readMedia() {
  const text = await readFile(MEDIA_TS, "utf8");
  return {
    photos: parseExportedJsonArray(text, "photos", "videos"),
    videos: parseExportedJsonArray(text, "videos", "featuredPhotos"),
  };
}

export async function writeMedia({ photos, videos }) {
  const ts = `// AUTO-GENERATED by scripts/generate-media.mjs, scripts/sync-drive-images.mjs, scripts/add-photos.mjs, or scripts/drop-photos.mjs - do not edit by hand.
// Incremental syncs preserve existing category, featured, and alt fields.

export type Category =
  | "portraits"
  | "weddings"
  | "events"
  | "sports"
  | "landscape"
  | "street";

export interface Photo {
  slug: string;
  src: string;
  avif: string;
  webp: string;
  width: number;
  height: number;
  orientation: "landscape" | "portrait";
  blurDataURL: string;
  alt: string;
  category: Category;
  featured: boolean;
  original: string;
}

export interface VideoClip {
  slug: string;
  title: string;
  clip: string;
  poster: string;
  width: number;
  height: number;
  orientation: "landscape" | "portrait";
  original: string;
}

export const categories: { id: Category; label: string }[] = [
  { id: "portraits", label: "Portraits" },
  { id: "weddings", label: "Weddings" },
  { id: "events", label: "Events" },
  { id: "sports", label: "Sports" },
  { id: "landscape", label: "Landscape" },
  { id: "street", label: "Street" },
];

export const photos: Photo[] = ${JSON.stringify(photos, null, 2)};

export const videos: VideoClip[] = ${JSON.stringify(videos, null, 2)};

export const featuredPhotos = photos.filter((p) => p.featured);
`;

  await writeFile(MEDIA_TS, ts);
}

export async function optimizeImage(srcPath, slug) {
  await mkdir(OUT_DIR, { recursive: true });

  const base = sharp(srcPath, { failOn: "none" })
    .rotate()
    .resize({ width: MAX_W, withoutEnlargement: true });

  const [avifInfo, webpInfo, jpgInfo, blurBuf] = await Promise.all([
    base.clone().avif({ quality: 55 }).toFile(path.join(OUT_DIR, `${slug}.avif`)),
    base.clone().webp({ quality: 80 }).toFile(path.join(OUT_DIR, `${slug}.webp`)),
    base
      .clone()
      .jpeg({ quality: 80, mozjpeg: true })
      .toFile(path.join(OUT_DIR, `${slug}.jpg`)),
    sharp(srcPath, { failOn: "none" })
      .rotate()
      .resize({ width: 20 })
      .jpeg({ quality: 40 })
      .toBuffer(),
  ]);

  const width = jpgInfo.width;
  const height = jpgInfo.height;
  const bytesAdded = avifInfo.size + webpInfo.size + jpgInfo.size;

  return {
    entry: {
      src: `/gallery/${slug}.jpg`,
      avif: `/gallery/${slug}.avif`,
      webp: `/gallery/${slug}.webp`,
      width,
      height,
      orientation: width >= height ? "landscape" : "portrait",
      blurDataURL: `data:image/jpeg;base64,${blurBuf.toString("base64")}`,
    },
    bytesAdded,
  };
}

function isDuplicatePhoto(photos, slug, originalFilename) {
  const lowerOrig = originalFilename.toLowerCase();
  return photos.some((p) => {
    if (p.slug === slug) return true;
    const existingOrig = String(p.original || "").toLowerCase();
    if (existingOrig === lowerOrig) return true;
    if (existingOrig.endsWith(`:${lowerOrig}`)) return true;
    return false;
  });
}

async function getGalleryTotalBytes() {
  try {
    const entries = await readdir(OUT_DIR);
    let total = 0;
    for (const name of entries) {
      const info = await stat(path.join(OUT_DIR, name));
      if (info.isFile()) total += info.size;
    }
    return total;
  } catch {
    return 0;
  }
}

/**
 * Ingest a list of photo items incrementally into public/gallery and src/lib/media.ts.
 * @param {Array<{ filePath: string, category: string, featured?: boolean, alt?: string }>} items
 * @param {{ dryRun?: boolean }} options
 */
export async function ingestPhotos(items, { dryRun = false } = {}) {
  const { photos, videos } = await readMedia();
  const nextPhotos = [...photos];

  const added = [];
  const skipped = [];
  const failed = [];
  let totalBytesAdded = 0;

  for (const item of items) {
    const filePath = path.resolve(expandHome(item.filePath));
    const filename = path.basename(filePath);
    const category = item.category;
    const featured = Boolean(item.featured);

    if (!CATEGORIES.includes(category)) {
      failed.push({
        filePath,
        filename,
        reason: `Invalid category "${category}" (expected: ${CATEGORIES.join(", ")})`,
      });
      continue;
    }

    if (!(await exists(filePath))) {
      failed.push({ filePath, filename, reason: "File not found" });
      continue;
    }

    const slug = slugify(filename) || "photo";
    if (isDuplicatePhoto(nextPhotos, slug, filename)) {
      skipped.push({ filePath, filename, slug, reason: "already in media.ts" });
      console.log(`  - skip ${filename} (already exists as "${slug}")`);
      continue;
    }

    if (dryRun) {
      const meta = await sharp(filePath, { failOn: "none" }).rotate().metadata();
      const swapped = meta.orientation && meta.orientation >= 5 && meta.orientation <= 8;
      const srcW = (swapped ? meta.height : meta.width) ?? MAX_W;
      const srcH = (swapped ? meta.width : meta.height) ?? MAX_W;
      const outW = Math.min(srcW, MAX_W);
      const outH = Math.round((srcH * outW) / srcW);

      added.push({ filePath, filename, slug, category, featured, width: outW, height: outH });
      // Track in nextPhotos so duplicate filenames within the same dry-run batch are also caught
      nextPhotos.push({ slug, original: filename });
      console.log(
        `  [dry-run] + ${filename} -> ${slug} (${outW}x${outH}, ${category}${featured ? ", featured" : ""})`
      );
      continue;
    }

    try {
      const { entry, bytesAdded } = await optimizeImage(filePath, slug);
      const photo = {
        slug,
        ...entry,
        alt: item.alt || titleize(slug),
        category,
        featured,
        original: filename,
      };
      nextPhotos.push(photo);
      totalBytesAdded += bytesAdded;
      added.push({
        filePath,
        filename,
        slug,
        category,
        featured,
        width: photo.width,
        height: photo.height,
        bytesAdded,
      });
      console.log(
        `  ✓ ${filename} -> ${slug} (${photo.width}x${photo.height}, ${category}${featured ? ", featured" : ""}, ${formatBytes(bytesAdded)})`
      );
    } catch (err) {
      failed.push({ filePath, filename, reason: err.message || String(err) });
      console.error(`  ✗ ${filename}: ${err.message || err}`);
    }
  }

  if (!dryRun && added.length > 0) {
    await writeMedia({ photos: nextPhotos, videos });
  }

  const galleryTotalBytes = await getGalleryTotalBytes();

  return {
    added,
    skipped,
    failed,
    totalBytesAdded,
    galleryTotalBytes,
  };
}

export function printIngestSummary(result, { dryRun = false } = {}) {
  const prefix = dryRun ? "[dry-run] " : "";
  console.log("");
  console.log(
    `${prefix}Summary: ${result.added.length} added, ${result.skipped.length} skipped${result.failed.length ? `, ${result.failed.length} failed` : ""}`
  );
  if (!dryRun && result.added.length > 0) {
    console.log(
      `Size added: ${formatBytes(result.totalBytesAdded)} (total public/gallery/: ${formatBytes(result.galleryTotalBytes)})`
    );
    console.log(
      `Note: committed derivatives deploy to Vercel — keep total media lean for Vercel free-tier bandwidth/size limits.`
    );
  }
}
