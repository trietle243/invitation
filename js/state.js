export const keys = ['restaurant', 'cafe', 'activity', 'date'];
export const SKIP_OPTION = '__skip__';
export const DEFAULT_DISPLAY_LIMIT = 50;

export const STAGE_TABLES = [
  'tb_hcmc_restaurant',
  'tb_hcmc_cafe',
  'tb_post_activities',
  'dim_calendar'
];

export const SECRET_ROWS = [
  { id: 1, message: 'I like spending time with you.' },
  { id: 2, message: "That's the only hypothesis I don't need to test." }
];

export const DB_SCHEMAS = {
  tb_hcmc_restaurant: ['id', 'name', 'description', 'district', 'address', 'price_note'],
  tb_hcmc_cafe: ['id', 'name', 'description', 'district', 'address', 'price_note'],
  tb_post_activities: ['id', 'name', 'description', 'district', 'address', 'price_note'],
  dim_calendar: ['date_value', 'day_name', 'month_name', 'is_weekend', 'label'],
  tb_secret: ['id', 'message']
};

export const STARTER_QUERIES = [
  '%%sql\nSELECT *\nFROM tb_hcmc_restaurant\nLIMIT 10;',
  '%%sql\nSELECT *\nFROM tb_hcmc_cafe\nLIMIT 10;',
  '%%sql\nSELECT *\nFROM tb_post_activities\nLIMIT 10;',
  '%%sql\nSELECT *\nFROM dim_calendar\nWHERE is_weekend = 1\nLIMIT 10;'
];

export const STAGE_HINTS = [
  [
    { label: 'Browse all restaurants', sql: '%%sql\nSELECT *\nFROM tb_hcmc_restaurant;' },
    { label: 'Search by keyword', sql: "%%sql\nSELECT *\nFROM tb_hcmc_restaurant\nWHERE name LIKE '%steak%';" },
    { label: 'Sort alphabetically', sql: '%%sql\nSELECT id, name, district\nFROM tb_hcmc_restaurant\nORDER BY name;' }
  ],
  [
    { label: 'Browse all cafes', sql: '%%sql\nSELECT *\nFROM tb_hcmc_cafe;' },
    { label: 'Search by keyword', sql: "%%sql\nSELECT *\nFROM tb_hcmc_cafe\nWHERE name LIKE '%nook%';" },
    { label: 'Sort alphabetically', sql: '%%sql\nSELECT id, name, description\nFROM tb_hcmc_cafe\nORDER BY name;' }
  ],
  [
    { label: 'Browse all activities', sql: '%%sql\nSELECT *\nFROM tb_post_activities;' },
    { label: 'Search by keyword', sql: "%%sql\nSELECT *\nFROM tb_post_activities\nWHERE name LIKE '%stroll%';" },
    { label: 'Sort alphabetically', sql: '%%sql\nSELECT id, name, description\nFROM tb_post_activities\nORDER BY name;' }
  ],
  [
    { label: 'Upcoming weekends', sql: '%%sql\nSELECT *\nFROM dim_calendar\nWHERE is_weekend = 1\nLIMIT 10;' },
    { label: 'Next 14 days', sql: '%%sql\nSELECT date_value, day_name, label\nFROM dim_calendar\nLIMIT 14;' },
    { label: 'Specific Friday or Saturday', sql: "%%sql\nSELECT *\nFROM dim_calendar\nWHERE day_name IN ('Friday', 'Saturday')\nLIMIT 10;" }
  ]
];

export const state = {
  started: false,
  selections: Object.fromEntries(keys.map(k => [k, null])),
  executed: [false, false, false, false],
  runningCell: null,
  confirmed: false
};

export function isSkippableCell(index) {
  return index === 1 || index === 2;
}

export function isSkippedOption(value) {
  return value === SKIP_OPTION;
}

export function invalidate(index) {
  state.executed.fill(false, index);
  state.runningCell = null;
  state.confirmed = false;
}

export function progress() {
  const i = state.executed.indexOf(false);
  return i === -1 ? 4 : i;
}

export function today(timezone = 'Asia/Ho_Chi_Minh') {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  return ['year', 'month', 'day'].map(k => parts.find(p => p.type === k).value).join('-');
}

export function validDate(value, timezone = 'Asia/Ho_Chi_Minh') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const [y, m, d] = value.split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d &&
    value >= today(timezone)
  );
}

/** Generate upcoming calendar rows anchored at the current local calendar day in `timezone`. */
export function generateCalendarDimension(timezone = 'Asia/Ho_Chi_Minh', days = 60) {
  const startStr = today(timezone);
  const [y, m, d] = startStr.split('-').map(Number);
  const dayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
  const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
  const labelFmt = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'UTC' });

  const rows = [];
  for (let offset = 0; offset < days; offset++) {
    const dt = new Date(Date.UTC(y, m - 1, d + offset));
    const dateValue = dt.toISOString().slice(0, 10);
    const weekday = dt.getUTCDay();
    rows.push({
      date_value: dateValue,
      day_name: dayFmt.format(dt),
      month_name: monthFmt.format(dt),
      is_weekend: weekday === 0 || weekday === 6 ? 1 : 0,
      label: labelFmt.format(dt)
    });
  }
  return rows;
}

