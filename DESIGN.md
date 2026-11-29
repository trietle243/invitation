# us.ipynb — Design Specification

> An experiment with no control group, just the two of us.

Status: Approved concept / implementation-ready MVP specification  
Audience: Coding agent (Codex) and project owner  
Target: Mobile-first static website hosted on GitHub Pages

## 1. Product intent

Build a personal, playful date invitation for a Data Science student. The experience should feel like opening a lovingly prepared Jupyter Notebook, not completing a survey or working on a school assignment. The recipient constructs a date by selecting a restaurant, cafe, activity, and calendar date. Every selection completes a SQL query and unlocks the next notebook cell. The final output is a simulated Pandas DataFrame containing the itinerary.

**Primary principle:** nerdy in the interaction, gentle and romantic in the presentation.

## 2. Approved decisions and configurable details

| Item | Decision |
|---|---|
| Visual concept | Jupyter Notebook + Catppuccin Latte |
| Layout | Continuous notebook; one scrolling document, progressive cell reveal |
| Project name | `us.ipynb` (working name) |
| Notebook title | `our_date.ipynb` |
| Language | English |
| Technology | Vanilla HTML, CSS, JavaScript; static JSON |
| Hosting | GitHub Pages; no build step, server, database, or API |
| Selection order | Restaurant → Cafe → Activity → Date |
| Final action | Confirm date, then share/copy itinerary |

Actual venue names, images, activities, personal names, availability, and any preferred time are not supplied yet. Keep these editable in data/config files. Use clearly marked sample records for local development; do not invent real bookings or imply venues are verified. The owner must replace sample data before sharing the invitation. No time selection is required for MVP.

## 3. Experience and information architecture

One URL, one HTML document. No separate routes, navigation sidebar, login, dashboard, or multi-page wizard. Earlier cells remain visible and editable after later cells unlock.

```text
Notebook header / kernel status
    ↓
Markdown cell: Introduction + Let's go
    ↓
In [1]: Restaurant SQL → selection → Run cell → Out [1]
    ↓
In [2]: Cafe SQL → selection → Run cell → Out [2]
    ↓
In [3]: Activity SQL → selection → Run cell → Out [3]
    ↓
In [4]: Calendar SQL → date picker → Run cell → Out [4]
    ↓
In [5]: Pandas itinerary → Out [5]
    ↓
Markdown cell: Conclusion + confirmation / share
```

### 3.1 Opening

Show a clean notebook header with a notebook icon, `our_date.ipynb`, a small `Python 3` kernel indicator, and a progress indicator (`0 / 4 cells completed`). The opening Markdown cell should read:

```markdown
# Finding our perfect date ♡

An experiment conducted by two humans.

No training data. No complicated models.
Just four little decisions and a day together.

Ready to find out where this experiment takes us?
```

Primary button: `Let's go →`. On activation, reveal cell 1 and scroll gently to its heading. Do not automatically play sound. Include a quiet secondary option such as `Maybe another day` that displays a friendly message and permits returning to the opening. No evasive buttons or guilt-inducing copy.

### 3.2 Four selection cells

| Cell | Markdown heading | Table | Filter column | Input |
|---|---|---|---|---|
| 1 | Where shall we eat? | `tb_hcmc_restaurant` | `name` | Restaurant cards |
| 2 | A little coffee break? | `tb_hcmc_cafe` | `name` | Cafe cards |
| 3 | What's our next adventure? | `tb_post_activities` | `name` | Activity cards |
| 4 | When are you free? | `dim_calendar` | `date_value` | Calendar date |

Each cell contains, in this order:

1. Short Markdown heading and one friendly sentence.
2. Notebook input gutter (`In [ ]:`) and syntax-highlighted SQL block.
3. Option cards or calendar picker, as the query parameter input.
4. `Run cell` button, disabled until a valid selection exists.
5. Output region, hidden until execution succeeds.

Restaurant example before selection:

```sql
SELECT *
FROM tb_hcmc_restaurant
WHERE name = :selected_restaurant;
```

After selecting an illustrative option:

```sql
SELECT *
FROM tb_hcmc_restaurant
WHERE name = 'Sample restaurant';
```

Use equivalent parameter names for cafe and activity. Calendar example:

```sql
SELECT *
FROM dim_calendar
WHERE date_value = DATE 'YYYY-MM-DD';
```

