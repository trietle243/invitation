import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { SQLite } from '../vendor/codemirror/codemirror-lang-sql.js';
import {
  state,
  keys,
  SKIP_OPTION,
  SECRET_ROWS,
  isSkippableCell,
  isSkippedOption,
  invalidate,
  progress,
  today,
  validDate,
  generateCalendarDimension,
  validateRecords,
  isPlaceholderRecord,
  assessDatasetReadiness,
  assessWorkspaceReadiness,
  extractLocationFilters,
  filterRecords,
  stripSqlMagic,
  analyzeReadOnlySql
} from '../js/state.js';
import { createCanonicalDatabase, executeReadOnlyQuery, SqlPolicyError } from '../js/sql-engine.js';
import { SqlKernelClient, SqlTimeoutError, SqlCancelledError } from '../js/sql-client.js';

const require = createRequire(import.meta.url);
const initSqlJs = require('../vendor/sqljs/sql-wasm.cjs');
const SQL = await initSqlJs();

async function loadWorkspaceJson() {
  const [restaurants, cafes, activities, config] = await Promise.all(
    ['restaurants', 'cafes', 'activities', 'config'].map(async name =>
      JSON.parse(await readFile(new URL(`../data/${name}.json`, import.meta.url)))
    )
  );
  return { restaurants, cafes, activities, config };
}

test('progress counts consecutive executions, not selected drafts', () => {
  state.executed = [true, false, true, true];
  state.selections.restaurant = 'draft';
  assert.equal(progress(), 1);
  state.executed = [true, true, true, true];
  assert.equal(progress(), 4);
});

test('earlier edit clears all downstream executions and confirmation, retaining drafts', () => {
  state.executed = [true, true, true, true];
  state.confirmed = true;
  state.runningCell = 2;
  state.selections.cafe = 'retained';
  invalidate(0);
  assert.deepEqual(state.executed, [false, false, false, false]);
  assert.equal(state.confirmed, false);
  assert.equal(state.runningCell, null);
  assert.equal(state.selections.cafe, 'retained');
  assert.equal(progress(), 0);
});

test('later edit preserves earlier execution', () => {
  state.executed = [true, true, true, true];
  invalidate(2);
  assert.deepEqual(state.executed, [true, true, false, false]);
});

test('date validation and dynamic dim_calendar generation respect Asia/Ho_Chi_Minh', () => {
  for (const date of ['2020-01-01', '2027-02-30', '2027-13-01', '2027-00-01', '2027-1-1', '', null]) {
    assert.equal(validDate(date), false, String(date));
  }
  assert.equal(validDate(today()), true);
  assert.equal(validDate('2096-02-29'), true);

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const expected = ['year', 'month', 'day'].map(key => parts.find(p => p.type === key).value).join('-');
  assert.equal(today(), expected);

  const cal = generateCalendarDimension('Asia/Ho_Chi_Minh', 14);
  assert.equal(cal.length, 14);
  assert.equal(cal[0].date_value, expected);
  assert.ok(cal.every(row => validDate(row.date_value, 'Asia/Ho_Chi_Minh')));
});

test('datasets reject invalid shapes, metadata, unsafe URLs, and duplicate IDs', () => {
  for (const bad of [
    {},
    [null],
    [[]],
    [{ id: 'x', name: '' }],
    [{ id: 'x', name: 'Name' }, { id: 'x', name: 'Other' }],
    [{ id: 'x', name: 'Name', image: {} }],
    [{ id: 'x', name: 'Name', url: 'javascript:alert(1)' }]
  ]) {
    assert.throws(() => validateRecords(bad));
  }
  assert.deepEqual(validateRecords([]), []);
});

