export const keys = ['restaurant', 'cafe', 'activity', 'date'];
export const state = { started: false, selections: Object.fromEntries(keys.map(k => [k, null])), executed: [false, false, false, false], runningCell: null, confirmed: false };
export function invalidate(index) {
  state.executed.fill(false, index);
  state.runningCell = null;
  state.confirmed = false;
}
export function progress() { const i = state.executed.indexOf(false); return i === -1 ? 4 : i; }
export function today(timezone = 'Asia/Ho_Chi_Minh') {
  const parts = new Intl.DateTimeFormat('en-US', {timeZone: timezone, year:'numeric', month:'2-digit', day:'2-digit'}).formatToParts(new Date());
  return ['year','month','day'].map(k => parts.find(p => p.type === k).value).join('-');
}
export function validDate(value, timezone) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const [y,m,d] = value.split('-').map(Number);
  const check = new Date(Date.UTC(y,m-1,d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m-1 && check.getUTCDate() === d && value >= today(timezone);
}
export function validateRecords(records) {
  if (!Array.isArray(records)) throw new Error('Dataset must be an array');
  const ids = new Set();
  for (const record of records) {
    if (!record || typeof record.id !== 'string' || !record.id.trim() || typeof record.name !== 'string' || !record.name.trim() || ids.has(record.id)) throw new Error('Invalid or duplicate record');
    for (const field of ['description','image','imageAlt','district','address','priceNote','url']) if (record[field] != null && typeof record[field] !== 'string') throw new Error('Invalid metadata');
    ids.add(record.id);
  }
  return records;
}
