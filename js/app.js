import {
  state,
  keys,
  SKIP_OPTION,
  DEFAULT_DISPLAY_LIMIT,
  STAGE_TABLES,
  STARTER_QUERIES,
  STAGE_HINTS,
  isSkippableCell,
  isSkippedOption,
  invalidate,
  progress,
  today,
  validDate,
  validateRecords,
  assessWorkspaceReadiness,
  extractLocationFilters,
  filterRecords
} from './state.js';
import { SqlKernelClient } from './sql-client.js';
import { createSqlEditor } from './editor.js';

const $ = id => document.getElementById(id);
const STORAGE_KEY = 'vatim_session_v1';

const definitions = [
  ['Restaurant exploration', 'Query tb_hcmc_restaurant and confirm a spot for us to eat.', 'tb_hcmc_restaurant', 'name'],
  ['Cafe exploration', 'Explore tb_hcmc_cafe for a coffee stop — or skip if you prefer.', 'tb_hcmc_cafe', 'name'],
  ['Activity exploration', 'Query tb_post_activities for something fun afterwards — or skip.', 'tb_post_activities', 'name'],
  ['Calendar exploration', 'Query dim_calendar or pick a day from today onwards (Ho Chi Minh City time).', 'dim_calendar', 'date_value']
];

const skipLabels = ['', 'coffee break', 'next adventure'];

const readmeSummary = `# vatim.ipynb

Hi there, this is a project to sew and mend a heart that was .... because of my laugh.
- Kernel: Python 3 (simulated client-side)
- Datasets: data/restaurants.json, data/cafes.json, data/activities.json
- Config: data/config.json (timezone: Asia/Ho_Chi_Minh)
- Hope: A lot.`;

let data = {};
let rawFiles = {};
let config = {};
let readinessReport = null;
let envSetupLog = [];
let executionCounter = 0;
let activeCellKey = 'opening';
let activeDocTab = 'notebook';
let activeSidebarTab = 'files';
let sidebarCollapsedDesktop = false;
let sidebarOpenMobile = false;
let displayLimit = DEFAULT_DISPLAY_LIMIT;

const queries = [...STARTER_QUERIES];
const cellExecCount = [null, null, null, null];
const lastResults = [null, null, null, null];
const lastErrors = [null, null, null, null];
const selectedCandidates = [null, null, null, null];
const explorerFilters = [
  { query: '', location: '' },
  { query: '', location: '' },
  { query: '', location: '' }
];
const editors = [null, null, null, null];

const sqlClient = new SqlKernelClient({ timeoutMs: 2000 });

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function announce(message) {
  $('status').textContent = message;
}

function isMobileViewport() {
  return window.matchMedia('(max-width: 840px)').matches;
}

function recordById(i, id) {
  return data[keys[i]]?.find(item => item.id === id) || null;
}

function confirmedRecord(i) {
  return recordById(i, state.selections[keys[i]]);
}

function isCellSkipped(i) {
  return isSkippableCell(i) && isSkippedOption(state.selections[keys[i]]);
}

function selectionLabel(i) {
  if (i === 3) return state.selections.date;
  return isCellSkipped(i) ? 'Maybe another day' : confirmedRecord(i)?.name || '';
}

function validCandidate(i, value) {
  if (i === 3) return validDate(value, config.timezone);
  if (isSkippableCell(i) && isSkippedOption(value)) return true;
  return Boolean(recordById(i, value));
}

function dateLabel(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d))
  );
}

function goTo(node) {
  if (!node) return;
  node.focus({ preventScroll: true });
  node.scrollIntoView({
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    block: 'start'
  });
}

function saveSession() {
  try {
    const payload = {
      version: 1,
      started: state.started,
      queries,
      selections: state.selections,
      confirmed: state.confirmed,
      displayLimit
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Graceful no-op when storage is unavailable or restricted.
  }
}

function clearSavedSession() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch { }
}

function restoreSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || saved.version !== 1) return;

    if (typeof saved.started === 'boolean') state.started = saved.started;
    if (typeof saved.displayLimit === 'number' && [25, 50, 100, 200].includes(saved.displayLimit)) {
      displayLimit = saved.displayLimit;
      $('display-limit').value = String(displayLimit);
    }
    if (Array.isArray(saved.queries) && saved.queries.length === 4) {
      for (let i = 0; i < 4; i++) {
        if (typeof saved.queries[i] === 'string' && saved.queries[i].trim()) {
          queries[i] = saved.queries[i];
        }
      }
    }
    if (saved.selections && typeof saved.selections === 'object') {
      for (let i = 0; i < 4; i++) {
        const val = saved.selections[keys[i]];
        if (validCandidate(i, val)) {
          state.selections[keys[i]] = val;
          selectedCandidates[i] = val;
          state.executed[i] = true;
        } else {
          // Stop advancing past the first missing/invalid stage.
          for (let j = i; j < 4; j++) {
            state.selections[keys[j]] = null;
            selectedCandidates[j] = null;
            state.executed[j] = false;
          }
          break;
        }
      }
    }
    state.confirmed = Boolean(saved.confirmed && progress() === 4);
  } catch {
    clearSavedSession();
  }
}

function setActiveCell(key) {
  activeCellKey = key;
  syncActiveHighlight();
}

function syncActiveHighlight() {
  const count = progress();
  if (!state.started) activeCellKey = 'opening';
  else if (typeof activeCellKey === 'number' && activeCellKey > count) activeCellKey = Math.min(count, 3);
  else if (activeCellKey === 'result' && count < 4) activeCellKey = Math.min(count, 3);

  $('opening').classList.toggle('is-active', activeCellKey === 'opening');
  for (let i = 0; i < 4; i++) {
    const cell = $('cell-' + i);
    if (cell) cell.classList.toggle('is-active', activeCellKey === i);
  }
  const resultCode = $('result-code-cell');
  const resultMd = $('result-md-cell');
  if (resultCode) resultCode.classList.toggle('is-active', activeCellKey === 'result');
  if (resultMd) resultMd.classList.toggle('is-active', activeCellKey === 'conclusion');

  const isMd = activeCellKey === 'opening' || activeCellKey === 'conclusion';
  $('cell-type-badge').textContent = isMd ? 'Markdown' : 'SQL';
  if (activeCellKey === 'opening') $('active-cell-status').textContent = 'Intro (Markdown)';
  else if (activeCellKey === 'result') $('active-cell-status').textContent = 'Cell 5 (Summary)';
  else if (activeCellKey === 'conclusion') $('active-cell-status').textContent = 'Conclusion (Markdown)';
  else $('active-cell-status').textContent = `Stage ${activeCellKey + 1} of 4 (${STAGE_TABLES[activeCellKey]})`;

  const toolbarRun = $('toolbar-run');
  if (!state.started) {
    toolbarRun.disabled = $('start').disabled;
  } else if (typeof activeCellKey === 'number') {
    toolbarRun.disabled = state.runningCell !== null || activeCellKey > count;
  } else {
    toolbarRun.disabled = count >= 4 || state.runningCell !== null;
  }
}