test('all shipped datasets satisfy schema contract and mixed readiness validation', async () => {
  const { restaurants, cafes, activities, config } = await loadWorkspaceJson();
  for (const records of [restaurants, cafes, activities]) {
    validateRecords(records);
    assert.ok(records.length >= 2);
  }
  assert.equal(restaurants.length, 86);
  assert.equal(config.notebookName, 'vatim.ipynb');
  assert.equal(config.timezone, 'Asia/Ho_Chi_Minh');
  assert.equal(keys.length, 4);

  const report = assessWorkspaceReadiness({ restaurants, cafes, activities }, config);
  assert.equal(report.datasets.restaurants.realCount, 86);
  assert.equal(report.datasets.restaurants.placeholderCount, 0);
  assert.equal(report.datasets.restaurants.isReady, true);
  assert.equal(report.datasets.cafes.hasPlaceholders, true);
  assert.equal(report.datasets.activities.isReady, true);
  assert.equal(report.datasets.activities.placeholderCount, 0);
  assert.equal(report.anyPlaceholders, true);
  assert.equal(report.allReady, false);
  assert.equal(report.sampleDataAligned, true);
  assert.equal(isPlaceholderRecord({ name: 'Sample cafe — test', description: '' }), true);
  assert.equal(assessDatasetReadiness([]).isReady, false);
});

test('DataFrame explorer filtering handles Vietnamese names, metadata filters, and empty results', async () => {
  const { restaurants, cafes, activities } = await loadWorkspaceJson();
  assert.ok(filterRecords(restaurants, { query: 'pho' }).some(r => r.name === 'Phở Inn'));
  assert.deepEqual(filterRecords(restaurants, { query: 'co quyen' }).map(r => r.id), ['restaurants-03']);
  assert.ok(extractLocationFilters(restaurants).some(f => f.key === 'hcm'));
  assert.ok(extractLocationFilters(cafes).some(f => f.key === 'hcm'));
  assert.equal(filterRecords(cafes, { query: 'bean' }).length, 2);
  assert.deepEqual(extractLocationFilters(activities), []);
  assert.deepEqual(filterRecords(restaurants, { query: 'no-such-venue-xyz' }), []);
});

test('cafe and activity skip sentinel is distinct and invalidates downstream cleanly', () => {
  assert.equal(isSkippableCell(0), false);
  assert.equal(isSkippableCell(1), true);
  assert.equal(isSkippableCell(2), true);
  assert.equal(isSkippableCell(3), false);
  assert.equal(isSkippedOption(SKIP_OPTION), true);
  assert.equal(isSkippedOption('cafes-01'), false);
});

test('SQLite initialization ingests all tables accurately and preserves NULL and malicious strings literally', async () => {
  const { restaurants, cafes, activities } = await loadWorkspaceJson();
  const malicious = {
    id: 'mal-01',
    name: "Cat's <img src=x onerror=alert(1)>",
    description: null,
    district: null,
    address: null,
    priceNote: null
  };
  const customRestaurants = [malicious, ...restaurants.slice(1)];
  const init = createCanonicalDatabase(SQL, {
    restaurants: customRestaurants,
    cafes,
    activities,
    timezone: 'Asia/Ho_Chi_Minh',
    calendarDays: 30
  });

  assert.equal(init.counts.restaurant, 86);
  assert.equal(init.counts.cafe, cafes.length);
  assert.equal(init.counts.activity, activities.length);
  assert.equal(init.counts.calendar, 30);
  assert.equal(init.counts.secret, SECRET_ROWS.length);

  const res = executeReadOnlyQuery(
    SQL,
    init.canonicalBytes,
    "%%sql\nSELECT id, name, description FROM tb_hcmc_restaurant WHERE id = 'mal-01';",
    { stageIndex: 0, canonicalRecords: customRestaurants, sqlLanguage: SQLite.language }
  );
  assert.equal(res.rows.length, 1);
  assert.equal(res.rows[0][1], malicious.name);
  assert.equal(res.rows[0][2], null);
  assert.equal(res.provenance.eligibleCount, 1);
  assert.equal(res.provenance.eligibleRows[0].key, 'mal-01');
});

