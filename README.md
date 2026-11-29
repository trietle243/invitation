# vatim.ipynb (`vatim.ipynb`)

A JupyterLab-inspired interactive SQL date invitation in Catppuccin Latte, powered by in-browser SQLite WebAssembly (`sql.js`) and CodeMirror 6. Built as a 100% static website for GitHub Pages with no backend, external APIs, or runtime build step.

## Local preview

Serve the repository over HTTP from the project root:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000` in your browser (including a Windows browser when serving from WSL). Serve over HTTP rather than `file://` so ES modules, Web Workers, WebAssembly, and JSON datasets load properly.

## Architecture & dependencies

Runtime browser assets are pre-packaged in `vendor/` so GitHub Pages serves everything statically with zero runtime Node.js or build step:

- **SQL engine (`sql.js` WASM in a Web Worker)**: [js/sql-worker.js](file:///home/trietle/projects/invitation/js/sql-worker.js) loads `vendor/sqljs/sql-wasm-browser-esm.js` + `sql-wasm-browser.wasm`, ingests the JSON datasets via parameterized statements in [js/sql-engine.js](file:///home/trietle/projects/invitation/js/sql-engine.js), and runs every query against an isolated snapshot copy of the canonical database.
- **SQL editor (CodeMirror 6)**: [js/editor.js](file:///home/trietle/projects/invitation/js/editor.js) uses local ESM modules in `vendor/codemirror/` for Catppuccin Latte SQL highlighting, line numbers, active-line gutter, bracket matching, `Shift+Enter` / `Ctrl+Enter` execution, and live schema autocomplete.
- **Development-only vendor sync**: If you update `package.json` dependencies locally (`npm install`), regenerate `vendor/` static assets and `vendor/LICENSES.txt` with:

```sh
npm run build:vendor
```

## Database schema overview

All tables are initialized client-side in an in-memory SQLite database:

- `tb_hcmc_restaurant(id, name, description, district, address, price_note)` — 86 records from `data/restaurants.json`
- `tb_hcmc_cafe(id, name, description, district, address, price_note)` — records from `data/cafes.json`
- `tb_post_activities(id, name, description, district, address, price_note)` — records from `data/activities.json`
- `dim_calendar(date_value, day_name, month_name, is_weekend, label)` — 60 upcoming calendar days generated dynamically from today in `Asia/Ho_Chi_Minh`
- `tb_secret(id, message)` — discoverable read-only Easter egg table (excluded from itinerary confirmation)

## Supported SQL & read-only enforcement

- **Supported**: `SELECT`, `WHERE`, `LIKE`, `DISTINCT`, `ORDER BY`, `LIMIT` / `OFFSET`, `GROUP BY` / `HAVING`, aggregates (`COUNT`, `SUM`, `AVG`, `MIN`, `MAX`), `JOIN`, `WITH` CTEs, subqueries, `EXPLAIN`, and read-only schema inspection (`PRAGMA table_info(...)`, `sqlite_schema`). A leading `%%sql` cell magic line is displayed as a Jupyter convention and stripped prior to SQLite compilation.
- **Read-only isolation**:
  1. Lezer SQLite AST inspection (`analyzeReadOnlySql` in [js/state.js](file:///home/trietle/projects/invitation/js/state.js)) rejects writes, DDL, `ATTACH`/`DETACH`, transaction statements, and mutable/restricted `PRAGMA` commands (such as `PRAGMA query_only = OFF`) while leaving string literals and comments intact.
  2. Each query runs in a Web Worker against a fresh `new SQL.Database(canonicalBytes)` clone with `PRAGMA query_only = ON`, `PRAGMA trusted_schema = OFF`, and `updateHook` mutation detection.
  3. Queries exceeding 2000 ms are terminated (`worker.terminate()`) and the worker respawns cleanly; displayed output rows are capped by the toolbar `Limit` selector (default 50).

## Customize before sharing

`data/restaurants.json` currently contains 86 real restaurants (`restaurants-01`–`restaurants-86`), while `data/cafes.json` and `data/activities.json` still contain **illustrative placeholders**.

- Replace remaining sample records in `data/cafes.json` and `data/activities.json` with real entries (`id` nonempty & unique, `name` nonempty; optional `description`, `image`, `imageAlt`, `district`, `address`, `priceNote`, `url`).
- Keep `timezone` as `Asia/Ho_Chi_Minh` in `data/config.json`. Once all datasets contain real choices, set `sampleData` to `false` to hide the preview badge.
- Restarting the kernel (`↻ Restart`) rebuilds SQLite from canonical data and clears transient outputs while preserving confirmed choices; `Reset` clears the entire date plan and `localStorage` (`vatim_session_v1`).

## GitHub Pages deployment

Commit and push with explicit owner approval, then enable **Settings → Pages → Deploy from a branch** (`main`, `/ (root)`). `.nojekyll` disables Jekyll processing, and all `data/`, `js/`, `css/`, and `vendor/` paths are relative so project Pages subpaths work without a build step.

## Validation

Run the state, readiness, SQLite engine, read-only policy, provenance, and timeout/cancellation tests with Node 22+:

```sh
node tests/state.test.mjs
```

Optional Playwright browser acceptance checks (requires `playwright` / `PLAYWRIGHT_MODULE` and Chromium):

```sh
node tests/browser.mjs
```

## Known limitations

- Python execution in Cell 5 (`our_date`) is illustrative only; final output is rendered directly from confirmed canonical records.
- No server-side RSVP delivery: confirming is local, and the recipient must explicitly copy or share the generated itinerary.
- In restricted environments without Playwright/Chromium, browser-level UI checks in [tests/browser.mjs](file:///home/trietle/projects/invitation/tests/browser.mjs) remain unexecuted.
