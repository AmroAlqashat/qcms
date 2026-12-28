import { StudentHalaqaAttendance } from '../../prisma/generated/client';
import { sessionDayLabel } from './session-day';

type AttendanceRow = { status: StudentHalaqaAttendance; sessionDate: Date };

// Late counts as attended. Excused counts as absent.
function countAttendance(rows: AttendanceRow[]) {
  const count = (status: StudentHalaqaAttendance) =>
    rows.filter((row) => row.status === status).length;
  const late = count('LATE');
  const attended = count('PRESENT') + late;
  const excused = count('EXCUSED');
  const unexcused = count('ABSENT');
  return {
    attended,
    late,
    absent: excused + unexcused,
    excused,
    unexcused,
    rate: rows.length ? Math.round((attended / rows.length) * 100) : null,
  };
}

export function attendanceSummaryView(
  enrollments: {
    student: { fullName: string };
    halaqaAttendances: AttendanceRow[];
  }[],
) {
  const rows = enrollments.flatMap((e) => e.halaqaAttendances);
  const days = [...new Set(rows.map((row) => row.sessionDate.getTime()))];
  return {
    students: enrollments.map((enrollment) => ({
      fullName: enrollment.student.fullName,
      ...countAttendance(enrollment.halaqaAttendances),
    })),
    sessions: days
      .sort((a, b) => b - a)
      .map((day) => ({
        dateLabel: sessionDayLabel(new Date(day)),
        date: new Date(day).toISOString().slice(0, 10),
        ...countAttendance(
          rows.filter((row) => row.sessionDate.getTime() === day),
        ),
      })),
  };
}