function syncKernelIndicators(mode = 'ready') {
  const busy = state.runningCell !== null;
  const label =
    mode === 'error'
      ? 'SQL kernel failed to initialize'
      : mode === 'initializing'
        ? 'Initializing SQLite WASM kernel…'
        : busy
          ? 'Executing SQL query…'
          : state.confirmed
            ? 'SQLite idle · confirmed'
            : 'SQLite idle · read-only';
  $('kernel-status').textContent = label;

  for (const dot of [$('kernel-dot'), $('status-dot')]) {
    if (!dot) continue;
    dot.classList.toggle('is-busy', (busy || mode === 'initializing') && mode !== 'error');
    dot.classList.toggle('is-error', mode === 'error');
  }

  const count = progress();
  $('session-meta').textContent = `SQLite WASM (read-only) · ${count} / 4`;
}

function buildSqlResultTable(i, result) {
  const scroll = el('div', null, 'table-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', `SQL query output for ${STAGE_TABLES[i]}`);

  const table = el('table', null, 'sql-result-table');
  const head = el('thead');
  const headRow = el('tr');

  const eligibleMap = new Map((result.provenance?.eligibleRows || []).map(e => [e.rowIndex, e]));
  const hasSelectable = eligibleMap.size > 0;
  if (hasSelectable) {
    const selTh = el('th', 'pick');
    selTh.scope = 'col';
    headRow.append(selTh);
  }

  const idxTh = el('th', '');
  idxTh.scope = 'col';
  headRow.append(idxTh);

  for (const col of result.columns) {
    const th = el('th', col);
    th.scope = 'col';
    headRow.append(th);
  }
  head.append(headRow);

  const tbody = el('tbody');
  result.rows.forEach((row, rIdx) => {
    const eligible = eligibleMap.get(rIdx);
    const tr = el('tr', null, eligible ? 'sql-row is-eligible' : 'sql-row');
    const isChosen = eligible && selectedCandidates[i] === eligible.key;
    if (isChosen) tr.classList.add('is-selected');

    if (hasSelectable) {
      const pickTd = el('td', null, 'sql-pick-cell');
      if (eligible) {
        const radio = el('input', null, 'sql-pick-radio');
        radio.type = 'radio';
        radio.name = `sql-pick-${i}`;
        radio.value = eligible.key;
        radio.checked = isChosen;
        radio.setAttribute('aria-label', `Select ${eligible.label}`);
        radio.addEventListener('change', () => selectCandidate(i, eligible.key));
        pickTd.append(radio);
        tr.addEventListener('click', event => {
          if (event.target === radio) return;
          radio.checked = true;
          selectCandidate(i, eligible.key);
        });
      }
      tr.append(pickTd);
    }

    const rowIdx = el('th', String(rIdx));
    rowIdx.scope = 'row';
    tr.append(rowIdx);

    for (const val of row) {
      const td = el('td');
      if (val === null || val === undefined) {
        td.append(el('span', 'NULL', 'sql-null'));
      } else {
        td.textContent = String(val);
      }
      tr.append(td);
    }
    tbody.append(tr);
  });

  table.append(head, tbody);
  scroll.append(table);
  return scroll;
}

function renderCellOutput(i) {
  const cell = $('cell-' + i);
  const old = cell.querySelector('.output-row');
  if (old) old.remove();

  const err = lastErrors[i];
  const res = lastResults[i];
  if (!err && !res) return;

  const row = el('div', null, 'output-row');
  const promptText = cellExecCount[i] != null ? `[${cellExecCount[i]}]:` : '[ ]:';
  row.append(el('span', promptText, 'gutter'));

  const body = el('div', null, 'output-body');

  if (err) {
    const errBox = el('div', null, 'sql-error-box');
    errBox.setAttribute('role', 'alert');
    errBox.append(
      el('strong', `${err.name === 'SqlPolicyError' ? 'Read-only policy' : err.name === 'SqlTimeoutError' ? 'Execution timeout' : 'SQLite error'}: `),
      el('span', err.message),
      el('p', 'Even good relationships take a little debugging.', 'easter-egg')
    );
    body.append(errBox);
    row.append(body);
    cell.append(row);
    return;
  }

  if (res.rows.length === 0) {
    const emptyBox = el('div', null, 'sql-empty-box');
    emptyBox.append(el('strong', 'Empty DataFrame'));
    if (res.columns.length > 0) {
      emptyBox.append(el('div', `Columns: [${res.columns.join(', ')}]`, 'sql-empty-cols'));
    }
    emptyBox.append(
      el('p', "Maybe the restaurant isn't here, but I'm still here.", 'easter-egg')
    );
    body.append(
      emptyBox,
      el('p', `0 rows · SQLite execution (${res.elapsedMs} ms)`, 'execution-note')
    );
    row.append(body);
    cell.append(row);
    return;
  }

  body.append(buildSqlResultTable(i, res));

  const countText = res.truncated
    ? `Showing ${res.displayedRowCount} of ${res.totalRowCount}${res.countCapped ? '+' : ''} rows (display limit ${res.displayLimit})`
    : `${res.displayedRowCount} ${res.displayedRowCount === 1 ? 'row' : 'rows'} × ${res.columns.length} ${res.columns.length === 1 ? 'column' : 'columns'}`;
  body.append(el('p', `${countText} · SQLite execution (${res.elapsedMs} ms)`, 'execution-note'));

  if (res.provenance?.eligibleCount > 1) {
    body.append(
      el('p', 'Multiple candidates found. Statistically speaking, we might need more than one date.', 'easter-egg')
    );
  } else if (res.provenance?.eligibleCount === 0 && res.provenance.reason) {
    body.append(el('p', res.provenance.reason, 'provenance-note'));
  }

  row.append(body);
  cell.append(row);
}

function syncExplorerSelection(i) {
  const cell = $('cell-' + i);
  const explorer = cell?.querySelector('.df-explorer');
  if (!explorer) return;

  const selectedId = selectedCandidates[i];
  const items = data[keys[i]] || [];
  const filtered = filterRecords(items, explorerFilters[i]);

  for (const row of explorer.querySelectorAll('.df-row')) {
    const match = row.dataset.id === selectedId;
    row.classList.toggle('is-selected', match);
    const radio = row.querySelector('.df-radio');
    if (radio) radio.checked = match;
  }

  const countNode = explorer.querySelector('.df-count');
  if (countNode) {
    const noun = items.length === 1 ? keys[i] : keys[i] + 's';
    countNode.textContent = `Showing ${filtered.length} of ${items.length} ${noun}`;
  }

  const selectedNode = explorer.querySelector('.df-selected-note');
  if (selectedNode) {
    const candRec = recordById(i, selectedId);
    if (isSkippableCell(i) && isSkippedOption(selectedId)) {
      selectedNode.textContent = `Candidate: Maybe another day (skipping ${skipLabels[i]})`;
      selectedNode.classList.add('has-selection');
    } else if (!candRec) {
      selectedNode.textContent = 'No candidate selected';
      selectedNode.classList.remove('has-selection');
    } else {
      const hiddenByFilter = !filtered.some(item => item.id === selectedId);
      selectedNode.textContent = hiddenByFilter
        ? `Candidate: ${candRec.name} (hidden by filter)`
        : `Candidate: ${candRec.name}`;
      selectedNode.classList.add('has-selection');
    }
  }

  const clearBtn = explorer.querySelector('.df-clear');
  if (clearBtn) {
    clearBtn.hidden = !explorerFilters[i].query && !explorerFilters[i].location;
  }
}