test('SQLite supports SELECT, WHERE, LIKE, DISTINCT, ORDER BY, LIMIT/OFFSET, GROUP BY, HAVING, JOIN, CTE, and schema inspection', async () => {
  const { restaurants, cafes, activities } = await loadWorkspaceJson();
  const init = createCanonicalDatabase(SQL, { restaurants, cafes, activities });

  // Filtering, sorting, LIMIT/OFFSET
  const paged = executeReadOnlyQuery(
    SQL,
    init.canonicalBytes,
    "%%sql\nSELECT id, name FROM tb_hcmc_restaurant WHERE name LIKE '%Phở%' OR district = 'District 1' ORDER BY name LIMIT 5 OFFSET 0;",
    { stageIndex: 0, canonicalRecords: restaurants, sqlLanguage: SQLite.language }
  );
  assert.ok(paged.rows.length >= 2);
  assert.equal(paged.provenance.eligibleCount, paged.rows.length);

  // DISTINCT, GROUP BY, HAVING
  const agg = executeReadOnlyQuery(
    SQL,
    init.canonicalBytes,
    'SELECT district, COUNT(*) AS cnt FROM tb_hcmc_restaurant GROUP BY district HAVING cnt > 1 ORDER BY cnt DESC;',
    { stageIndex: 0, canonicalRecords: restaurants, sqlLanguage: SQLite.language }
  );
  assert.ok(agg.rows.length >= 1);
  assert.equal(agg.provenance.eligibleCount, 0);

  // CTE + JOIN
  const cte = executeReadOnlyQuery(
    SQL,
    init.canonicalBytes,
    'WITH r AS (SELECT id, name FROM tb_hcmc_restaurant LIMIT 2), c AS (SELECT name AS cafe_name FROM tb_hcmc_cafe LIMIT 1) SELECT r.id, r.name, c.cafe_name FROM r CROSS JOIN c;',
    { stageIndex: 0, canonicalRecords: restaurants, sqlLanguage: SQLite.language }
  );
  assert.equal(cte.rows.length, 2);
  assert.equal(cte.provenance.eligibleCount, 2);

  // Empty result & NULL literal
  const empty = executeReadOnlyQuery(
    SQL,
    init.canonicalBytes,
    "SELECT id, NULL AS empty_col FROM tb_hcmc_restaurant WHERE name = 'Nonexistent Place 999';",
    { stageIndex: 0, canonicalRecords: restaurants, sqlLanguage: SQLite.language }
  );
  assert.equal(empty.rows.length, 0);
  assert.equal(empty.columns.length, 2);

  // Read-only PRAGMA table_info & tb_secret discovery
  const pragma = executeReadOnlyQuery(SQL, init.canonicalBytes, "PRAGMA table_info('tb_hcmc_restaurant');", {
    stageIndex: 0,
    canonicalRecords: restaurants,
    sqlLanguage: SQLite.language
  });
  assert.ok(pragma.rows.some(row => row[1] === 'name'));
  assert.equal(pragma.provenance.eligibleCount, 0);

  const secret = executeReadOnlyQuery(SQL, init.canonicalBytes, 'SELECT * FROM tb_secret;', {
    stageIndex: 0,
    canonicalRecords: restaurants,
    sqlLanguage: SQLite.language
  });
  assert.deepEqual(secret.rows.map(r => r[1]), SECRET_ROWS.map(r => r.message));
  assert.equal(secret.provenance.eligibleCount, 0);
});

test('invalid SQL throws authentic SQLite error, and %%sql stripping ignores magic line cleanly', async () => {
  const { restaurants, cafes, activities } = await loadWorkspaceJson();
  const init = createCanonicalDatabase(SQL, { restaurants, cafes, activities });

  assert.deepEqual(stripSqlMagic('%%sql\nSELECT 1;'), { hadMagic: true, sql: 'SELECT 1;' });
  assert.deepEqual(stripSqlMagic('SELECT 1;'), { hadMagic: false, sql: 'SELECT 1;' });

  assert.throws(
    () => executeReadOnlyQuery(SQL, init.canonicalBytes, '%%sql\nSELECT * FROM missing_table;', { sqlLanguage: SQLite.language }),
    /no such table/i
  );
});

