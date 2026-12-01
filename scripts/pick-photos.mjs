/**
 * Generate a visual HTML contact-sheet picker for one or more local photo folders
 * (e.g. [work] job folders), with fast 480px WebP thumbnails cached in .cache/picker-thumbs/.
 *
 * Usage:
 *   bun run pick -- ~/Pictures/"[work] Event Name" [folder2 ...]
 *   bun run pick -- --no-open --category=events /path/to/folder
 */
import sharp from "sharp";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  CATEGORIES,
  REPO_ROOT,
  collectImageFiles,
  exists,
  inferCategoryFromPath,
  warnIfRawFiles,
} from "./lib/ingest.mjs";

const CACHE_DIR = path.join(REPO_ROOT, ".cache");
const THUMB_DIR = path.join(CACHE_DIR, "picker-thumbs");
const HTML_OUT = path.join(CACHE_DIR, "picker.html");
const THUMB_W = 480;

function parseArgs(argv) {
  const args = {
    noOpen: false,
    category: "events",
    help: false,
    inputs: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--no-open") {
      args.noOpen = true;
    } else if (arg === "--help" || arg === "-h") {
      args.help = true;
    } else if (arg.startsWith("--category=")) {
      args.category = arg.slice("--category=".length).toLowerCase();
    } else if (arg === "--category") {
      args.category = String(argv[++i] || "").toLowerCase();
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      args.inputs.push(arg);
    }
  }

  if (!CATEGORIES.includes(args.category)) {
    throw new Error(
      `Invalid default category "${args.category}". Expected one of: ${CATEGORIES.join(", ")}`
    );
  }

  return args;
}

function printHelp() {
  console.log(`Usage: bun run pick -- [options] <folder1> [folder2 ...]

Options:
  --category=<cat>  Default category for photos (${CATEGORIES.join(", ")}; default: events)
  --no-open         Generate .cache/picker.html without opening it in the browser
  --help, -h        Show this help
`);
}

function formatAspectRatio(w, h) {
  if (!w || !h) return "—";
  const ratio = w / h;
  const presets = [
    [3 / 2, "3:2"],
    [2 / 3, "2:3"],
    [4 / 3, "4:3"],
    [3 / 4, "3:4"],
    [16 / 9, "16:9"],
    [9 / 16, "9:16"],
    [4 / 5, "4:5"],
    [5 / 4, "5:4"],
    [1, "1:1"],
  ];
  for (const [target, label] of presets) {
    if (Math.abs(ratio - target) < 0.04) return label;
  }
  return `${ratio.toFixed(2)}:1`;
}

async function generateThumb(srcPath) {
  const srcStat = await stat(srcPath);
  const hash = crypto
    .createHash("sha1")
    .update(`${srcPath}:${srcStat.size}:${srcStat.mtimeMs}`)
    .digest("hex")
    .slice(0, 16);
  const thumbFile = `${hash}.webp`;
  const thumbPath = path.join(THUMB_DIR, thumbFile);

  const meta = await sharp(srcPath, { failOn: "none" }).rotate().metadata();
  const swapped = meta.orientation && meta.orientation >= 5 && meta.orientation <= 8;
  const width = (swapped ? meta.height : meta.width) ?? 0;
  const height = (swapped ? meta.width : meta.height) ?? 0;

  if (!(await exists(thumbPath))) {
    await sharp(srcPath, { failOn: "none" })
      .rotate()
      .resize({ width: THUMB_W, withoutEnlargement: true })
      .webp({ quality: 75 })
      .toFile(thumbPath);
  }

  return {
    thumbRel: `picker-thumbs/${thumbFile}`,
    width,
    height,
    aspect: formatAspectRatio(width, height),
  };
}