function renderExplorerRows(i) {
  const cell = $('cell-' + i);
  const tbody = cell?.querySelector('.df-table tbody');
  if (!tbody) return;
  tbody.replaceChildren();

  const items = data[keys[i]] || [];
  const indexById = new Map(items.map((item, idx) => [item.id, idx]));
  const filtered = filterRecords(items, explorerFilters[i]);
  const hasDistrict = items.some(item => Boolean(item.district));
  const hasDetails = items.some(item => Boolean(item.description));
  const hasPrice = items.some(item => Boolean(item.priceNote));
  const colSpan = 3 + (hasDistrict ? 1 : 0) + (hasDetails ? 1 : 0) + (hasPrice ? 1 : 0);

  if (!items.length) {
    const tr = el('tr', null, 'df-empty-row');
    const td = el('td');
    td.colSpan = colSpan;
    td.append(el('div', 'No options yet. Add records to this dataset to continue.', 'df-empty'));
    tr.append(td);
    tbody.append(tr);
    syncExplorerSelection(i);
    return;
  }

  if (!filtered.length) {
    const tr = el('tr', null, 'df-empty-row');
    const td = el('td');
    td.colSpan = colSpan;
    const box = el('div', null, 'df-empty');
    const q = explorerFilters[i].query.trim();
    const msg = q ? `No ${keys[i]}s match "${q}".` : `No ${keys[i]}s match the current filter.`;
    const reset = el('button', 'Reset filters', 'secondary df-reset-btn');
    reset.type = 'button';
    reset.addEventListener('click', () => {
      explorerFilters[i] = { query: '', location: '' };
      const search = cell.querySelector('.df-search');
      const filter = cell.querySelector('.df-filter');
      if (search) search.value = '';
      if (filter) filter.value = '';
      renderExplorerRows(i);
      if (search) search.focus();
    });
    box.append(el('span', msg), reset);
    td.append(box);
    tr.append(td);
    tbody.append(tr);
    syncExplorerSelection(i);
    return;
  }

  for (const item of filtered) {
    const tr = el('tr', null, 'df-row');
    tr.dataset.id = item.id;
    if (selectedCandidates[i] === item.id) tr.classList.add('is-selected');

    const radioCell = el('td', null, 'df-radio-cell');
    const radio = el('input');
    radio.type = 'radio';
    radio.className = 'df-radio';
    radio.name = `browse-${keys[i]}`;
    radio.value = item.id;
    radio.checked = selectedCandidates[i] === item.id;
    radio.setAttribute('aria-label', `Choose ${item.name}`);
    radio.addEventListener('change', () => selectCandidate(i, item.id));
    radioCell.append(radio);

    const idxCell = el('th', String(indexById.get(item.id)));
    idxCell.scope = 'row';

    const nameCell = el('td', null, 'df-name-cell');
    if (item.image) {
      const image = el('img', null, 'df-thumb');
      image.alt = item.imageAlt || '';
      image.loading = 'lazy';
      const fallback = () => {
        const placeholder = el('span', '◇', 'image-fallback');
        placeholder.setAttribute('aria-hidden', 'true');
        image.replaceWith(placeholder);
      };
      image.addEventListener('error', fallback, { once: true });
      if (!/^(?:https?:|data:|\/\/)/i.test(item.image)) image.src = item.image;
      else queueMicrotask(fallback);
      nameCell.append(image);
    }
    const nameWrap = el('div', null, 'df-name-wrap');
    nameWrap.append(el('strong', item.name));
    if (item.address) nameWrap.append(el('small', item.address, 'df-address'));
    nameCell.append(nameWrap);

    tr.append(radioCell, idxCell, nameCell);
    if (hasDistrict) tr.append(el('td', item.district || '—', 'df-district-cell'));
    if (hasDetails) tr.append(el('td', item.description || '—', 'df-desc-cell'));
    if (hasPrice) tr.append(el('td', item.priceNote || '—', 'df-price-cell'));

    tr.addEventListener('click', event => {
      if (event.target === radio) return;
      radio.checked = true;
      radio.focus();
      selectCandidate(i, item.id);
    });

    tbody.append(tr);
  }

  syncExplorerSelection(i);
}

function buildDataFrameExplorer(i) {
  const items = data[keys[i]] || [];
  const explorer = el('div', null, 'df-explorer');
  if (items.length > 6) explorer.classList.add('is-large');

  const toolbar = el('div', null, 'df-toolbar');
  const search = el('input');
  search.type = 'search';
  search.className = 'df-search';
  search.value = explorerFilters[i].query;
  search.placeholder = `Search ${keys[i]}s by name…`;
  search.setAttribute('aria-label', `Search ${keys[i]}s by name`);
  search.addEventListener('input', () => {
    explorerFilters[i].query = search.value;
    renderExplorerRows(i);
  });
  toolbar.append(search);

  const locationOptions = extractLocationFilters(items);
  if (locationOptions.length > 0) {
    const filter = el('select', null, 'df-filter');
    filter.setAttribute('aria-label', `Filter ${keys[i]}s by location`);
    const allOpt = el('option', `All locations (${items.length})`);
    allOpt.value = '';
    filter.append(allOpt);
    for (const opt of locationOptions) {
      const option = el('option', opt.label);
      option.value = opt.key;
      filter.append(option);
    }
    filter.value = explorerFilters[i].location;
    filter.addEventListener('change', () => {
      explorerFilters[i].location = filter.value;
      renderExplorerRows(i);
    });
    toolbar.append(filter);
  }

  const clear = el('button', 'Clear', 'quiet df-clear');
  clear.type = 'button';
  clear.hidden = true;
  clear.addEventListener('click', () => {
    explorerFilters[i] = { query: '', location: '' };
    search.value = '';
    const filter = toolbar.querySelector('.df-filter');
    if (filter) filter.value = '';
    renderExplorerRows(i);
    search.focus();
  });
  toolbar.append(clear);

  const meta = el('div', null, 'df-meta');
  meta.append(el('span', '', 'df-count'), el('span', 'No candidate selected', 'df-selected-note'));

  const wrap = el('div', null, 'df-table-wrap');
  wrap.tabIndex = 0;
  wrap.setAttribute('role', 'region');
  wrap.setAttribute('aria-label', `${keys[i]} options DataFrame`);

  const table = el('table', null, 'df-table');
  const thead = el('thead');
  const headRow = el('tr');
  const cols = ['', '#', 'name'];
  if (items.some(item => Boolean(item.district))) cols.push('district');
  if (items.some(item => Boolean(item.description))) cols.push('description');
  if (items.some(item => Boolean(item.priceNote))) cols.push('price');
  for (const col of cols) {
    const th = el('th', col);
    th.scope = 'col';
    headRow.append(th);
  }
  thead.append(headRow);
  table.append(thead, el('tbody'));
  wrap.append(table);

  explorer.append(toolbar, meta, wrap);
  return explorer;
}