Before selection use `:selected_date`, not an invalid date literal. When chosen, replace it with a valid ANSI/Oracle-style date literal. Escape apostrophes in displayed SQL strings by doubling them. Render all dynamic values as text, never untrusted HTML. SQL is illustrative only; no query is sent to a database.

Selection cards: optional image, name, short description, optional district/address and price note (only supplied data). Display two columns where space permits and one column on narrow screens. Use single-select radio semantics, a visible selected border/check, and a full-card click target. Include a clear empty-data state rather than a broken screen. Use stable IDs for state, not names.

Calendar: native date input or accessible calendar control; disallow dates earlier than the current local calendar day in `Asia/Ho_Chi_Minh`. Store `YYYY-MM-DD` without UTC conversion. Show a human-readable date in the output. No assumption that the recipient is actually free; this is her proposed date.

### 3.3 Execution lifecycle

| State | Gutter | Behavior |
|---|---|---|
| Locked | None | Cell not displayed until previous cell succeeds |
| Awaiting input | `In [ ]:` | Run disabled |
| Selected | `In [ ]:` | Query updates; run enabled |
| Running | `In [*]:` | Brief simulated execution; prevent double-clicks |
| Executed | `In [n]:` | Reveal `Out [n]:`, selected record, `1 row selected.` |
| Edited | `In [ ]:` | Previous output cleared; rerun required |

On selection, update the SQL immediately (optional short typing effect). On run, simulate a 350–650 ms execution delay, then reveal the output and the next cell. Use actual measured UI elapsed time if showing duration, clearly presented as simulated execution, not database latency. Scroll once after the next cell renders, unless reduced motion is requested. Keep the executed cells visible above. The output should resemble a small result grid or a compact venue card, not a second selection screen.

Execution labels use fixed pedagogical cell numbers 1–5, rather than reproducing Jupyter's global execution counter on reruns. This is an intentional simplification.

### 3.4 Editing and state consistency

- Earlier cells remain editable; never trap the recipient in a choice.
- When a previously executed choice changes, clear that cell's output, invalidate final confirmation, and lock/hide later cells until the changed cell is rerun. Retain later draft selections if still valid; require rerunning those cells to rebuild outputs.
- If a running operation is interrupted by reset or edit, cancel its timer or discard stale completion using a generation token.
- Progress equals the number of consecutively executed selection cells, not the number of selections made.
- Offer `Restart kernel` with confirmation if progress exists. Reset all choices, execution state, final confirmation and any saved local draft.
- Session persistence is optional, off by default. If implemented, version the localStorage key, validate restored IDs and dates, and handle storage failure gracefully.

### 3.5 Results and conclusion

After cell 4 succeeds, reveal a fifth notebook cell with this illustrative Python:

```python
import pandas as pd

our_date = pd.DataFrame([{
    "restaurant": restaurant,
    "cafe": cafe,
    "activity": activity,
    "date": selected_date,
    "with": "You ♡"
}])

display(our_date)
```

Render `Out [5]:` as a one-row, five-column DataFrame with index `0` and a `1 row × 5 columns` footer. On phones, allow horizontal scrolling inside the table only, and optionally provide a compact key/value itinerary underneath for readability. No real Python execution is required. Populate the output strictly from the chosen values.

Conclusion copy:

```markdown
## Conclusion

All four cells executed successfully.

Further research is required, preferably in person. ♡
```

Primary action: `It's a date ♡`. This marks the local itinerary confirmed. Then show `Copy our date plan` and, when supported, `Share our date plan` via the Web Share API. Include a readable text fallback if clipboard/share is unavailable or rejected. Example payload:

```text
It's a date! ♡
Restaurant: ...
Cafe: ...
Activity: ...
Date: ...
```

Do not claim the sender has been notified. GitHub Pages alone cannot automatically deliver RSVP responses; the recipient must explicitly share the copied itinerary. No tracking, external form service, email integration or booking API in MVP.

## 4. Visual design system

### 4.1 Catppuccin Latte tokens

Use CSS custom properties as a single source of truth.

```css
:root {
  color-scheme: light;
  --base: #eff1f5;
  --mantle: #e6e9ef;
  --crust: #dce0e8;
  --text: #4c4f69;
  --subtext: #5c5f77;
  --overlay: #7c7f93;
  --surface0: #ccd0da;
  --surface1: #bcc0cc;
  --lavender: #7287fd;
  --mauve: #8839ef;
  --pink: #ea76cb;
  --green: #40a02b;
  --peach: #fe640b;
  --blue: #1e66f5;
  --red: #d20f39;
  --paper: #ffffff;
  --radius: 10px;
}
```

