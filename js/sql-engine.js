import {
  DEFAULT_DISPLAY_LIMIT,
  SECRET_ROWS,
  analyzeReadOnlySql,
  generateCalendarDimension,
  inspectQueryProvenance,
  validateRecords
} from './state.js';

export class SqlPolicyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SqlPolicyError';
  }
}

const VENUE_TABLES = [
  ['restaurant', 'tb_hcmc_restaurant'],
  ['cafe', 'tb_hcmc_cafe'],
  ['activity', 'tb_post_activities']
];

function insertVenueTable(db, tableName, records) {
  db.run(`
    CREATE TABLE ${tableName} (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      district TEXT,
      address TEXT,
      price_note TEXT
    );
  `);
  const stmt = db.prepare(
    `INSERT INTO ${tableName} (id, name, description, district, address, price_note) VALUES (?, ?, ?, ?, ?, ?);`
  );
  try {
    for (const r of records) {
      stmt.run([
        r.id,
        r.name,
        r.description ?? null,
        r.district ?? null,
        r.address ?? null,
        r.priceNote ?? null
      ]);
    }
  } finally {
    stmt.free();
  }
}

function queryScalar(db, sql) {
  const res = db.exec(sql);
  return res[0]?.values?.[0]?.[0] ?? 0;
}

/**
 * Initialize a canonical in-memory SQLite database from static JSON datasets and
 * export an immutable snapshot for isolated per-query execution.
 */
export function createCanonicalDatabase(SQL, { restaurants, cafes, activities, timezone = 'Asia/Ho_Chi_Minh', calendarDays = 60 }) {
  const t0 = performance.now();
  const datasets = {
    restaurant: validateRecords(restaurants),
    cafe: validateRecords(cafes),
    activity: validateRecords(activities)
  };
  const calendarRows = generateCalendarDimension(timezone, calendarDays);

  const db = new SQL.Database();
  try {
    db.run('BEGIN TRANSACTION;');
    for (const [key, tableName] of VENUE_TABLES) {
      insertVenueTable(db, tableName, datasets[key]);
    }

    db.run(`
      CREATE TABLE dim_calendar (
        date_value TEXT PRIMARY KEY,
        day_name TEXT NOT NULL,
        month_name TEXT NOT NULL,
        is_weekend INTEGER NOT NULL,
        label TEXT NOT NULL
      );
    `);
    const calStmt = db.prepare(
      'INSERT INTO dim_calendar (date_value, day_name, month_name, is_weekend, label) VALUES (?, ?, ?, ?, ?);'
    );
    try {
      for (const row of calendarRows) {
        calStmt.run([row.date_value, row.day_name, row.month_name, row.is_weekend, row.label]);
      }
    } finally {
      calStmt.free();
    }

    db.run(`
      CREATE TABLE tb_secret (
        id INTEGER PRIMARY KEY,
        message TEXT NOT NULL
      );
    `);
    const secretStmt = db.prepare('INSERT INTO tb_secret (id, message) VALUES (?, ?);');
    try {
      for (const row of SECRET_ROWS) {
        secretStmt.run([row.id, row.message]);
      }
    } finally {
      secretStmt.free();
    }
    db.run('COMMIT;');

    const counts = {
      restaurant: queryScalar(db, 'SELECT COUNT(*) FROM tb_hcmc_restaurant;'),
      cafe: queryScalar(db, 'SELECT COUNT(*) FROM tb_hcmc_cafe;'),
      activity: queryScalar(db, 'SELECT COUNT(*) FROM tb_post_activities;'),
      calendar: queryScalar(db, 'SELECT COUNT(*) FROM dim_calendar;'),
      secret: queryScalar(db, 'SELECT COUNT(*) FROM tb_secret;')
    };

    if (
      counts.restaurant !== datasets.restaurant.length ||
      counts.cafe !== datasets.cafe.length ||
      counts.activity !== datasets.activity.length ||
      counts.calendar !== calendarRows.length ||
      counts.secret !== SECRET_ROWS.length
    ) {
      throw new Error('SQLite ingestion verification count mismatch');
    }

    const canonicalBytes = db.export();
    const elapsedMs = Math.max(1, Math.round(performance.now() - t0));
    const calendarRange = calendarRows.length
      ? `${calendarRows[0].date_value} to ${calendarRows[calendarRows.length - 1].date_value}`
      : 'empty';

    const setupLog = [
      'Initializing SQL kernel (sql.js WASM)...',
      `Loading restaurant dataset (tb_hcmc_restaurant): ${counts.restaurant} rows`,
      `Loading cafe dataset (tb_hcmc_cafe): ${counts.cafe} rows`,
      `Loading activity dataset (tb_post_activities): ${counts.activity} rows`,
      `Generating calendar dimension (dim_calendar): ${counts.calendar} days (${calendarRange})`,
      `Environment ready in ${elapsedMs} ms (read-only isolation active).`
    ];

    return { canonicalBytes, counts, calendarRange, setupLog, elapsedMs };
  } finally {
    db.close();
  }
}