function selectCandidate(i, value) {
  selectedCandidates[i] = value;
  refreshCell(i);
  if (i === 3) {
    const input = $('cell-3')?.querySelector('.date-input');
    if (input && input.value !== value && validDate(value, config.timezone)) {
      input.value = value;
    }
  }
  const label = i === 3 ? value : isSkippedOption(value) ? 'Maybe another day' : recordById(i, value)?.name;
  if (label) announce(`Candidate selected: ${label}. Click Confirm selection to lock it in.`);
}

function confirmStageSelection(i, value = selectedCandidates[i], advance = true) {
  if (!validCandidate(i, value)) return;
  const previous = state.selections[keys[i]];
  state.selections[keys[i]] = value;
  selectedCandidates[i] = value;
  state.executed[i] = true;
  if (previous !== value) {
    state.confirmed = false;
  }
  saveSession();
  sync();

  const label = selectionLabel(i);
  announce(`Stage ${i + 1} confirmed: ${label}.`);

  if (advance) {
    const nextIdx = i + 1;
    if (nextIdx < 4) {
      setActiveCell(nextIdx);
      goTo($('heading-' + nextIdx));
    } else if (progress() === 4) {
      setActiveCell('result');
      goTo($('result-heading'));
    }
  }
}

function refreshCell(i) {
  const cell = $('cell-' + i);
  if (!cell) return;

  const isRunning = state.runningCell === i;
  cell.setAttribute('aria-busy', String(isRunning));
  cell.querySelector('.input-label').textContent = isRunning
    ? '[*]:'
    : cellExecCount[i] != null
      ? `[${cellExecCount[i]}]:`
      : '[ ]:';

  const runBtn = cell.querySelector('.run');
  runBtn.disabled = state.runningCell !== null;
  runBtn.textContent = isRunning ? 'Running…' : '▶ Run SQL';

  const cancelBtn = cell.querySelector('.cancel-btn');
  if (cancelBtn) cancelBtn.hidden = !isRunning;

  const skipBtn = cell.querySelector('.skip-btn');
  if (skipBtn) skipBtn.disabled = state.runningCell !== null;

  if (i === 3) {
    const dateInput = cell.querySelector('.date-input');
    dateInput.min = today(config.timezone);
    const currentDate = selectedCandidates[3] || state.selections.date || '';
    if (dateInput.value !== currentDate) dateInput.value = currentDate;
    const hint = cell.querySelector('.hint');
    hint.textContent = dateInput.value && !validDate(dateInput.value, config.timezone)
      ? 'Choose today or a future date in Ho Chi Minh City.'
      : 'Proposed date · Ho Chi Minh City time';
  } else {
    syncExplorerSelection(i);
  }

  renderCellOutput(i);

  // Sync SQL result pick radios with selectedCandidates[i]
  for (const radio of cell.querySelectorAll('.sql-pick-radio')) {
    const checked = radio.value === selectedCandidates[i];
    radio.checked = checked;
    radio.closest('tr')?.classList.toggle('is-selected', checked);
  }

  const confirmStatus = cell.querySelector('.confirm-status');
  const confirmBtn = cell.querySelector('.confirm-stage-btn');
  const candidate = selectedCandidates[i];
  const confirmedVal = state.selections[keys[i]];
  const candidateValid = validCandidate(i, candidate);

  if (confirmedVal) {
    const confLabel = i === 3 ? confirmedVal : isCellSkipped(i) ? 'Maybe another day' : confirmedRecord(i)?.name;
    confirmStatus.textContent = `Confirmed: ${confLabel}`;
    confirmStatus.classList.add('is-confirmed');
  } else {
    confirmStatus.textContent = 'Not confirmed yet';
    confirmStatus.classList.remove('is-confirmed');
  }

  confirmBtn.disabled = !candidateValid || state.runningCell !== null;
  confirmBtn.textContent =
    confirmedVal && candidate === confirmedVal
      ? 'Confirmed ✓'
      : confirmedVal && candidateValid
        ? 'Update confirmed choice'
        : 'Confirm selection →';
}

function syncSidebarToc() {
  const list = $('toc-list');
  if (!list) return;
  list.replaceChildren();
  const count = progress();
  const entries = [
    { label: '0. Introduction & Setup', target: () => $('opening'), enabled: true, badge: 'MD', key: 'opening' },
    ...definitions.map((def, i) => ({
      label: `${i + 1}. ${def[0]}`,
      target: () => $('heading-' + i),
      enabled: state.started && i <= count,
      badge:
        state.runningCell === i
          ? '[*]'
          : state.executed[i]
            ? '✓'
            : cellExecCount[i] != null
              ? `[${cellExecCount[i]}]`
              : state.started && i <= count
                ? '[ ]'
                : 'locked',
      key: i
    })),
    {
      label: '5. Itinerary DataFrame',
      target: () => $('result-heading'),
      enabled: count === 4,
      badge: count === 4 ? '✓' : 'locked',
      key: 'result'
    }
  ];

  for (const entry of entries) {
    const li = el('li');
    const btn = el('button', null, 'jp-TocItem');
    btn.type = 'button';
    btn.disabled = !entry.enabled;
    btn.append(el('span', entry.label), el('span', entry.badge, 'jp-TocState'));
    btn.addEventListener('click', () => {
      switchTab('notebook');
      setActiveCell(entry.key);
      goTo(entry.target());
      if (isMobileViewport()) closeMobileSidebar();
    });
    li.append(btn);
    list.append(li);
  }
}

function sync() {
  const count = progress();
  $('progress').textContent = `${count} / 4 stages confirmed`;
  $('progress-fill').style.width = `${count * 25}%`;
  $('restart').disabled = !state.started && executionCounter === 0 && count === 0;
  $('reset-plan').disabled = !state.started && executionCounter === 0 && count === 0;
  $('env-setup').hidden = !state.started;

  syncKernelIndicators('ready');

  for (let i = 0; i < 4; i++) {
    const cell = $('cell-' + i);
    if (cell) {
      cell.hidden = !state.started || i > count;
      refreshCell(i);
    }
  }

  $('result').hidden = count !== 4;
  if (count === 4) renderResult();
  else $('result').replaceChildren();

  syncActiveHighlight();
  syncSidebarToc();
}

