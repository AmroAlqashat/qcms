import type { Prisma } from '../../prisma/generated/client';

export function today(on = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Amman' }).format(
    on,
  );
}

export function sessionDayLabel(sessionDate: Date) {
  return new Intl.DateTimeFormat('ar-JO-u-nu-latn', {
    dateStyle: 'full',
    timeZone: 'UTC',
  }).format(sessionDate);
}

// meetingDays keeps 7 times starting from Sunday, same as getUTCDay().
export function isMeetingDay(meetingDays: Prisma.JsonValue, date: string) {
  const { startTime } = meetingDays as { startTime: string[] };
  return !!startTime[new Date(date).getUTCDay()];
}
