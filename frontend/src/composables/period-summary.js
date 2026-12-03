import { clientMetrics, periods } from '../mock/data.js';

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
    const previous = result.at(-1);
    result.push({...period, plan, unsent, clients:count, date, share:plan ? Math.round(100 * unsent / plan) : null, delta: previous ? unsent - previous.unsent : null});
  }
  return result;
}
const formatter = new Intl.NumberFormat('ru-RU');
export const number = value => formatter.format(value);