test('read-only policy rejects writes, DDL, ATTACH, PRAGMA tampering, and leaves canonical snapshot untouched', async () => {
  const { restaurants, cafes, activities } = await loadWorkspaceJson();
  const init = createCanonicalDatabase(SQL, { restaurants, cafes, activities });

  const unsafeQueries = [
    'DELETE FROM tb_hcmc_restaurant;',
    "INSERT INTO tb_hcmc_restaurant (id, name) VALUES ('x', 'Hack');",
    "UPDATE tb_hcmc_restaurant SET name = 'Hack';",
    'DROP TABLE tb_hcmc_restaurant;',
    'ALTER TABLE tb_hcmc_restaurant ADD COLUMN extra TEXT;',
    'CREATE TABLE evil (a INT);',
    "ATTACH DATABASE ':memory:' AS aux;",
    'VACUUM;',
    'WITH x AS (SELECT 1) DELETE FROM tb_hcmc_restaurant;',
    'EXPLAIN DELETE FROM tb_hcmc_restaurant;',
    'PRAGMA query_only = OFF;',
    'PRAGMA query_only=0;',
    'PRAGMA writable_schema = ON;',
    "SELECT 1; DROP TABLE tb_hcmc_restaurant;"
  ];

  for (const query of unsafeQueries) {
    assert.equal(analyzeReadOnlySql(query, SQLite.language).allowed, false, query);
    assert.throws(
      () => executeReadOnlyQuery(SQL, init.canonicalBytes, query, { sqlLanguage: SQLite.language }),
      SqlPolicyError,
      query
    );
  }

  // String literals containing keywords inside SELECT are allowed and safe
  const safeLiteral = executeReadOnlyQuery(
    SQL,
    init.canonicalBytes,
    "SELECT 'DROP TABLE tb_hcmc_restaurant; PRAGMA query_only = OFF;' AS safe_text;",
    { sqlLanguage: SQLite.language }
  );
  assert.equal(safeLiteral.rows[0][0], 'DROP TABLE tb_hcmc_restaurant; PRAGMA query_only = OFF;');

  // Verify canonical snapshot still has all 86 restaurants intact
  const check = executeReadOnlyQuery(SQL, init.canonicalBytes, 'SELECT COUNT(*) FROM tb_hcmc_restaurant;', {
    sqlLanguage: SQLite.language
  });
  assert.equal(check.rows[0][0], 86);
});

test('output limits truncate cleanly and recursive CTE stepping is bounded', async () => {
  const { restaurants, cafes, activities } = await loadWorkspaceJson();
  const init = createCanonicalDatabase(SQL, { restaurants, cafes, activities });

  const limited = executeReadOnlyQuery(SQL, init.canonicalBytes, 'SELECT * FROM tb_hcmc_restaurant;', {
    maxRows: 15,
    stageIndex: 0,
    canonicalRecords: restaurants,
    sqlLanguage: SQLite.language
  });
  assert.equal(limited.displayedRowCount, 15);
  assert.equal(limited.totalRowCount, 86);
  assert.equal(limited.truncated, true);

  const bounded = executeReadOnlyQuery(
    SQL,
    init.canonicalBytes,
    'WITH RECURSIVE cnt(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM cnt WHERE x < 100000) SELECT x FROM cnt;',
    { maxRows: 10, sqlLanguage: SQLite.language }
  );
  assert.equal(bounded.displayedRowCount, 10);
  assert.equal(bounded.truncated, true);
  assert.equal(bounded.countCapped, true);
});

