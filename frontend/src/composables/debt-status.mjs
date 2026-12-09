const tones = new Map([
  ['Уменьшается', 'success'],
  ['Все документы переданы', 'success'],
  ['Растёт', 'danger'],
  ['Нет наблюдения', 'warning'],
  ['Повторный', 'info'],
  ['Новый', 'info'],
]);

export function badgeToneFor(status) {
  return tones.get(status) ?? 'neutral';
}