const MAX_COUNT_SCAN = 5000;

/**
 * Execute a read-only SQL query against a fresh isolated copy of `canonicalBytes`.
 */
export function executeReadOnlyQuery(
  SQL,
  canonicalBytes,
  rawSql,
  {
    maxRows = DEFAULT_DISPLAY_LIMIT,
    stageIndex = null,
    canonicalRecords = null,
    timezone = 'Asia/Ho_Chi_Minh',
    sqlLanguage
  } = {}
) {
  const analysis = analyzeReadOnlySql(rawSql, sqlLanguage);
  if (!analysis.allowed) {
    throw new SqlPolicyError(analysis.reason);
  }

  const limit = Math.max(1, Math.min(Number(maxRows) || DEFAULT_DISPLAY_LIMIT, 500));
  const execDb = new SQL.Database(canonicalBytes);
  let mutated = false;

  try {
    execDb.run('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF;');
    execDb.updateHook(() => {
      mutated = true;
    });

    const t0 = performance.now();
    let columns = [];
    let rows = [];
    let totalRowCount = 0;
    let countCapped = false;
    let hasResultSet = false;

    for (const stmt of execDb.iterateStatements(analysis.sql)) {
      const stmtCols = stmt.getColumnNames();
      const stmtRows = [];
      let stmtCount = 0;
      let stmtCapped = false;

      while (stmt.step()) {
        if (mutated) {
          throw new SqlPolicyError('Write operation blocked by SQLite read-only boundary.');
        }
        stmtCount++;
        if (stmtRows.length < limit) {
          stmtRows.push(stmt.get());
        }
        if (stmtCount >= limit + MAX_COUNT_SCAN) {
          stmtCapped = true;
          break;
        }
      }

      if (mutated) {
        throw new SqlPolicyError('Write operation blocked by SQLite read-only boundary.');
      }

      if (stmtCols.length > 0 || stmtRows.length > 0) {
        hasResultSet = true;
        columns = stmtCols;
        rows = stmtRows;
        totalRowCount = stmtCount;
        countCapped = stmtCapped;
      }
    }

    const elapsedMs = Math.max(1, Math.round(performance.now() - t0));
    const result = {
      columns: hasResultSet ? columns : [],
      rows: hasResultSet ? rows : [],
      totalRowCount,
      displayedRowCount: rows.length,
      truncated: totalRowCount > rows.length,
      countCapped,
      displayLimit: limit,
      elapsedMs
    };

    let provenance = null;
    if (stageIndex != null && sqlLanguage) {
      const canonicalMap = canonicalRecords
        ? new Map(canonicalRecords.map(r => [r.id, r]))
        : new Map();
      provenance = inspectQueryProvenance(rawSql, stageIndex, result, canonicalMap, timezone, sqlLanguage);
    }

    return { ...result, provenance };
  } finally {
    execDb.close();
  }
}
