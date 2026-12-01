/**
 * Scan the Portfolio Drop folder (default: ~/Desktop/Portfolio Drop) across all
 * 6 category subfolders, incrementally optimize & append to src/lib/media.ts,
 * and move ingested files into _processed/<category>/.
 *
 * Usage:
 *   bun run drop
 *   bun run drop -- --dry-run
 *   bun run drop -- --dir /path/to/drop --push
 */
import { execFileSync } from "node:child_process";
import { mkdir, rename } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  CATEGORIES,
  REPO_ROOT,
  collectImageFiles,
  exists,
  expandHome,
  ingestPhotos,
  printIngestSummary,
  warnIfRawFiles,
} from "./lib/ingest.mjs";

const DEFAULT_DROP_DIR = path.join(os.homedir(), "Desktop", "Portfolio Drop");

function parseArgs(argv) {
  const args = {
    dir: process.env.PORTFOLIO_DROP_DIR || DEFAULT_DROP_DIR,
    dryRun: false,
    keep: false,
    push: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      args.dryRun = true;
    } else if (arg === "--keep") {
      args.keep = true;
    } else if (arg === "--push") {
      args.push = true;
    } else if (arg === "--help" || arg === "-h") {
      args.help = true;
    } else if (arg.startsWith("--dir=")) {
      args.dir = arg.slice("--dir=".length);
    } else if (arg === "--dir") {
      args.dir = String(argv[++i] || "");
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      args.dir = arg;
    }
  }

  return args;
}

function printHelp() {
  console.log(`Usage: bun run drop -- [options]

Options:
  --dir=<path>  Drop folder path (default: $PORTFOLIO_DROP_DIR or ~/Desktop/Portfolio Drop)
  --dry-run     Preview what would be added without writing or moving files
  --keep        Leave ingested files in place instead of moving to _processed/<category>/
  --push        Stage public/gallery + src/lib/media.ts, commit, and push to origin main
  --help, -h    Show this help
`);
}

async function moveToProcessed(srcPath, processedCategoryDir) {
  await mkdir(processedCategoryDir, { recursive: true });
  const ext = path.extname(srcPath);
  const base = path.basename(srcPath, ext);
  let dest = path.join(processedCategoryDir, `${base}${ext}`);
  let counter = 2;
  while (await exists(dest)) {
    dest = path.join(processedCategoryDir, `${base}-${counter}${ext}`);
    counter += 1;
  }
  await rename(srcPath, dest);
  return dest;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const dropDir = path.resolve(expandHome(args.dir));
  if (!(await exists(dropDir))) {
    console.error(`Drop folder not found: ${dropDir}`);
    console.error(`Run \`bun run setup:drop\` first to create it.`);
    process.exit(1);
  }

  const items = [];
  const allRawFiles = [];

  for (const category of CATEGORIES) {
    const catDir = path.join(dropDir, category);
    if (await exists(catDir)) {
      const { images, rawFiles } = await collectImageFiles([catDir], { recursive: true });
      allRawFiles.push(...rawFiles);
      for (const img of images) {
        const rel = path.relative(catDir, img.filePath);
        const isFeatured = rel
          .split(path.sep)
          .slice(0, -1)
          .some((seg) => seg.toLowerCase() === "featured");
        items.push({
          filePath: img.filePath,
          category,
          featured: isFeatured,
        });
      }
    }

    // Also support optional featured/<category>/ layout
    const featuredCatDir = path.join(dropDir, "featured", category);
    if (await exists(featuredCatDir)) {
      const { images, rawFiles } = await collectImageFiles([featuredCatDir], { recursive: true });
      allRawFiles.push(...rawFiles);
      for (const img of images) {
        items.push({
          filePath: img.filePath,
          category,
          featured: true,
        });
      }
    }
  }

  warnIfRawFiles(allRawFiles);

  if (items.length === 0) {
    console.log(`No new photos found in ${dropDir}.`);
    console.log(`Drop exported JPGs into: ${CATEGORIES.map((c) => `${c}/`).join(", ")}`);
    return;
  }

  console.log(
    `${args.dryRun ? "[dry-run] " : ""}Found ${items.length} photo${items.length === 1 ? "" : "s"} in ${dropDir}:`
  );
  const result = await ingestPhotos(items, { dryRun: args.dryRun });

  if (!args.dryRun && !args.keep && result.added.length > 0) {
    for (const addedItem of result.added) {
      const targetDir = path.join(dropDir, "_processed", addedItem.category);
      await moveToProcessed(addedItem.filePath, targetDir);
    }
    console.log(
      `\nMoved ${result.added.length} ingested file${result.added.length === 1 ? "" : "s"} to ${path.join(dropDir, "_processed")}/`
    );
  }

  printIngestSummary(result, { dryRun: args.dryRun });

  if (args.push && !args.dryRun && result.added.length > 0) {
    const count = result.added.length;
    const msg = `chore(gallery): add ${count} photo${count === 1 ? "" : "s"} via portfolio drop`;
    console.log(`\nCommitting and pushing to origin/main...`);
    execFileSync("git", ["add", "public/gallery", "src/lib/media.ts"], {
      cwd: REPO_ROOT,
      stdio: "inherit",
    });
    execFileSync("git", ["commit", "-m", msg], {
      cwd: REPO_ROOT,
      stdio: "inherit",
    });
    execFileSync("git", ["push", "origin", "main"], {
      cwd: REPO_ROOT,
      stdio: "inherit",
    });
    console.log(`Pushed to origin/main!`);
  } else if (args.push && args.dryRun) {
    console.log(`\n[dry-run] Would stage public/gallery + src/lib/media.ts, commit, and push to origin/main.`);
  }

  if (result.failed.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`Error: ${err.message || err}`);
  process.exit(1);
});