/** Validate dataset array shape, unique nonempty IDs, nonempty names, and metadata types. */
export function validateRecords(records) {
  if (!Array.isArray(records)) throw new Error('Dataset must be an array');
  const ids = new Set();
  for (const record of records) {
    if (
      !record ||
      Array.isArray(record) ||
      typeof record.id !== 'string' ||
      !record.id.trim() ||
      typeof record.name !== 'string' ||
      !record.name.trim() ||
      ids.has(record.id)
    ) {
      throw new Error('Invalid or duplicate record');
    }
    for (const field of ['description', 'image', 'imageAlt', 'district', 'address', 'priceNote', 'url']) {
      if (record[field] != null && typeof record[field] !== 'string') {
        throw new Error('Invalid metadata');
      }
    }
    if (typeof record.url === 'string' && record.url.trim() && !/^https?:\/\//i.test(record.url.trim())) {
      throw new Error('Invalid URL');
    }
    ids.add(record.id);
  }
  return records;
}

/** Determine whether a record is still a shipped placeholder rather than an owner-supplied entry. */
export function isPlaceholderRecord(record) {
  const name = (record?.name || '').trim();
  const description = (record?.description || '').trim();
  return name.startsWith('Sample ') || /illustrative placeholder/i.test(description);
}

/** Inspect readiness of a single validated dataset without mutating or failing schema checks. */
export function assessDatasetReadiness(records) {
  validateRecords(records);
  const placeholderCount = records.filter(isPlaceholderRecord).length;
  const realCount = records.length - placeholderCount;
  return {
    total: records.length,
    realCount,
    placeholderCount,
    hasRecords: records.length > 0,
    isReady: records.length > 0 && placeholderCount === 0,
    hasPlaceholders: placeholderCount > 0,
    isAllPlaceholders: records.length > 0 && realCount === 0
  };
}

/** Assess schema validity and mixed readiness across all three datasets and config. */
export function assessWorkspaceReadiness(datasets, config) {
  const entries = Object.fromEntries(
    Object.entries(datasets).map(([key, records]) => [key, assessDatasetReadiness(records)])
  );
  const states = Object.values(entries);
  const allHaveRecords = states.every(item => item.hasRecords);
  const anyPlaceholders = states.some(item => item.hasPlaceholders);
  const allReady = allHaveRecords && !anyPlaceholders;
  const sampleDataAligned = Boolean(config && typeof config.sampleData === 'boolean' && config.sampleData === anyPlaceholders);
  return {
    datasets: entries,
    allHaveRecords,
    anyPlaceholders,
    allReady,
    sampleDataAligned
  };
}

/** Normalize text for case- and diacritic-insensitive search across Vietnamese and ASCII queries. */
export function normalizeSearchText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim();
}

const LOCATION_MATCHERS = [
  { key: 'hcm', label: 'HCMC listed', test: r => /hồ chí minh|ho chi minh|district 1/i.test(r.district || '') },
  { key: 'hanoi', label: 'Hanoi listed', test: r => /hà nội|ha noi/i.test(r.district || '') },
  { key: 'single', label: 'Single venue', test: r => typeof r.address === 'string' && r.address.trim().length > 0 && !/anywhere/i.test(r.address) },
  { key: 'multi', label: 'Multi-branch', test: r => /chi nhánh/i.test(r.district || '') }
];

/** Derive reliable location filter options strictly from existing record metadata. */
export function extractLocationFilters(records) {
  const options = [];
  for (const matcher of LOCATION_MATCHERS) {
    const count = records.filter(matcher.test).length;
    if (count > 0 && count < records.length) {
      options.push({ key: matcher.key, label: `${matcher.label} (${count})`, count });
    }
  }
  return options;
}

/** Filter dataset records by venue name query and optional reliable location filter key. */
export function filterRecords(records, { query = '', location = '' } = {}) {
  const normalizedQuery = normalizeSearchText(query);
  const matcher = location ? LOCATION_MATCHERS.find(m => m.key === location) : null;
  return records.filter(record => {
    if (matcher && !matcher.test(record)) return false;
    if (!normalizedQuery) return true;
    return normalizeSearchText(record.name).includes(normalizedQuery);
  });
}

