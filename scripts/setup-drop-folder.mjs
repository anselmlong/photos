/**
 * One-time setup for the drag-and-drop Portfolio Drop folder (defaults to ~/Desktop/Portfolio Drop).
 *
 * Usage:
 *   bun run setup:drop
 *   bun run setup:drop -- --dir /path/to/custom/drop
 */
import { chmod, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CATEGORIES, REPO_ROOT, expandHome } from "./lib/ingest.mjs";

const DEFAULT_DROP_DIR = path.join(os.homedir(), "Desktop", "Portfolio Drop");

function parseArgs(argv) {
  const args = {
    dir: process.env.PORTFOLIO_DROP_DIR || DEFAULT_DROP_DIR,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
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
  console.log(`Usage: bun run setup:drop -- [--dir <path>]

Creates the Portfolio Drop folder (default: ~/Desktop/Portfolio Drop) with:
  - Category subfolders: ${CATEGORIES.join(", ")}
  - _processed/ archive folder
  - Upload to Portfolio.command (double-clickable macOS uploader)
  - README.txt with quick instructions
`);
}

function buildCommandScript() {
  return `#!/bin/zsh
set -euo pipefail

REPO_DIR="${REPO_ROOT}"
DROP_DIR="$(cd "$(dirname "$0")" && pwd)"

# Finder launches .command scripts with a minimal PATH; add bun & Homebrew
export PATH="$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

echo "=========================================="
echo "  Portfolio Drop -> photos.anselmlong.com"
echo "=========================================="
echo "Drop folder: $DROP_DIR"
echo ""

cd "$REPO_DIR"
bun run drop -- --dir "$DROP_DIR"

echo ""
if git status --porcelain public/gallery src/lib/media.ts | grep -q .; then
  echo "Changes ready to publish:"
  git status --short public/gallery src/lib/media.ts
  echo ""
  read -r "REPLY?Commit and push to deploy live? [y/N] "
  if [[ "$REPLY" =~ ^[Yy]$ ]]; then
    git add public/gallery src/lib/media.ts
    git commit -m "chore(gallery): add photos via portfolio drop"
    git push origin main
    echo ""
    echo "Pushed to origin/main! Vercel will deploy shortly."
  else
    echo "Skipped push. Run 'git status' in $REPO_DIR when ready."
  fi
else
  echo "No new gallery changes to commit."
fi

echo ""
read -r "?Press Enter to close..."
`;
}

function buildReadme() {
  return `PORTFOLIO DROP — photos.anselmlong.com
======================================

How to add photos to your portfolio:

1. Export edited JPGs from Lightroom (RAW files like .ARW/.CR3 are skipped).
2. Drag JPGs into the matching category folder:
     - events/
     - portraits/
     - weddings/
     - sports/
     - landscape/
     - street/
   (Tip: create a "featured/" subfolder inside any category folder—or drop into
    featured/<category>/—to mark photos as featured on the homepage.)
3. Double-click "Upload to Portfolio.command" (or run \`bun run drop\` in Terminal).
4. Ingested photos are automatically moved into _processed/<category>/ so they
   won't be re-imported next time.
`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const dropDir = path.resolve(expandHome(args.dir));

  await mkdir(dropDir, { recursive: true });
  for (const cat of CATEGORIES) {
    await mkdir(path.join(dropDir, cat), { recursive: true });
  }
  await mkdir(path.join(dropDir, "_processed"), { recursive: true });

  const commandPath = path.join(dropDir, "Upload to Portfolio.command");
  await writeFile(commandPath, buildCommandScript(), "utf8");
  await chmod(commandPath, 0o755);

  const readmePath = path.join(dropDir, "README.txt");
  await writeFile(readmePath, buildReadme(), "utf8");

  console.log(`Created Portfolio Drop folder at:\n  ${dropDir}\n`);
  console.log(`Category subfolders: ${CATEGORIES.join(", ")}`);
  console.log(`Double-click helper: ${commandPath}`);
  console.log(`\nDrag exported JPGs into any category folder, then double-click "Upload to Portfolio.command" or run:`);
  console.log(`  bun run drop${dropDir !== DEFAULT_DROP_DIR ? ` -- --dir "${dropDir}"` : ""}`);
}

main().catch((err) => {
  console.error(`Error: ${err.message || err}`);
  process.exit(1);
});
