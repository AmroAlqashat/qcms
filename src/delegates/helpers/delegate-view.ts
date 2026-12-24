import type { DelegatesService } from '../delegates.service';

export function dateTimeLabel(date: Date) {
  return new Intl.DateTimeFormat('ar-JO', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Amman',
  }).format(date);
}

export function givableActionsView(
  actions: Awaited<ReturnType<DelegatesService['getGivableActions']>>,
  chosen: string[] = [],
) {
  return actions.map(({ key, arabicName, targets }) => ({
    arabicName,
    targets: targets.map(({ id, name, date }) => ({
      value: `${key}:${id}`,
      name,
      dateLabel: dateTimeLabel(date),
      checked: chosen.includes(`${key}:${id}`),
    })),
  }));
}