test('provenance rejects aggregates, literals, cross-stage tables, ambiguous joins, and missing IDs', async () => {
  const { restaurants, cafes, activities } = await loadWorkspaceJson();
  const init = createCanonicalDatabase(SQL, { restaurants, cafes, activities });

  // COUNT(*) single row is NOT confirmable
  const countRes = executeReadOnlyQuery(SQL, init.canonicalBytes, 'SELECT COUNT(*) AS total FROM tb_hcmc_restaurant;', {
    stageIndex: 0,
    canonicalRecords: restaurants,
    sqlLanguage: SQLite.language
  });
  assert.equal(countRes.provenance.eligibleCount, 0);

  // MAX(id) single row is NOT confirmable
  const maxRes = executeReadOnlyQuery(SQL, init.canonicalBytes, 'SELECT MAX(id) AS id FROM tb_hcmc_restaurant;', {
    stageIndex: 0,
    canonicalRecords: restaurants,
    sqlLanguage: SQLite.language
  });
  assert.equal(maxRes.provenance.eligibleCount, 0);

  // Arbitrary literal spoofing id without querying stage table is NOT confirmable
  const spoofRes = executeReadOnlyQuery(
    SQL,
    init.canonicalBytes,
    "SELECT 'restaurants-01' AS id, 'Baby Spoon' AS name;",
    { stageIndex: 0, canonicalRecords: restaurants, sqlLanguage: SQLite.language }
  );
  assert.equal(spoofRes.provenance.eligibleCount, 0);

  // Cross-stage table query in stage 0 is NOT confirmable
  const crossStage = executeReadOnlyQuery(SQL, init.canonicalBytes, 'SELECT * FROM tb_hcmc_cafe;', {
    stageIndex: 0,
    canonicalRecords: restaurants,
    sqlLanguage: SQLite.language
  });
  assert.equal(crossStage.provenance.eligibleCount, 0);

  // Ambiguous JOIN with duplicate id columns is NOT confirmable
  const ambigJoin = executeReadOnlyQuery(
    SQL,
    init.canonicalBytes,
    'SELECT r.id, c.id FROM tb_hcmc_restaurant r JOIN tb_hcmc_cafe c ON 1=1 LIMIT 5;',
    { stageIndex: 0, canonicalRecords: restaurants, sqlLanguage: SQLite.language }
  );
  assert.equal(ambigJoin.provenance.eligibleCount, 0);

  // Projection missing id column is NOT confirmable directly
  const noId = executeReadOnlyQuery(SQL, init.canonicalBytes, 'SELECT name FROM tb_hcmc_restaurant LIMIT 3;', {
    stageIndex: 0,
    canonicalRecords: restaurants,
    sqlLanguage: SQLite.language
  });
  assert.equal(noId.provenance.eligibleCount, 0);

  // Calendar stage requires valid date_value from dim_calendar
  const calOk = executeReadOnlyQuery(SQL, init.canonicalBytes, 'SELECT * FROM dim_calendar LIMIT 3;', {
    stageIndex: 3,
    timezone: 'Asia/Ho_Chi_Minh',
    sqlLanguage: SQLite.language
  });
  assert.equal(calOk.provenance.eligibleCount, 3);
});

test('SqlKernelClient enforces execution timeouts and cancellation by terminating the worker', async () => {
  const prevWorker = globalThis.Worker;
  let terminatedCount = 0;

  class MockWorker {
    constructor() {
      this.listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    postMessage({ id, type }) {
      if (type === 'init') {
        queueMicrotask(() => {
          for (const fn of this.listeners.get('message') || []) {
            fn({ data: { id, ok: true, result: { setupLog: ['ready'] } } });
          }
        });
      }
      // Deliberately never respond to 'exec' so timeout/cancel triggers.
    }
    terminate() {
      terminatedCount++;
    }
  }

  globalThis.Worker = MockWorker;
  try {
    const client = new SqlKernelClient({ timeoutMs: 30 });
    await client.init({ restaurants: [], cafes: [], activities: [] });

    await assert.rejects(
      () => client.execute('SELECT 1;'),
      err => err instanceof SqlTimeoutError
    );
    assert.ok(terminatedCount >= 1);

    const pendingExec = client.execute('SELECT 2;');
    await client.cancelActive();
    await assert.rejects(() => pendingExec, err => err instanceof SqlCancelledError);
  } finally {
    globalThis.Worker = prevWorker;
  }
});
