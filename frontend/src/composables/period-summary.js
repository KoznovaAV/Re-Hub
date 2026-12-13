import { clientMetrics, periodLabel, periods } from '../mock/data.js';

export function periodSeries(clients) {
  const result = [];
  for (const period of periods) {
    let count = 0, plan = 0, unsent = 0, date = null;
    for (const client of clients) {
      const row = clientMetrics(client, period.code);
      if (row.missing || row.last?.period !== period.code) continue;
      count++;
      plan += row.total ?? 0;
      unsent += row.unsent;
      if (!date || date < row.last.date) date = row.last.date;
    }
    if (!count) continue;
    result.push({...period, plan, unsent, clients:count, date, share:plan ? Math.round(100 * unsent / plan) : null});
  }
  return result;
}
export function snapshotSeries(clients, period, snapshots = []) {
  const observations = new Map(
    snapshots.filter(slice => slice.period_code === period).map(slice => [slice.date, new Map()]),
  );
  for (const client of clients) {
    for (const row of client.history) {
      if (row.period !== period || row.observed === false) continue;
      if (!observations.has(row.date)) observations.set(row.date, new Map());
      observations.get(row.date).set(client.id, row);
    }
  }

  return [...observations.keys()].sort().map((date, index, dates) => {
    const current = observations.get(date);
    const previous = observations.get(dates[index - 1]);
    let plan = 0, unsent = 0, comparable = 0, before = 0, after = 0;
    for (const [id, row] of current) {
      plan += row.total ?? 0;
      unsent += row.unsent;
      if (previous?.has(id)) {
        comparable++;
        before += previous.get(id).unsent;
        after += row.unsent;
      }
    }
    return {
      code: date, label: periodLabel(period), date, clients: current.size, plan, unsent,
      share: plan ? Math.round(100 * unsent / plan) : null,
      comparable, before, after, delta: comparable ? after - before : null,
    };
  });
}
const formatter = new Intl.NumberFormat('ru-RU');
export const number = value => formatter.format(value);
