import { COUNTRIES } from '../../common/countries';

// Birth dates are stored at UTC midnight.
export function birthDateLabel(date: Date) {
  return new Intl.DateTimeFormat('ar-JO-u-nu-latn', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(date);
}

export function dayLabel(date: Date) {
  return new Intl.DateTimeFormat('ar-JO-u-nu-latn', {
    dateStyle: 'medium',
    timeZone: 'Asia/Amman',
  }).format(date);
}

export function nationalityLabel(nationality: string) {
  return (
    COUNTRIES.find(({ value }) => value === nationality)?.label ?? nationality
  );
}
