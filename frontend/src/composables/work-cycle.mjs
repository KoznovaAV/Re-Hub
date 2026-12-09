const cycleTitles = new Map([
  ['cycle_completed', 'Обзвон завершён'],
  ['cycle_reopened', 'Обзвон возобновлён'],
]);

export function cycleTitle(result) {
  return cycleTitles.get(result);
}

export function workCycle(client, period) {
  const event = client.events.find(item => item.type === 'system' && item.period === period && cycleTitle(item.result));
  const newDebt = event?.sliceDate && client.history
    .filter(item => item.period === period && item.observed !== false && item.unsent > 0 && item.date >= event.sliceDate)
    .map(item => item.date).sort().at(0);
  return { event, newDebt, completed: event?.result === 'cycle_completed' && !newDebt };
}

export function nextWorkAction(client, period, metrics, cycle, today) {
  if (!client.owner || client.active === false || client.excluded || client.inactive || client.stage === 'Закрыт' || cycle.completed) return null;
  if (!metrics.missing && metrics.unsent === 0) {
    return { label: 'Завершить обзвон', date: metrics.last.date };
  }
  const calls = client.events.filter(item => item.type === 'call' && item.period === period &&
    (!cycle.event || item.createdAt > cycle.event.createdAt) && (!cycle.newDebt || item.date >= cycle.newDebt));
  const next = [
    { label: 'Перезвонить', date: calls[0]?.callbackOn },
    { label: 'Проверить передачу документов', date: calls.find(item => item.promise)?.promise },
    { label: 'Проверить новый долг', date: calls.length ? null : cycle.newDebt },
  ];
  return next.filter(item => item.date && item.date <= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
}
