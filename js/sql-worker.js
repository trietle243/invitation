import initSqlJs from '../vendor/sqljs/sql-wasm-browser-esm.js';
import { SQLite } from '../vendor/codemirror/codemirror-lang-sql.js';
import { createCanonicalDatabase, executeReadOnlyQuery } from './sql-engine.js';

let SQL = null;
let canonicalBytes = null;
let datasetsByStage = [];
let activeTimezone = 'Asia/Ho_Chi_Minh';

async function ensureSql() {
  if (!SQL) {
    SQL = await initSqlJs({
      locateFile: file => new URL(`../vendor/sqljs/${file}`, import.meta.url).href
    });
  }
  return SQL;
}

self.addEventListener('message', async event => {
  const { id, type, payload } = event.data || {};
  try {
    if (type === 'init') {
      const sqlModule = await ensureSql();
      const { restaurants, cafes, activities, timezone, calendarDays } = payload;
      activeTimezone = timezone || 'Asia/Ho_Chi_Minh';
      datasetsByStage = [restaurants, cafes, activities, []];
      const initResult = createCanonicalDatabase(sqlModule, {
        restaurants,
        cafes,
        activities,
        timezone: activeTimezone,
        calendarDays
      });
      canonicalBytes = initResult.canonicalBytes;
      self.postMessage({
        id,
        ok: true,
        result: {
          counts: initResult.counts,
          calendarRange: initResult.calendarRange,
          setupLog: initResult.setupLog,
          elapsedMs: initResult.elapsedMs
        }
      });
    } else if (type === 'exec') {
      if (!SQL || !canonicalBytes) {
        throw new Error('SQL kernel is not initialized yet.');
      }
      const { rawSql, stageIndex, maxRows } = payload;
      const result = executeReadOnlyQuery(SQL, canonicalBytes, rawSql, {
        maxRows,
        stageIndex,
        canonicalRecords: stageIndex != null && stageIndex < 3 ? datasetsByStage[stageIndex] : null,
        timezone: activeTimezone,
        sqlLanguage: SQLite.language
      });
      self.postMessage({ id, ok: true, result });
    }
  } catch (error) {
    self.postMessage({
      id,
      ok: false,
      error: {
        name: error?.name || 'Error',
        message: error?.message || String(error)
      }
    });
  }
});
