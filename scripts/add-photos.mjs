/**
 * Incrementally optimize and add local photos to public/gallery/ and src/lib/media.ts.
 * Never clobbers existing entries or hand-edited alt/category/featured fields.
 *
 * Usage:
 *   bun run add:photos -- --category=events path/to/photo.jpg path/to/folder
 *   bun run add:photos -- --manifest=~/Downloads/portfolio-selection.json
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  CATEGORIES,
  collectImageFiles,
  expandHome,
  inferCategoryFromPath,
  ingestPhotos,
  printIngestSummary,
  warnIfRawFiles,
} from "./lib/ingest.mjs";

function parseArgs(argv) {
  const args = {
    category: null,
    featured: false,
    dryRun: false,
    manifest: null,
    help: false,
    inputs: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      args.dryRun = true;
    } else if (arg === "--featured") {
      args.featured = true;
    } else if (arg === "--help" || arg === "-h") {
      args.help = true;
    } else if (arg.startsWith("--category=")) {
      args.category = arg.slice("--category=".length).toLowerCase();
    } else if (arg === "--category") {
      args.category = String(argv[++i] || "").toLowerCase();
    } else if (arg.startsWith("--manifest=")) {
      args.manifest = arg.slice("--manifest=".length);
    } else if (arg === "--manifest") {
      args.manifest = String(argv[++i] || "");
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      args.inputs.push(arg);
    }
  }

  if (args.category && !CATEGORIES.includes(args.category)) {
    throw new Error(
      `Invalid category "${args.category}". Expected one of: ${CATEGORIES.join(", ")}`
    );
  }

  return args;
}

function printHelp() {
  console.log(`Usage:
  bun run add:photos -- --category=<category> <file-or-dir> [...]
  bun run add:photos -- --manifest=<path/to/portfolio-selection.json>

Options:
  --category=<cat>   One of: ${CATEGORIES.join(", ")}
                     (Required unless using --manifest or parent folder matches a category)
  --manifest=<path>  JSON selection exported from \`bun run pick\`
  --featured         Mark newly added photos as featured
  --dry-run          Preview what would be optimized & added without writing
  --help, -h         Show this help
`);
}

async function loadManifestItems(manifestPath, fallbackCategory, forceFeatured) {
  const resolved = path.resolve(expandHome(manifestPath));
  const raw = await readFile(resolved, "utf8");
  const parsed = JSON.parse(raw);
  const list = Array.isArray(parsed) ? parsed : parsed.items;

  if (!Array.isArray(list)) {
    throw new Error(`Manifest ${resolved} must be a JSON array or an object with an "items" array.`);
  }

  return list.map((entry, idx) => {
    const filePath = entry.path || entry.filePath;
    if (!filePath) {
      throw new Error(`Manifest item #${idx + 1} is missing a "path" field.`);
    }
    const category = (entry.category || fallbackCategory || inferCategoryFromPath(filePath) || "").toLowerCase();
    if (!CATEGORIES.includes(category)) {
      throw new Error(
        `Manifest item "${filePath}" has invalid or missing category "${category}". Pass --category=<...> or set it in the manifest.`
      );
    }
    return {
      filePath,
      category,
      featured: forceFeatured || Boolean(entry.featured),
      alt: entry.alt,
    };
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    printHelp();
    return;
  }

  let items = [];

  if (args.manifest) {
    items = await loadManifestItems(args.manifest, args.category, args.featured);
  } else {
    if (args.inputs.length === 0) {
      printHelp();
      throw new Error("Provide at least one file/folder path or --manifest=<path>.");
    }

    const { images, rawFiles } = await collectImageFiles(args.inputs, { recursive: true });
    warnIfRawFiles(rawFiles);

    if (images.length === 0) {
      console.log("No supported image files found (.jpg, .jpeg, .png, .webp, .tif, .tiff).");
      return;
    }

    for (const img of images) {
      const category = args.category || inferCategoryFromPath(img.filePath);
      if (!category) {
        throw new Error(
          `Could not infer category for "${img.filePath}". Pass --category=<${CATEGORIES.join("|")}> or place files inside a category folder.`
        );
      }
      items.push({
        filePath: img.filePath,
        category,
        featured: args.featured,
      });
    }
  }

  if (items.length === 0) {
    console.log("Nothing to add.");
    return;
  }

  console.log(
    `${args.dryRun ? "[dry-run] " : ""}Processing ${items.length} photo${items.length === 1 ? "" : "s"}...`
  );
  const result = await ingestPhotos(items, { dryRun: args.dryRun });
  printIngestSummary(result, { dryRun: args.dryRun });

  if (result.failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`Error: ${err.message || err}`);
  process.exit(1);
});
