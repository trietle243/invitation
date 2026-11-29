# us.ipynb

A gentle, Jupyter-inspired date invitation in Catppuccin Latte. Four simulated SQL cells build a one-row Pandas-style itinerary. Vanilla HTML, CSS, ES modules and static JSON; no build step, runtime dependencies, backend, tracking or external requests.

## Local preview

From this directory, run:

```sh
python3 -m http.server 8000
```

Open http://localhost:8000 in your browser (including a Windows browser when serving from WSL). Stop with Ctrl+C. Serve over HTTP; opening `index.html` directly with `file://` will not reliably load modules and JSON.

## Customize before sharing

The shipped records are **illustrative placeholders**, not verified venues or bookings. Replace `data/restaurants.json`, `data/cafes.json` and `data/activities.json` with owner-supplied choices. Each file is an array:

```json
[
  {
    "id": "restaurant-01",
    "name": "Your supplied venue name",
    "description": "Your supplied description",
    "image": null,
    "imageAlt": "",
    "district": null,
    "address": null,
    "priceNote": null,
    "url": null
  }
]
```

IDs must be nonempty, unique within each dataset and stable when names change. Names are required; other fields are optional strings or null. An empty dataset displays an explanation and prevents continuing. Invalid JSON, duplicate IDs or invalid metadata show the load error with retry. Apostrophes and HTML-like names are rendered literally; SQL apostrophes are doubled.

Optional images must be supplied/licensed local files. Use a project-relative path such as `./assets/images/cafe.jpg` and useful `imageAlt` text. Missing images display a neutral placeholder; external images are intentionally not loaded. Missing image fields produce cards with a small neutral icon. Optional `url` is reserved for future use and is not rendered or followed.

Edit `data/config.json` to change the notebook name/title. Keep `timezone` as `Asia/Ho_Chi_Minh`: proposed dates are validated against that local calendar day, without converting stored dates to UTC. After replacing all sample records, set `sampleData` to `false` to remove the preview banner. Names in config are reserved and unused; no personal details have been invented. Remember that GitHub Pages and its repository may be public: do not add private addresses or sensitive personal information.

## Behavior

Start the notebook, choose one option per cell and run each cell. Execution is simulated for about 450 ms; measured UI time is labeled as simulated. All prior cells stay editable. Editing clears that cell's output and every later execution, hides downstream cells, and invalidates confirmation. Later selections remain as drafts and must be rerun. Progress counts consecutive completed cells.

Restart clears the session; a confirmation appears if cells have executed or are running. Pending executions cannot restore reset results. No browser storage is used: refresh starts over. Dates are proposed availability, not reservations.

Confirming is local to this visit. Copy or explicitly share the itinerary to send it to someone. The site never automatically notifies the sender. Clipboard and Web Share availability depend on browser, permissions and secure context (HTTPS or localhost). If copying/sharing fails, readable selectable itinerary text appears. Web Share is offered only when supported.

## GitHub Pages

With explicit owner approval, commit and push these files to the chosen repository. In repository **Settings → Pages**, choose **Deploy from a branch**, the desired branch (usually `main`), and **/ (root)**. `.nojekyll` bypasses Jekyll; no workflow/build is needed. Open the actual published URL, including `/repository-name/` for project Pages. All site assets and JSON use relative paths. Repeat the browser checklist at that URL. No publishing or repository changes have been performed by this implementation.

## Validation

Run the dependency-free state/data tests with Node 22+:

```sh
node tests/state.test.mjs
```

Eight tests passed in the implementation environment, covering consecutive progress, upstream invalidation, retained drafts, date boundaries, timezone day calculation, schema/duplicate rejection, unusual strings and shipped sample data. JavaScript syntax checks also passed.

An optional Playwright browser acceptance script is provided. If Playwright is already available to Node:

```sh
node tests/browser.mjs
```

Alternatively set `PLAYWRIGHT_MODULE` to an existing absolute `playwright-core/index.mjs` path. The matching Chromium browser must already be installed. The script serves files through request interception at a simulated repository subpath, so no HTTP server is required. It checks progression, final table, edits, retained choices, reset race, invalid dates, copy rejection, retry, literal unsafe strings, image fallback, and document overflow at 320, 375, 390, 768 and 1440 px. Tooling is optional and is not shipped as a runtime dependency.

**Browser results remain unverified:** this restricted execution environment denied both local HTTP socket creation and Chromium startup (`Operation not permitted`). The browser script was syntax-checked but could not execute. No visual, touch, screen-reader or browser acceptance pass is claimed.

Complete this manual checklist in a permitted browser before sharing:

| Design criteria | Check |
| --- | --- |
| F01–F05 | Fresh load shows intro and 0/4; start reveals only cell 1; SQL updates on selection; run is disabled without input; rapid clicks yield one output. |
| F06–F07 | Complete all four; verify each DataFrame value; confirm then edit an earlier cell and verify later outputs/confirmation disappear, drafts remain and require reruns. |
| F08 | Reject yesterday, accept today/future, verify date stays unchanged in SQL, output and copied plan. |
| F09–F10 | Confirm locally; copy and share from a secure context; deny permissions/cancel share and verify selectable fallback. |
| F11 | Start running a cell, restart immediately, accept prompt; no old output returns. Also test editing an earlier cell during another execution. |
| F12–F13 | Break JSON and retry after repair; try empty datasets, duplicate IDs, a missing image and a name containing an apostrophe and HTML. |
| F14 | Check all five specified widths; only code/table containers may scroll horizontally. |
| F15 | Complete with Tab, arrow keys, Space/Enter and native date input; inspect visible focus and announcements; enable reduced motion and verify no reveal/scroll animation. |
| F16 | Test from the actual GitHub Pages repository subpath. |
| F17 | Postpone and return; verify friendly message and return focus. |

## Files

- `index.html`: semantic notebook shell and opening.
- `css/styles.css`: Latte tokens, responsive layout, focus and reduced motion.
- `js/state.js`: state, invalidation, date and dataset validation.
- `js/app.js`: data loading, DOM rendering, execution and sharing.
- `data/*.json`: editable config and sample choices.
- `tests/`: state/data tests and optional browser acceptance checks.
- `DESIGN.md`: primary product and acceptance specification, unchanged.

System fonts are used; no font download is required. The MVP deliberately has no real SQL/Python execution, persistence, booking or automatic RSVP delivery.
