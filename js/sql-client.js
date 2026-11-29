import { SQLite } from '../vendor/codemirror/codemirror-lang-sql.js';
import { DEFAULT_DISPLAY_LIMIT, analyzeReadOnlySql } from './state.js';

export class SqlTimeoutError extends Error {
  constructor(timeoutMs) {
    super(`Query timed out after ${timeoutMs} ms and was cancelled.`);
    this.name = 'SqlTimeoutError';
  }
}

export class SqlCancelledError extends Error {
  constructor() {
    super('Query execution was cancelled.');
    this.name = 'SqlCancelledError';
  }
}

/**
 * Manages the sql.js Web Worker lifecycle with AST pre-validation,
 * execution timeouts, hard cancellation via worker termination, and restart.
 */
export class SqlKernelClient {
  constructor({ timeoutMs = 2000 } = {}) {
    this.timeoutMs = timeoutMs;
    this.worker = null;
    this.msgId = 0;
    this.pending = new Map();
    this.initPayload = null;
  }

  _spawnWorker() {
    this._disposeWorker();
    const worker = new Worker(new URL('./sql-worker.js', import.meta.url), { type: 'module' });
    worker.addEventListener('message', event => {
      const { id, ok, result, error } = event.data || {};
      const entry = this.pending.get(id);
      if (!entry) return;
      clearTimeout(entry.timer);
      this.pending.delete(id);
      if (ok) {
        entry.resolve(result);
      } else {
        const err = new Error(error?.message || 'SQL execution failed');
        err.name = error?.name || 'Error';
        entry.reject(err);
      }
    });
    worker.addEventListener('error', event => {
      const err = new Error(event.message || 'SQL worker crashed');
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(err);
      }
      this.pending.clear();
    });
    this.worker = worker;
  }

  _disposeWorker() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  _request(type, payload, timeoutMs) {
    if (!this.worker) this._spawnWorker();
    const id = ++this.msgId;
    return new Promise((resolve, reject) => {
      const timer = timeoutMs
        ? setTimeout(() => {
            this.pending.delete(id);
            this._disposeWorker();
            reject(new SqlTimeoutError(timeoutMs));
          }, timeoutMs)
        : null;
      this.pending.set(id, { resolve, reject, timer });
      this.worker.postMessage({ id, type, payload });
    });
  }

  async init(datasets) {
    this.initPayload = datasets;
    this._spawnWorker();
    return this._request('init', datasets, 15000);
  }

  async restart() {
    if (!this.initPayload) throw new Error('No canonical datasets loaded');
    return this.init(this.initPayload);
  }

  async cancelActive() {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.reject(new SqlCancelledError());
    }
    if (this.initPayload) {
      await this.init(this.initPayload);
    } else {
      this._disposeWorker();
    }
  }

  async execute(rawSql, { stageIndex = null, maxRows = DEFAULT_DISPLAY_LIMIT } = {}) {
    const analysis = analyzeReadOnlySql(rawSql, SQLite.language);
    if (!analysis.allowed) {
      const err = new Error(analysis.reason);
      err.name = 'SqlPolicyError';
      throw err;
    }
    if (!this.worker && this.initPayload) {
      await this.init(this.initPayload);
    }
    try {
      return await this._request('exec', { rawSql, stageIndex, maxRows }, this.timeoutMs);
    } catch (error) {
      if (error instanceof SqlTimeoutError && this.initPayload) {
        // Respawn clean worker in background after timeout termination.
        this.init(this.initPayload).catch(() => {});
      }
      throw error;
    }
  }
}