async function runSqlCell(i, { advanceOnDone = false } = {}) {
  if (state.runningCell !== null || i > progress()) return;

  const rawSql = editors[i]?.getValue() ?? queries[i];
  queries[i] = rawSql;
  saveSession();

  state.runningCell = i;
  lastErrors[i] = null;
  setActiveCell(i);
  sync();
  announce(`Executing SQL query in stage ${i + 1}.`);

  try {
    const result = await sqlClient.execute(rawSql, {
      stageIndex: i,
      maxRows: displayLimit
    });
    executionCounter++;
    cellExecCount[i] = executionCounter;
    lastResults[i] = result;
    lastErrors[i] = null;

    // Auto-highlight if exactly 1 eligible row returned and stage has no candidate yet
    if (result.provenance?.eligibleCount === 1 && !selectedCandidates[i]) {
      selectedCandidates[i] = result.provenance.eligibleRows[0].key;
    }

    state.runningCell = null;
    sync();
    announce(`Query complete: ${result.displayedRowCount} row(s) displayed in ${result.elapsedMs} ms.`);

    if (advanceOnDone) {
      const output = $('cell-' + i)?.querySelector('.output-row');
      if (output) output.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  } catch (error) {
    if (error.name !== 'SqlCancelledError') {
      executionCounter++;
      cellExecCount[i] = executionCounter;
      lastResults[i] = null;
      lastErrors[i] = error;
    }
    state.runningCell = null;
    sync();
    announce(`Query error: ${error.message}`);
  }
}

function buildCells() {
  for (let i = 0; i < editors.length; i++) {
    editors[i]?.destroy();
    editors[i] = null;
  }
  $('cells').replaceChildren();

  definitions.forEach((def, i) => {
    const cell = el('section', null, 'jp-Cell cell jp-CellReveal');
    cell.id = 'cell-' + i;
    cell.hidden = true;
    cell.addEventListener('focusin', () => setActiveCell(i));
    cell.addEventListener('pointerdown', () => setActiveCell(i));
    cell.append(el('div', null, 'jp-CellIndicator'));

    const mdRow = el('div', null, 'jp-CellRow');
    const mdPrompt = el('div', '', 'jp-Prompt jp-PromptMd');
    mdPrompt.setAttribute('aria-hidden', 'true');
    const heading = el('div', null, 'cell-heading');
    const h = el('h2', `${i + 1}. ${def[0]}`);
    h.id = 'heading-' + i;
    h.tabIndex = -1;
    heading.append(h, el('p', def[1]));
    mdRow.append(mdPrompt, heading);
    cell.append(mdRow);

    const codeRow = el('div', null, 'code-row');
    codeRow.append(el('span', '[ ]:', 'gutter input-label'));
    const editorHost = el('div', null, 'cm-host');
    codeRow.append(editorHost);
    cell.append(codeRow);

    const controlRow = el('div', null, 'jp-CellRow');
    const spacer = el('div', '', 'jp-Prompt');
    spacer.setAttribute('aria-hidden', 'true');
    const inputs = el('div', null, 'inputs');

    const actionBar = el('div', null, 'cell-actions');
    const runBtn = el('button', '▶ Run SQL', 'run');
    runBtn.type = 'button';
    runBtn.title = 'Execute SQL (Shift+Enter or Ctrl+Enter)';
    runBtn.addEventListener('click', () => runSqlCell(i, { advanceOnDone: true }));

    const cancelBtn = el('button', '■ Cancel', 'secondary cancel-btn');
    cancelBtn.type = 'button';
    cancelBtn.hidden = true;
    cancelBtn.addEventListener('click', () => {
      sqlClient.cancelActive().catch(() => { });
    });

    const resetQueryBtn = el('button', 'Reset SQL', 'quiet reset-sql-btn');
    resetQueryBtn.type = 'button';
    resetQueryBtn.addEventListener('click', () => {
      queries[i] = STARTER_QUERIES[i];
      editors[i]?.setValue(STARTER_QUERIES[i]);
      saveSession();
      editors[i]?.focus();
    });

    const hintsBtn = el('button', 'Hints', 'quiet hints-toggle');
    hintsBtn.type = 'button';
    hintsBtn.setAttribute('aria-expanded', 'false');

    actionBar.append(runBtn, cancelBtn, resetQueryBtn, hintsBtn);

    let browseBtn = null;
    if (i < 3) {
      browseBtn = el('button', 'Browse table', 'quiet browse-toggle');
      browseBtn.type = 'button';
      browseBtn.setAttribute('aria-expanded', 'false');
      actionBar.append(browseBtn);
    }

    if (isSkippableCell(i)) {
      const skipBtn = el('button', 'Maybe another day', 'secondary skip-btn');
      skipBtn.type = 'button';
      skipBtn.id = `skip-${keys[i]}`;
      skipBtn.addEventListener('click', () => {
        confirmStageSelection(i, SKIP_OPTION, true);
      });
      actionBar.append(skipBtn);
    }

    const hintsPanel = el('div', null, 'hints-panel');
    hintsPanel.hidden = true;
    hintsPanel.append(el('div', `Schema: ${STAGE_TABLES[i]}(...)`, 'hints-title'));
    const hintsList = el('div', null, 'hints-list');
    for (const hint of STAGE_HINTS[i]) {
      const hBtn = el('button', hint.label, 'secondary hint-chip');
      hBtn.type = 'button';
      hBtn.addEventListener('click', () => {
        queries[i] = hint.sql;
        editors[i]?.setValue(hint.sql);
        saveSession();
        editors[i]?.focus();
      });
      hintsList.append(hBtn);
    }
    hintsPanel.append(hintsList);
    hintsBtn.addEventListener('click', () => {
      const next = hintsPanel.hidden;
      hintsPanel.hidden = !next;
      hintsBtn.setAttribute('aria-expanded', String(next));
    });

    inputs.append(actionBar, hintsPanel);

    if (i === 3) {
      const dateWrap = el('div', null, 'date-picker-wrap');
      const label = el('label', 'Or pick a date directly:');
      const input = el('input');
      input.type = 'date';
      input.min = today(config.timezone);
      input.className = 'date-input';
      input.setAttribute('aria-label', 'Proposed date');
      input.addEventListener('input', () => {
        if (validDate(input.value, config.timezone)) {
          selectCandidate(3, input.value);
        } else {
          selectedCandidates[3] = null;
          refreshCell(3);
        }
      });
      const hint = el('p', 'Proposed date · Ho Chi Minh City time', 'hint');
      dateWrap.append(label, input, hint);
      inputs.append(dateWrap);
    } else {
      const explorerWrap = el('div', null, 'explorer-drawer');
      explorerWrap.hidden = true;
      explorerWrap.append(buildDataFrameExplorer(i));
      inputs.append(explorerWrap);
      browseBtn.addEventListener('click', () => {
        const next = explorerWrap.hidden;
        explorerWrap.hidden = !next;
        browseBtn.setAttribute('aria-expanded', String(next));
        browseBtn.textContent = next ? 'Hide table' : 'Browse table';
      });
    }

    const confirmBar = el('div', null, 'confirm-bar');
    const confirmStatus = el('span', 'Not confirmed yet', 'confirm-status');
    const confirmBtn = el('button', 'Confirm selection →', 'confirm-stage-btn');
    confirmBtn.type = 'button';
    confirmBtn.disabled = true;
    confirmBtn.addEventListener('click', () => confirmStageSelection(i, selectedCandidates[i], true));
    confirmBar.append(confirmStatus, confirmBtn);
    inputs.append(confirmBar);

    controlRow.append(spacer, inputs);
    cell.append(controlRow);
    $('cells').append(cell);

    editors[i] = createSqlEditor(editorHost, {
      initialValue: queries[i],
      ariaLabel: `SQL editor for stage ${i + 1}: ${STAGE_TABLES[i]}`,
      onChange: value => {
        queries[i] = value;
        saveSession();
      },
      onRunAdvance: () => runSqlCell(i, { advanceOnDone: true }),
      onRunStay: () => runSqlCell(i, { advanceOnDone: false }),
      onFocus: () => setActiveCell(i),
      onEscape: () => runBtn.focus()
    });

    if (i < 3) renderExplorerRows(i);
  });
}

function payload() {
  return `Let's gooo!\nRestaurant: ${selectionLabel(0)}\nCafe: ${selectionLabel(1)}\nActivity: ${selectionLabel(2)}\nDate: ${dateLabel(state.selections.date)} (${state.selections.date})`;
}

function showFallback(message, plan) {
  $('share-feedback').textContent = message;
  $('plan-text').hidden = false;
  $('plan-text').value = plan;
}

function renderPythonCode() {
  const code = el('pre');
  const add = (text, cls) => code.append(cls ? el('span', text, cls) : document.createTextNode(text));
  add('import', 'kw');
  add(' pandas ');
  add('as', 'kw');
  add(' pd\n\nour_date = pd.DataFrame([{\n    ');
  add('"restaurant"', 'string');
  add(': ');
  add('confirmed_restaurant', 'identifier');
  add(',\n    ');
  add('"cafe"', 'string');
  add(': ');
  add('confirmed_cafe', 'identifier');
  add(',\n    ');
  add('"activity"', 'string');
  add(': ');
  add('confirmed_activity', 'identifier');
  add(',\n    ');
  add('"date"', 'string');
  add(': ');
  add('confirmed_date', 'identifier');
  add(',\n    ');
  add('"with"', 'string');
  add(': ');
  add('"You"', 'string');
  add('\n}])\n\ndisplay(our_date)');
  return code;
}

function renderResult() {
  const root = $('result');
  root.replaceChildren();

  const cell = el('section', null, 'jp-Cell jp-CellReveal');
  cell.id = 'result-code-cell';
  cell.addEventListener('focusin', () => setActiveCell('result'));
  cell.addEventListener('pointerdown', () => setActiveCell('result'));
  cell.append(el('div', null, 'jp-CellIndicator'));

  const mdRow = el('div', null, 'jp-CellRow');
  const mdPrompt = el('div', '', 'jp-Prompt jp-PromptMd');
  mdPrompt.setAttribute('aria-hidden', 'true');
  const heading = el('h2', 'Our little plan, together');
  heading.id = 'result-heading';
  heading.tabIndex = -1;
  const wrap = el('div', null, 'cell-heading');
  wrap.append(heading, el('p', 'Built from your confirmed canonical SQL selections.'));
  mdRow.append(mdPrompt, wrap);
  cell.append(mdRow);

  const row = el('div', null, 'code-row');
  row.append(el('span', '[5]:', 'gutter'), renderPythonCode());
  cell.append(row);

  const output = el('div', null, 'output-row');
  output.append(el('span', '[5]:', 'gutter'));
  const body = el('div', null, 'output-body');
  const scroll = el('div', null, 'table-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', 'Itinerary DataFrame, scroll horizontally to see all columns');

  const table = el('table');
  table.append(el('caption', 'Our selected itinerary', 'sr-only'));
  const head = el('thead');
  const tr = el('tr');
  ['', 'restaurant', 'cafe', 'activity', 'date', 'with'].forEach(t => {
    const th = el('th', t);
    th.scope = 'col';
    tr.append(th);
  });
  head.append(tr);

  const tbody = el('tbody');
  const values = el('tr');
  const index = el('th', '0');
  index.scope = 'row';
  values.append(index);
  [selectionLabel(0), selectionLabel(1), selectionLabel(2), state.selections.date, 'You'].forEach(v =>
    values.append(el('td', v))
  );
  tbody.append(values);
  table.append(head, tbody);
  scroll.append(table);
  body.append(scroll, el('p', '1 row × 5 columns', 'df-footer'));
  output.append(body);
  cell.append(output);
  root.append(cell);

  const mdCell = el('section', null, 'jp-Cell jp-MarkdownCell jp-CellReveal');
  mdCell.id = 'result-md-cell';
  mdCell.addEventListener('focusin', () => setActiveCell('conclusion'));
  mdCell.addEventListener('pointerdown', () => setActiveCell('conclusion'));
  mdCell.append(el('div', null, 'jp-CellIndicator'));

  const conclusionRow = el('div', null, 'jp-CellRow');
  const conclusionPrompt = el('div', '', 'jp-Prompt jp-PromptMd');
  conclusionPrompt.setAttribute('aria-hidden', 'true');
  const conclusion = el('div', null, 'conclusion');
  conclusion.append(
    el('h2', 'Conclusion'),
    el('p', 'All four stages confirmed. Further research is required, preferably in person.')
  );

  const confirm = el('button', state.confirmed ? 'Confirmed' : "Let's gooooo");
  confirm.type = 'button';
  confirm.disabled = state.confirmed;
  confirm.addEventListener('click', () => {
    state.confirmed = true;
    saveSession();
    setActiveCell('conclusion');
    renderResult();
    syncKernelIndicators('ready');
    announce('Let’s gooooo! Your itinerary is confirmed locally. Share it to send your plan.');
    $('copy-plan')?.focus();
  });
  conclusion.append(confirm);

  if (state.confirmed) {
    conclusion.append(el('p', 'Saved locally for this browser. Share the plan to let your person know.', 'hint'));
    const actions = el('div', null, 'actions');
    const copy = el('button', 'Copy our date plan', 'secondary');
    copy.type = 'button';
    copy.id = 'copy-plan';
    copy.addEventListener('click', async () => {
      const plan = payload();
      try {
        await navigator.clipboard.writeText(plan);
        $('share-feedback').textContent = 'Copied. Ready to paste into a message.';
        announce('Date plan copied.');
      } catch {
        showFallback('Copy is unavailable. Select and copy the plan below.', plan);
      }
    });
    actions.append(copy);

    if (typeof navigator.share === 'function') {
      const share = el('button', 'Share our date plan', 'secondary');
      share.type = 'button';
      share.addEventListener('click', async () => {
        const plan = payload();
        try {
          await navigator.share({ title: 'Our date plan', text: plan });
          $('share-feedback').textContent = 'Share action completed.';
        } catch {
          showFallback('Sharing was closed or unavailable. You can copy the plan below.', plan);
        }
      });
      actions.append(share);
    }

    conclusion.append(actions);
    const feedback = el('p', '', 'hint');
    feedback.id = 'share-feedback';
    feedback.setAttribute('role', 'status');
    const text = el('textarea', null, 'fallback');
    text.id = 'plan-text';
    text.readOnly = true;
    text.hidden = true;
    text.setAttribute('aria-label', 'Date plan to copy');
    conclusion.append(feedback, text);
  }

  conclusionRow.append(conclusionPrompt, conclusion);
  mdCell.append(conclusionRow);
  root.append(mdCell);
}

/* JupyterLab Shell Controls */
function syncSidebarLayout() {
  const workspace = document.querySelector('.jp-Workspace');
  const mobile = isMobileViewport();
  workspace.classList.toggle('is-sidebar-collapsed', !mobile && sidebarCollapsedDesktop);
  workspace.classList.toggle('is-sidebar-open', mobile && sidebarOpenMobile);
  $('sidebar-backdrop').hidden = !(mobile && sidebarOpenMobile);
  const expanded = mobile ? sidebarOpenMobile : !sidebarCollapsedDesktop;
  $('toggle-sidebar').setAttribute('aria-expanded', String(expanded));
}

function closeMobileSidebar() {
  sidebarOpenMobile = false;
  syncSidebarLayout();
}

function toggleSidebar() {
  if (isMobileViewport()) sidebarOpenMobile = !sidebarOpenMobile;
  else sidebarCollapsedDesktop = !sidebarCollapsedDesktop;
  syncSidebarLayout();
}

function switchSidebarTab(tab) {
  activeSidebarTab = tab;
  if (isMobileViewport()) sidebarOpenMobile = true;
  else sidebarCollapsedDesktop = false;
  syncSidebarLayout();

  const titles = { files: 'FILE BROWSER', sessions: 'RUNNING KERNELS', toc: 'TABLE OF CONTENTS' };
  $('sidebar-title').textContent = titles[tab] || 'FILE BROWSER';

  for (const btn of document.querySelectorAll('.jp-ActivityBtn')) {
    const active = btn.dataset.sidebarTab === tab;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  }

  $('panel-files').hidden = tab !== 'files';
  $('panel-sessions').hidden = tab !== 'sessions';
  $('panel-toc').hidden = tab !== 'toc';
}

function switchTab(tab) {
  activeDocTab = tab;
  const isNb = tab === 'notebook';
  $('notebook').hidden = !isNb;
  $('file-viewer').hidden = isNb;
  $('tab-notebook').classList.toggle('is-active', isNb);
  $('tab-notebook').setAttribute('aria-selected', String(isNb));
  $('tab-preview').classList.toggle('is-active', !isNb);
  $('tab-preview').setAttribute('aria-selected', String(!isNb));
}

function openVirtualFile(path) {
  for (const btn of document.querySelectorAll('.jp-TreeItem[data-open-file]')) {
    btn.classList.toggle('is-selected', btn.dataset.openFile === path);
  }

  if (path === 'vatim.ipynb') {
    switchTab('notebook');
    if (isMobileViewport()) closeMobileSidebar();
    return;
  }

  const label = path.split('/').pop();
  $('tab-preview-name').textContent = label;
  $('tab-preview-wrap').hidden = false;
  $('file-viewer-path').textContent = path;

  if (path === 'README.md') {
    $('file-viewer-content').textContent = readmeSummary;
  } else if (rawFiles[path]) {
    $('file-viewer-content').textContent = JSON.stringify(rawFiles[path], null, 2);
  } else {
    $('file-viewer-content').textContent = 'File preview unavailable.';
  }

  switchTab('preview');
  if (isMobileViewport()) closeMobileSidebar();
}

function closeMenus() {
  for (const trigger of document.querySelectorAll('.jp-MenuTrigger')) {
    trigger.setAttribute('aria-expanded', 'false');
  }
  for (const panel of document.querySelectorAll('.jp-MenuDropdown')) {
    panel.hidden = true;
  }
}

function openMenu(trigger) {
  const wasOpen = trigger.getAttribute('aria-expanded') === 'true';
  closeMenus();
  if (wasOpen) return;

  const panel = document.querySelector(`.jp-MenuDropdown[data-menu-panel="${trigger.dataset.menu}"]`);
  if (!panel) return;
  const rect = trigger.getBoundingClientRect();
  panel.style.left = `${Math.max(4, Math.min(rect.left, window.innerWidth - 204))}px`;
  panel.style.top = `${rect.bottom + 2}px`;
  panel.hidden = false;
  trigger.setAttribute('aria-expanded', 'true');
}

async function restartKernel() {
  if (
    executionCounter > 0 &&
    !window.confirm(
      'Restart the SQLite kernel? Transient query outputs and execution counters will clear, while your confirmed date selections and SQL queries remain.'
    )
  ) {
    return;
  }

  try {
    syncKernelIndicators('initializing');
    const initRes = await sqlClient.restart();
    envSetupLog = initRes.setupLog;
    $('env-log').textContent = envSetupLog.join('\n');
    executionCounter = 0;
    for (let i = 0; i < 4; i++) {
      cellExecCount[i] = null;
      lastResults[i] = null;
      lastErrors[i] = null;
    }
    state.runningCell = null;
    sync();
    announce('SQL kernel restarted from canonical datasets. Confirmed choices preserved.');
  } catch (error) {
    syncKernelIndicators('error');
    announce(`Kernel restart failed: ${error.message}`);
  }
}

async function resetDatePlan() {
  if (
    (progress() > 0 || state.runningCell !== null || executionCounter > 0) &&
    !window.confirm('Reset the entire date plan? All confirmed choices, outputs, and edited SQL queries will be cleared.')
  ) {
    return;
  }

  await sqlClient.cancelActive().catch(() => { });
  state.started = false;
  state.runningCell = null;
  executionCounter = 0;
  for (let i = 0; i < 4; i++) {
    keys.forEach(k => (state.selections[k] = null));
    queries[i] = STARTER_QUERIES[i];
    cellExecCount[i] = null;
    lastResults[i] = null;
    lastErrors[i] = null;
    selectedCandidates[i] = null;
  }
  invalidate(0);
  clearSavedSession();
  setActiveCell('opening');
  buildCells();
  sync();
  switchTab('notebook');
  announce('Date plan reset. All choices and SQL edits cleared.');
  $('start').focus();
}

function runActiveAction() {
  switchTab('notebook');
  if (!state.started) {
    if (!$('start').disabled) $('start').click();
    return;
  }
  const idx = typeof activeCellKey === 'number' ? activeCellKey : Math.min(progress(), 3);
  if (idx <= progress()) runSqlCell(idx, { advanceOnDone: true });
}

async function load() {
  $('start').disabled = true;
  $('load-error').hidden = true;
  syncKernelIndicators('initializing');

  try {
    const names = ['config', 'restaurants', 'cafes', 'activities'];
    const loaded = await Promise.all(
      names.map(async name => {
        const response = await fetch(`./data/${name}.json`);
        if (!response.ok) throw new Error('Fetch failed');
        return response.json();
      })
    );

    const c = loaded[0];
    if (
      !c ||
      typeof c.notebookName !== 'string' ||
      !c.notebookName.trim() ||
      typeof c.title !== 'string' ||
      !c.title.trim() ||
      c.timezone !== 'Asia/Ho_Chi_Minh' ||
      typeof c.sampleData !== 'boolean'
    ) {
      throw new Error('Invalid config');
    }

    config = c;
    rawFiles = {
      'data/config.json': loaded[0],
      'data/restaurants.json': loaded[1],
      'data/cafes.json': loaded[2],
      'data/activities.json': loaded[3]
    };
    data = {
      restaurant: validateRecords(loaded[1]),
      cafe: validateRecords(loaded[2]),
      activity: validateRecords(loaded[3])
    };

    readinessReport = assessWorkspaceReadiness(
      { restaurants: loaded[1], cafes: loaded[2], activities: loaded[3] },
      c
    );

    const initRes = await sqlClient.init({
      restaurants: data.restaurant,
      cafes: data.cafe,
      activities: data.activity,
      timezone: c.timezone,
      calendarDays: 60
    });
    envSetupLog = initRes.setupLog;
    $('env-log').textContent = envSetupLog.join('\n');

    $('notebook-name').textContent = c.notebookName;
    $('sidebar-notebook-name').textContent = c.notebookName;
    $('session-name').textContent = c.notebookName;
    document.title = `${c.notebookName} — JupyterLab`;
    $('title').textContent = c.title;
    $('preview').hidden = !readinessReport.anyPlaceholders && !c.sampleData;

    restoreSession();
    buildCells();
    sync();
    $('start').disabled = false;
  } catch {
    $('load-error').hidden = false;
    syncKernelIndicators('error');
    announce('Could not load the notebook data or initialize SQLite. Try again.');
  }
}

/* Event Bindings */
$('start').addEventListener('click', () => {
  state.started = true;
  saveSession();
  setActiveCell(0);
  sync();
  goTo($('heading-0'));
});

$('opening').addEventListener('focusin', () => setActiveCell('opening'));
$('opening').addEventListener('pointerdown', () => setActiveCell('opening'));

$('restart').addEventListener('click', restartKernel);
$('session-restart').addEventListener('click', restartKernel);
$('reset-plan').addEventListener('click', resetDatePlan);
$('session-reset').addEventListener('click', resetDatePlan);
$('toolbar-run').addEventListener('click', runActiveAction);
$('retry').addEventListener('click', load);

$('display-limit').addEventListener('change', () => {
  displayLimit = Number($('display-limit').value) || DEFAULT_DISPLAY_LIMIT;
  saveSession();
});

$('toggle-sidebar').addEventListener('click', toggleSidebar);
$('close-sidebar').addEventListener('click', () => {
  if (isMobileViewport()) closeMobileSidebar();
  else {
    sidebarCollapsedDesktop = true;
    syncSidebarLayout();
  }
});
$('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

for (const btn of document.querySelectorAll('.jp-ActivityBtn')) {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.sidebarTab;
    if (!isMobileViewport() && !sidebarCollapsedDesktop && activeSidebarTab === tab) {
      sidebarCollapsedDesktop = true;
      syncSidebarLayout();
    } else {
      switchSidebarTab(tab);
    }
  });
}