function safeJsonForScript(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function buildHtml(items, folders, categories) {
  const payload = safeJsonForScript({ items, folders, categories });
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Portfolio Picker — photos.anselmlong.com</title>
  <style>
    :root {
      --bg: #0f1012;
      --panel: #181a1f;
      --card: #1f2229;
      --border: #2c303a;
      --text: #f3f4f6;
      --muted: #9ca3af;
      --accent: #38bdf8;
      --accent-bg: rgba(56, 189, 248, 0.14);
      --star: #fbbf24;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
    }
    header {
      position: sticky;
      top: 0;
      z-index: 20;
      background: rgba(15, 16, 18, 0.92);
      backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--border);
      padding: 12px 20px;
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
    }
    .group {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    h1 {
      font-size: 15px;
      font-weight: 600;
      margin: 0 8px 0 0;
      letter-spacing: -0.01em;
    }
    select, button {
      background: var(--panel);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 7px 11px;
      font-size: 13px;
      cursor: pointer;
    }
    button:hover, select:hover { border-color: #4b5563; }
    button.active {
      border-color: var(--accent);
      background: var(--accent-bg);
      color: #e0f2fe;
    }
    button.primary {
      background: #0284c7;
      border-color: #0369a1;
      color: #fff;
      font-weight: 600;
    }
    button.primary:hover { background: #0369a1; }
    .counter {
      font-size: 13px;
      font-weight: 600;
      padding: 6px 10px;
      border-radius: 7px;
      background: var(--panel);
      border: 1px solid var(--border);
    }
    main {
      padding: 18px 20px 60px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
      gap: 14px;
    }
    .card {
      background: var(--card);
      border: 2px solid var(--border);
      border-radius: 10px;
      overflow: hidden;
      cursor: pointer;
      transition: border-color 0.12s ease, transform 0.12s ease;
      display: flex;
      flex-direction: column;
    }
    .card:hover { border-color: #4b5563; }
    .card.selected {
      border-color: var(--accent);
      box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.25);
    }
    .thumb-wrap {
      position: relative;
      aspect-ratio: 3 / 2;
      background: #0b0c0e;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .thumb-wrap img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .badge {
      position: absolute;
      top: 8px;
      left: 8px;
      width: 24px;
      height: 24px;
      border-radius: 999px;
      border: 2px solid rgba(255,255,255,0.75);
      background: rgba(0,0,0,0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 13px;
      font-weight: 700;
      color: transparent;
    }
    .card.selected .badge {
      background: var(--accent);
      border-color: var(--accent);
      color: #082f49;
    }
    .meta {
      padding: 10px 11px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .filename {
      font-size: 13px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .sub {
      font-size: 11px;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }
    .sub span {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .controls {
      display: flex;
      gap: 6px;
      align-items: center;
      margin-top: 2px;
    }
    .controls select {
      flex: 1;
      padding: 5px 8px;
      font-size: 12px;
    }
    .star-btn {
      padding: 5px 9px;
      font-size: 14px;
      line-height: 1;
      color: var(--muted);
    }
    .star-btn.featured {
      color: var(--star);
      border-color: rgba(251, 191, 36, 0.5);
      background: rgba(251, 191, 36, 0.12);
    }
    .empty {
      text-align: center;
      color: var(--muted);
      padding: 60px 20px;
      font-size: 14px;
    }
    .toast {
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: #111827;
      color: #f9fafb;
      border: 1px solid var(--accent);
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 13px;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.15s ease;
    }
    .toast.show { opacity: 1; }
  </style>
</head>
<body>
  <header>
    <div class="group">
      <h1>Portfolio Picker</h1>
      <select id="folderFilter" aria-label="Filter by folder">
        <option value="__all__">All folders</option>
      </select>
      <button id="selectedOnlyBtn" type="button">Selected only</button>
      <span id="counter" class="counter">Selected: 0 photos</span>
    </div>
    <div class="group">
      <button id="exportBtn" class="primary" type="button">Export Selection JSON</button>
      <button id="copyCmdBtn" type="button">Copy CLI Command</button>
    </div>
  </header>

  <main>
    <div id="grid" class="grid"></div>
    <div id="empty" class="empty" hidden>No photos match the current filter.</div>
  </main>

  <div id="toast" class="toast"></div>

  <script>
    const DATA = ${payload};
    const CLI_COMMAND = "bun run add:photos -- --manifest=~/Downloads/portfolio-selection.json";

    const state = {
      folder: "__all__",
      selectedOnly: false,
      items: DATA.items.map((item) => ({
        ...item,
        selected: false,
        featured: false,
      })),
    };

    const gridEl = document.getElementById("grid");
    const emptyEl = document.getElementById("empty");
    const folderFilterEl = document.getElementById("folderFilter");
    const selectedOnlyBtn = document.getElementById("selectedOnlyBtn");
    const counterEl = document.getElementById("counter");
    const exportBtn = document.getElementById("exportBtn");
    const copyCmdBtn = document.getElementById("copyCmdBtn");
    const toastEl = document.getElementById("toast");

    let toastTimer = null;
    function showToast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.add("show");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2200);
    }

    for (const folder of DATA.folders) {
      const opt = document.createElement("option");
      opt.value = folder;
      opt.textContent = folder;
      folderFilterEl.appendChild(opt);
    }

    function updateCounter() {
      const count = state.items.filter((i) => i.selected).length;
      counterEl.textContent = \`Selected: \${count} photo\${count === 1 ? "" : "s"}\`;
    }

    function render() {
      gridEl.innerHTML = "";
      const visible = state.items.filter((item) => {
        if (state.folder !== "__all__" && item.folder !== state.folder) return false;
        if (state.selectedOnly && !item.selected) return false;
        return true;
      });

      emptyEl.hidden = visible.length > 0;

      for (const item of visible) {
        const card = document.createElement("div");
        card.className = "card" + (item.selected ? " selected" : "");
        card.addEventListener("click", () => {
          item.selected = !item.selected;
          card.classList.toggle("selected", item.selected);
          updateCounter();
          if (state.selectedOnly && !item.selected) render();
        });

        const wrap = document.createElement("div");
        wrap.className = "thumb-wrap";
        const img = document.createElement("img");
        img.src = item.thumbRel;
        img.alt = item.filename;
        img.loading = "lazy";
        const badge = document.createElement("div");
        badge.className = "badge";
        badge.textContent = "✓";
        wrap.appendChild(img);
        wrap.appendChild(badge);

        const meta = document.createElement("div");
        meta.className = "meta";

        const fname = document.createElement("div");
        fname.className = "filename";
        fname.textContent = item.filename;
        fname.title = item.path;

        const sub = document.createElement("div");
        sub.className = "sub";
        const folderSpan = document.createElement("span");
        folderSpan.textContent = item.folder;
        folderSpan.title = item.folder;
        const dimsSpan = document.createElement("span");
        dimsSpan.textContent = \`\${item.width}×\${item.height} (\${item.aspect})\`;
        sub.appendChild(folderSpan);
        sub.appendChild(dimsSpan);

        const controls = document.createElement("div");
        controls.className = "controls";
        controls.addEventListener("click", (e) => e.stopPropagation());

        const catSelect = document.createElement("select");
        catSelect.setAttribute("aria-label", "Category");
        for (const cat of DATA.categories) {
          const opt = document.createElement("option");
          opt.value = cat;
          opt.textContent = cat;
          if (cat === item.category) opt.selected = true;
          catSelect.appendChild(opt);
        }
        catSelect.addEventListener("change", () => {
          item.category = catSelect.value;
          if (!item.selected) {
            item.selected = true;
            card.classList.add("selected");
            updateCounter();
          }
        });

        const starBtn = document.createElement("button");
        starBtn.type = "button";
        starBtn.className = "star-btn" + (item.featured ? " featured" : "");
        starBtn.title = "Toggle featured";
        starBtn.textContent = item.featured ? "★" : "☆";
        starBtn.addEventListener("click", () => {
          item.featured = !item.featured;
          starBtn.classList.toggle("featured", item.featured);
          starBtn.textContent = item.featured ? "★" : "☆";
          if (item.featured && !item.selected) {
            item.selected = true;
            card.classList.add("selected");
            updateCounter();
          }
        });

        controls.appendChild(catSelect);
        controls.appendChild(starBtn);

        meta.appendChild(fname);
        meta.appendChild(sub);
        meta.appendChild(controls);

        card.appendChild(wrap);
        card.appendChild(meta);
        gridEl.appendChild(card);
      }

      updateCounter();
    }

    folderFilterEl.addEventListener("change", () => {
      state.folder = folderFilterEl.value;
      render();
    });

    selectedOnlyBtn.addEventListener("click", () => {
      state.selectedOnly = !state.selectedOnly;
      selectedOnlyBtn.classList.toggle("active", state.selectedOnly);
      render();
    });

    exportBtn.addEventListener("click", () => {
      const selected = state.items
        .filter((i) => i.selected)
        .map((i) => ({
          path: i.path,
          filename: i.filename,
          category: i.category,
          featured: i.featured,
        }));

      if (selected.length === 0) {
        showToast("Select at least one photo first.");
        return;
      }

      const payload = {
        generatedAt: new Date().toISOString(),
        items: selected,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "portfolio-selection.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(\`Exported \${selected.length} photo\${selected.length === 1 ? "" : "s"} to portfolio-selection.json\`);
    });

    copyCmdBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(CLI_COMMAND);
        showToast("Copied CLI command to clipboard!");
      } catch {
        const ta = document.createElement("textarea");
        ta.value = CLI_COMMAND;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        showToast("Copied CLI command to clipboard!");
      }
    });

    render();
  </script>
</body>
</html>
`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  if (args.inputs.length === 0) {
    printHelp();
    throw new Error("Provide at least one folder path to scan.");
  }

  const { images, rawFiles } = await collectImageFiles(args.inputs, { recursive: true });
  warnIfRawFiles(rawFiles);

  if (images.length === 0) {
    if (rawFiles.length > 0) {
      console.log("Only camera RAW files were found — export JPGs from Lightroom first.");
    } else {
      console.log("No supported image files found (.jpg, .jpeg, .png, .webp, .tif, .tiff).");
    }
    return;
  }

  await mkdir(THUMB_DIR, { recursive: true });
  console.log(`Generating thumbnails for ${images.length} image${images.length === 1 ? "" : "s"}...`);

  const pickerItems = [];
  const folderSet = new Set();

  for (const img of images) {
    try {
      const thumb = await generateThumb(img.filePath);
      const inferred = inferCategoryFromPath(img.filePath);
      folderSet.add(img.parentDir);
      pickerItems.push({
        path: img.filePath,
        filename: img.filename,
        folder: img.parentDir,
        category: inferred || args.category,
        ...thumb,
      });
    } catch (err) {
      console.warn(`  ! skipped ${img.filename}: ${err.message || err}`);
    }
  }

  const folders = [...folderSet].sort((a, b) => a.localeCompare(b));
  const html = buildHtml(pickerItems, folders, CATEGORIES);
  await writeFile(HTML_OUT, html, "utf8");

  console.log(`\nContact sheet ready: ${HTML_OUT} (${pickerItems.length} photos)`);
  console.log(
    `After exporting portfolio-selection.json, run:\n  bun run add:photos -- --manifest=~/Downloads/portfolio-selection.json`
  );

  if (!args.noOpen && process.platform === "darwin") {
    execFile("open", [HTML_OUT], (err) => {
      if (err) {
        console.warn(`Could not auto-open browser: ${err.message}`);
      }
    });
  }
}

main().catch((err) => {
  console.error(`Error: ${err.message || err}`);
  process.exit(1);
});