Base background, white or mantle notebook cells, restrained lavender accent, mauve SQL keywords, blue identifiers, green string values, muted output labels. Use dark text or a darker accessible accent for small text and buttons; do not assume every palette token passes contrast against white. Ensure at least WCAG AA contrast for normal text and focus indicators. Pink is decorative, not a dominant fill. No neon, heavy gradients, glassmorphism, dark theme or excessive hearts.

### 4.2 Typography and layout

- UI/Markdown: Inter, system sans-serif fallback.
- Code/output: JetBrains Mono, system monospace fallback.
- Heading: 28–36 px desktop, 24–30 px mobile; body 15–16 px; code 13–14 px.
- Notebook max width 860 px; centered; mobile padding 16 px, desktop 32 px.
- Spacing scale: 4, 8, 12, 16, 24, 32, 48 px.
- Notebook gutter about 72 px on desktop; move execution label above code on small screens.
- Thin neutral borders, minimal shadows, modest corner radii.
- Compact sticky header is acceptable if it does not cover content or focus targets; use scroll-margin.
- Code blocks and DataFrame may scroll horizontally within their own container; the document must not overflow horizontally.
- Use locally hosted fonts if supplied and licensed, otherwise system fallbacks. No mandatory CDN dependencies.

### 4.3 Visual character and motion

Optional tiny original SVG cat assistant, as a notebook companion. Keep it in the header or output area; change expression after execution and confirmation. Avoid external copyrighted stickers or animation assets. The interface must work without illustrations or images.

Animation: fade + translate 6–10 px for cell reveal (180–250 ms), simple cursor blink only while typing, subtle selection transition. On confirmation, optionally show a small heart animation once. Respect `prefers-reduced-motion` by removing typing, smooth scroll and decorative animation. Do not delay interaction for decorative effects.

### 4.4 Accessibility

Use semantic headings, buttons, fieldsets, legends, native radios, visible focus, and an `aria-live="polite"` status region for execution messages. Keyboard users must be able to complete the full flow. Preserve focus or move it deliberately to the next cell heading after execution; avoid unexpected jumps on option selection. Touch targets at least 44 px where practical. Images require useful alt text or empty alt when decorative. Do not use color alone to communicate selection or execution state.

## 5. Technical architecture

### 5.1 Suggested repository

```text
us.ipynb/
├── index.html
├── DESIGN.md
├── README.md
├── .nojekyll
├── css/
│   └── styles.css
├── js/
│   ├── app.js
│   ├── state.js
│   └── render.js
├── data/
│   ├── restaurants.json
│   ├── cafes.json
│   ├── activities.json
│   └── config.json
└── assets/
    ├── images/
    └── icons/
```

The JS split is a suggestion, not a requirement; keep code simple. Use relative asset and fetch paths (`./data/...`) so GitHub project Pages works under a repository subpath. Prefer ES modules without npm/build tooling. Serve through HTTP locally because fetching JSON from `file://` may fail.

### 5.2 Data contract

All three option datasets are arrays of records with the same minimal structure:

```json
[
  {
    "id": "restaurant-01",
    "name": "Sample restaurant",
    "description": "Illustrative placeholder; replace before sharing.",
    "image": null,
    "imageAlt": "",
    "district": null,
    "address": null,
    "priceNote": null,
    "url": null
  }
]
```

Required: unique nonempty string `id`, nonempty `name`. All other fields optional. Validate dataset shape and duplicate IDs at load. Missing image: use a neutral icon/placeholder. Missing metadata: omit it. Optional URL must be safe HTTP(S); if used in a new tab, include `rel="noopener noreferrer"`. Use owner-provided/licensed images stored locally; no live venue scraping or geolocation.

`config.json` example:

```json
{
  "notebookName": "our_date.ipynb",
  "title": "Finding our perfect date ♡",
  "timezone": "Asia/Ho_Chi_Minh",
  "recipientName": null,
  "senderName": null,
  "sampleData": true
}
```

If `sampleData` is true, show a clear preview label. Document how to replace the records and disable preview mode before publishing. Avoid storing personal names, private addresses or sensitive information in a public repository.

### 5.3 State model