/** Strip an optional leading Jupyter %%sql cell magic line before passing SQL to SQLite. */
export function stripSqlMagic(source) {
  const raw = String(source ?? '');
  const match = raw.match(/^\s*%%sql(?=[ \t\r\n]|$)[ \t]*(?:\r?\n)?/i);
  if (!match) return { hadMagic: false, sql: raw };
  return { hadMagic: true, sql: raw.slice(match[0].length) };
}

const FORBIDDEN_SQL_KEYWORDS = new Set([
  'INSERT', 'UPDATE', 'DELETE', 'REPLACE', 'UPSERT',
  'CREATE', 'DROP', 'ALTER',
  'ATTACH', 'DETACH',
  'VACUUM', 'REINDEX', 'ANALYZE',
  'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE',
  'TRIGGER'
]);

const SAFE_READ_PRAGMAS = new Set([
  'table_info',
  'table_xinfo',
  'table_list',
  'index_list',
  'index_info',
  'database_list',
  'compile_options',
  'function_list',
  'collation_list'
]);

function extractStatementsAst(sqlText, sqlLanguage) {
  const tree = sqlLanguage.parser.parse(sqlText);
  const statements = [];
  const cursor = tree.cursor();
  let current = null;

  do {
    if (cursor.name === 'Statement') {
      current = {
        from: cursor.from,
        to: cursor.to,
        text: sqlText.slice(cursor.from, cursor.to),
        keywords: [],
        tokens: [],
        hasEquals: false,
        identifiers: []
      };
      statements.push(current);
    } else if (current) {
      const slice = sqlText.slice(cursor.from, cursor.to);
      if (cursor.name === 'Keyword') {
        const upper = slice.toUpperCase();
        current.keywords.push(upper);
        current.tokens.push({ type: 'Keyword', text: upper, from: cursor.from, to: cursor.to });
      } else if (cursor.name === 'Identifier' || cursor.name === 'QuotedIdentifier') {
        const clean = slice.replace(/^["`\[]|["`\]]$/g, '');
        current.identifiers.push({ text: clean, from: cursor.from, to: cursor.to });
        current.tokens.push({ type: 'Identifier', text: clean, from: cursor.from, to: cursor.to });
      } else if (cursor.name === 'Operator' || cursor.name === 'Equals' || cursor.name === 'Punctuation' || cursor.name === '(') {
        if (slice === '=') current.hasEquals = true;
        current.tokens.push({ type: cursor.name, text: slice, from: cursor.from, to: cursor.to });
      }
    }
  } while (cursor.next());

  return statements;
}

/**
 * Validate that user SQL contains only read-only queries using Lezer's SQLite AST.
 * Comments and string literals are ignored naturally by the parser.
 */
export function analyzeReadOnlySql(rawSql, sqlLanguage) {
  const { sql } = stripSqlMagic(rawSql);
  if (!sql.trim()) {
    return { allowed: false, sql, reason: 'Query is empty. Enter a SELECT statement to run.' };
  }
  if (!sqlLanguage?.parser) {
    throw new Error('SQL language parser is required for read-only analysis');
  }

  const statements = extractStatementsAst(sql, sqlLanguage);
  const nonEmpty = statements.filter(stmt =>
    stmt.tokens.some(t => t.type !== 'Punctuation' || t.text !== ';')
  );

  if (!nonEmpty.length) {
    return { allowed: false, sql, reason: 'No SQL statement found (only comments or whitespace).' };
  }

  for (const stmt of nonEmpty) {
    const firstKw = stmt.keywords[0];
    if (firstKw === 'END') {
      return { allowed: false, sql, reason: 'Read-only mode: transaction control statements are not allowed.' };
    }
    for (const kw of stmt.keywords) {
      if (FORBIDDEN_SQL_KEYWORDS.has(kw)) {
        return {
          allowed: false,
          sql,
          reason: `Read-only mode: "${kw}" statements are not permitted in this exploratory notebook.`
        };
      }
    }

    if (stmt.keywords.includes('PRAGMA')) {
      if (firstKw !== 'PRAGMA') {
        return { allowed: false, sql, reason: 'Read-only mode: PRAGMA is only permitted as a standalone inspection query.' };
      }
      if (stmt.hasEquals) {
        return { allowed: false, sql, reason: 'Read-only mode: modifying PRAGMA settings is disabled.' };
      }
      const pragmaIdent = stmt.identifiers[0]?.text?.toLowerCase();
      if (!pragmaIdent || !SAFE_READ_PRAGMAS.has(pragmaIdent)) {
        return {
          allowed: false,
          sql,
          reason: `Read-only mode: PRAGMA "${pragmaIdent || 'unknown'}" is restricted. Try PRAGMA table_info('tb_hcmc_restaurant');`
        };
      }
    }
  }

  return { allowed: true, sql, statements: nonEmpty };
}

const AGGREGATE_FUNCS = new Set(['COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'TOTAL', 'GROUP_CONCAT']);

/**
 * Determine whether executed SQL results carry reliable provenance to confirm
 * a canonical record for the given notebook stage.
 */
export function inspectQueryProvenance(rawSql, stageIndex, result, canonicalMap, timezone, sqlLanguage) {
  const expectedTable = STAGE_TABLES[stageIndex];
  const emptyProvenance = reason => ({
    eligibleRows: [],
    eligibleCount: 0,
    reason
  });

  if (!result || !Array.isArray(result.columns) || !result.rows || result.rows.length === 0) {
    return emptyProvenance('No rows returned.');
  }

  const { sql } = stripSqlMagic(rawSql);
  const statements = extractStatementsAst(sql, sqlLanguage).filter(s => s.tokens.length > 0);
  const lastStmt = statements[statements.length - 1];
  if (!lastStmt) return emptyProvenance('Could not inspect query provenance.');

  if (lastStmt.keywords[0] === 'PRAGMA') {
    return emptyProvenance('Schema inspection results cannot be confirmed as an itinerary choice.');
  }

  // Collect table identifiers appearing directly after FROM or JOIN keywords.
  const referencedTables = new Set();
  for (let i = 0; i < lastStmt.tokens.length - 1; i++) {
    const tok = lastStmt.tokens[i];
    const next = lastStmt.tokens[i + 1];
    if (tok.type === 'Keyword' && (tok.text === 'FROM' || tok.text === 'JOIN') && next.type === 'Identifier') {
      referencedTables.add(next.text.toLowerCase());
    }
  }

  if (!referencedTables.has(expectedTable.toLowerCase())) {
    return emptyProvenance(
      `This query does not read from ${expectedTable}. Query ${expectedTable} directly or choose a record below.`
    );
  }

  // Reject queries using GROUP BY or top-level aggregates in the outermost SELECT projection.
  if (lastStmt.keywords.includes('GROUP') && lastStmt.keywords.includes('BY')) {
    return emptyProvenance('Grouped or aggregated query results cannot be confirmed directly.');
  }

  const selectPos = lastStmt.tokens.findIndex(t => t.type === 'Keyword' && t.text === 'SELECT');
  const fromPos = lastStmt.tokens.findIndex((t, idx) => idx > selectPos && t.type === 'Keyword' && t.text === 'FROM');
  if (selectPos !== -1) {
    const endPos = fromPos === -1 ? lastStmt.tokens.length : fromPos;
    for (let i = selectPos + 1; i < endPos; i++) {
      const tok = lastStmt.tokens[i];
      if ((tok.type === 'Identifier' || tok.type === 'Keyword') && AGGREGATE_FUNCS.has(tok.text.toUpperCase())) {
        const nextTok = lastStmt.tokens[i + 1];
        if (nextTok && nextTok.text === '(') {
          return emptyProvenance('Aggregate results (such as COUNT, MIN, MAX) cannot be confirmed as a selection.');
        }
      }
    }
  }

  const cols = result.columns;

  if (stageIndex === 3) {
    const dateIdx = cols.indexOf('date_value');
    if (dateIdx === -1 || cols.filter(c => c === 'date_value').length > 1) {
      return emptyProvenance('Include an unambiguous date_value column from dim_calendar to confirm a date from SQL.');
    }
    const eligibleRows = [];
    for (let r = 0; r < result.rows.length; r++) {
      const val = result.rows[r][dateIdx];
      if (typeof val === 'string' && validDate(val, timezone)) {
        eligibleRows.push({ rowIndex: r, key: val, label: val });
      }
    }
    return {
      eligibleRows,
      eligibleCount: eligibleRows.length,
      reason: eligibleRows.length ? null : 'No valid today/future date_value rows found in the result.'
    };
  }

  const idCount = cols.filter(c => c === 'id').length;
  if (idCount === 0) {
    return emptyProvenance(`Include the id column from ${expectedTable} to confirm directly from query results, or pick below.`);
  }
  if (idCount > 1) {
    return emptyProvenance('Ambiguous join with multiple id columns cannot be confirmed directly.');
  }

  const idIdx = cols.indexOf('id');
  const nameCount = cols.filter(c => c === 'name').length;
  const nameIdx = nameCount === 1 ? cols.indexOf('name') : -1;

  const eligibleRows = [];
  for (let r = 0; r < result.rows.length; r++) {
    const row = result.rows[r];
    const rowId = row[idIdx];
    const canonical = typeof rowId === 'string' ? canonicalMap.get(rowId) : null;
    if (!canonical) continue;
    if (nameIdx !== -1 && row[nameIdx] !== canonical.name) continue;
    eligibleRows.push({ rowIndex: r, key: canonical.id, label: canonical.name, record: canonical });
  }

  return {
    eligibleRows,
    eligibleCount: eligibleRows.length,
    reason: eligibleRows.length
      ? null
      : `Returned id values did not match canonical records in ${expectedTable}.`
  };
}
