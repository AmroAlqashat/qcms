import type { DelegatesService } from '../delegates.service';

export function dateTimeLabel(date: Date) {
  return new Intl.DateTimeFormat('ar-JO-u-nu-latn', {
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
    targets: targets.map(({ id, name, label }) => ({
      value: `${key}:${id}`,
      name,
      label,
      checked: chosen.includes(`${key}:${id}`),
    })),
  }));
}