```js
const state = {
  started: false,
  selections: {
    restaurant: null, // stable ID
    cafe: null,
    activity: null,
    date: null       // YYYY-MM-DD
  },
  executed: [false, false, false, false],
  runningCell: null,
  confirmed: false
};
```

Derive unlocked cells, progress, and final output from state. Do not maintain duplicate independent progress flags. Separate data loading, validation, state transitions and rendering. Bind events once or use delegation; do not accumulate duplicate listeners on rerender. Use DOM APIs/textContent for user/data strings; avoid `innerHTML` interpolation of data. No secrets, backend, analytics or third-party tracking.

### 5.4 Loading and errors

Show a calm kernel-initializing state while JSON loads. On network/parse/schema error, show `Could not load the notebook data.` with retry. Never silently fall back to a different real venue. On missing asset, preserve card dimensions and use a placeholder. On invalid selection or date, keep Run disabled and explain what to fix.

## 6. Deployment and local development

In WSL, from the project root:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000` in the Windows browser. No virtual environment or dependency installation needed for the static MVP. For deployment, configure GitHub Pages to publish from the selected branch (normally `main`) and root folder. `.nojekyll` keeps the static files unprocessed. No custom workflow is necessary for branch-based Pages. Verify the actual Pages URL including the repo subpath. Do not commit, push, publish or change repository settings without explicit owner approval.

## 7. Acceptance criteria and validation

| ID | Scenario | Expected behavior |
|---|---|---|
| F01 | Fresh load | Introduction only; progress 0/4; no console error |
| F02 | Let's go | Cell 1 revealed; later cells locked |
| F03 | Select venue | SQL updates with selected name; no execution yet |
| F04 | Run valid cell | Running indicator, one output, next cell unlocks |
| F05 | Run without input / double click | Invalid action prevented; no duplicate output |
| F06 | Complete 4 cells | Accurate result DataFrame with all chosen values |
| F07 | Change earlier choice | Stale output/confirmation invalidated; later cells rerun |
| F08 | Date selection | Past date rejected; today/future accepted; no timezone shift |
| F09 | Confirm | Local confirmation; no false delivery/booking claim |
| F10 | Copy/share | Accurate itinerary; graceful unsupported/rejected API fallback |
| F11 | Restart during execution | No stale timer restores old output |
| F12 | Invalid JSON or missing image | Helpful error/retry or image fallback |
| F13 | Names containing apostrophes/HTML | Correct SQL quoting; literal text; no HTML execution |
| F14 | 320, 375, 390, 768, 1440 px widths | No document horizontal overflow; readable layout |
| F15 | Keyboard/reduced motion | Full flow usable; motion preference respected |
| F16 | GitHub Pages subpath | All assets and datasets load via relative paths |
| F17 | Decline/postpone | Friendly response; no pressure; return possible |

Use browser testing for the complete flow. If Playwright is available, automate the happy path, earlier-cell edit, reset race, invalid date, and mobile overflow checks. Otherwise document manual evidence and any untested scenarios honestly. Do not claim tests passed unless actually run. Avoid installing a large dependency tree solely for the invitation; test tooling may be optional and separate from runtime.

## 8. Implementation sequence for Codex

1. Inspect the current workspace and existing files; preserve unrelated work.
2. Create the static skeleton, theme tokens, and responsive notebook layout.
3. Add config and clearly labeled sample datasets.
4. Implement the progressive selection/execution state machine and date validation.
5. Implement DataFrame output, conclusion, confirmation, copy/share fallback.
6. Add restrained motion, keyboard accessibility and optional SVG companion.
7. Run available tests and inspect desktop/mobile layouts. Fix issues found.
8. Write README covering local preview, dataset customization, public-data warning, and GitHub Pages setup.
9. Report changed files, test evidence, outstanding limitations and owner actions. Leave deployment and git mutations to the owner unless explicitly approved.

## 9. Out of scope

Real SQL engine or Python kernel; ML model; authentication; server-side RSVP; automatic venue booking; live restaurant search; maps; payment; complex routing; custom domain; background music; analytics; framework migration. Any of these may be considered separately only after the core notebook feels right.

## 10. Definition of done

A recipient can open a single URL on a phone, recognize the Jupyter-inspired aesthetic, make four choices in a continuous notebook, execute each simulated cell, review the resulting date, and explicitly share it back. The experience feels personal, lightweight, and complete, even without a single real database connection.

---

`# TODO: make a lovely memory together.`