$('folder-data').addEventListener('click', () => {
  const expanded = $('folder-data').getAttribute('aria-expanded') === 'true';
  $('folder-data').setAttribute('aria-expanded', String(!expanded));
  $('folder-data-list').hidden = expanded;
  $('folder-data').querySelector('.jp-Caret').textContent = expanded ? '▸' : '▾';
});

for (const btn of document.querySelectorAll('.jp-TreeItem[data-open-file]')) {
  btn.addEventListener('click', () => openVirtualFile(btn.dataset.openFile));
}

$('tab-notebook').addEventListener('click', () => switchTab('notebook'));
$('tab-preview').addEventListener('click', () => switchTab('preview'));
$('tab-preview-close').addEventListener('click', () => {
  $('tab-preview-wrap').hidden = true;
  openVirtualFile('vatim.ipynb');
});

for (const trigger of document.querySelectorAll('.jp-MenuTrigger')) {
  trigger.addEventListener('click', event => {
    event.stopPropagation();
    openMenu(trigger);
  });
}

for (const item of document.querySelectorAll('.jp-MenuDropdown button[data-action]')) {
  item.addEventListener('click', () => {
    const action = item.dataset.action;
    closeMenus();
    if (action === 'open-notebook') openVirtualFile('vatim.ipynb');
    else if (action === 'open-readme') openVirtualFile('README.md');
    else if (action === 'restart') restartKernel();
    else if (action === 'reset-plan') resetDatePlan();
    else if (action === 'toggle-sidebar') toggleSidebar();
    else if (action === 'focus-notebook') {
      switchTab('notebook');
      $('notebook').focus({ preventScroll: true });
    } else if (action === 'run-active') runActiveAction();
    else if (action === 'show-kernels') switchSidebarTab('sessions');
  });
}

document.addEventListener('click', event => {
  if (!event.target.closest('.jp-MenuBar')) closeMenus();
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    closeMenus();
    if (isMobileViewport() && sidebarOpenMobile) closeMobileSidebar();
  }
});

window.addEventListener('resize', syncSidebarLayout);

// Revalidate selected/confirmed date if the page stays open across local midnight.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && $('cell-3')) {
    if (selectedCandidates[3] && !validDate(selectedCandidates[3], config.timezone)) {
      selectedCandidates[3] = null;
    }
    if (state.selections.date && !validDate(state.selections.date, config.timezone)) {
      state.selections.date = null;
      invalidate(3);
      saveSession();
    }
    sync();
  }
});

syncSidebarLayout();
load();
