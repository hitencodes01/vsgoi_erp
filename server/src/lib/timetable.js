import { prisma } from './prisma.js';
import { addDays, iso, today, weekdayOf } from './dates.js';
import { sameClass } from './classes.js';
import { currentSession, getSettings } from './settings.js';

// The timetable engine. Admin only describes the week (timetable slots), the working days and the holidays;
// everything else follows from that and repairs itself:
//   - lectures are generated from the slots for the next HORIZON_DAYS,
//   - holidays, exam days and non-working days suspend lectures automatically, and lift again when they change,
//   - it runs at start-up, every few hours and whenever someone opens a schedule, so nobody has to remember it.
export const HORIZON_DAYS = 45;
const THROTTLE_MS = 10 * 60 * 1000;

export const classOf = (assignment) => ({
  courseId: assignment.subject.courseId,
  departmentId: assignment.subject.departmentId,
  semester: assignment.subject.semester,
  section: assignment.section,
});

// Returns a function: why a class cannot have lectures on a date (a text), or null when it can.
// withWeekdays = false skips the working-day rule, for extra lectures added by hand.
async function calendar(from, to, withWeekdays = true) {
  const [settings, holidays, exams] = await Promise.all([
    getSettings(),
    prisma.holiday.findMany({ where: { startDate: { lte: to }, endDate: { gte: from } } }),
    prisma.exam.findMany({ where: { date: { gte: from, lte: to } }, include: { assignment: { include: { subject: true } } } }),
  ]);
  const working = new Set(settings.workingDays);
  const examDays = new Map();
  for (const e of exams) {
    const key = iso(e.date);
    if (!examDays.has(key)) examDays.set(key, []);
    examDays.get(key).push({ name: e.name, cls: classOf(e.assignment) });
  }
  return (date, cls) => {
    // A holiday with no course applies to everyone; otherwise only to that course.
    const holiday = holidays.find((h) => (h.courseId === null || h.courseId === cls.courseId) && h.startDate <= date && date <= h.endDate);
    if (holiday) return `Holiday: ${holiday.title}`;
    const exam = (examDays.get(iso(date)) ?? []).find((x) => sameClass(x.cls, cls));
    if (exam) return `Exam: ${exam.name}`;
    if (withWeekdays && !working.has(weekdayOf(date))) return 'Not a working day';
    return null;
  };
}

// Single-date check, used when something is scheduled by hand.
export async function blockedReason(date, cls, { withWeekdays = false } = {}) {
  return (await calendar(date, date, withWeekdays))(date, cls);
}

export const holidayOn = (date, courseId) => prisma.holiday.findFirst({ where: { startDate: { lte: date }, endDate: { gte: date }, OR: [{ courseId: null }, { courseId }] } });

// Generates the missing lectures and re-checks the automatic suspensions for [from, to].
export async function syncLectures(from = today(), to = addDays(today(), HORIZON_DAYS)) {
  const out = { created: 0, suspended: 0, resumed: 0 };
  const session = await currentSession();
  if (!session) return out;

  const slots = await prisma.timetableSlot.findMany({ where: { assignment: { sessionId: session.id } }, include: { assignment: { include: { subject: true } } } });

  // Only classes that have students get lectures, so a semester's timetable starts on its own once students are promoted into it.
  const groups = await prisma.student.groupBy({ by: ['courseId', 'departmentId', 'semester', 'section'], where: { status: 'ACTIVE' }, _count: { _all: true } });
  const hasStudents = (a) => groups.some((g) => g.courseId === a.subject.courseId && g.semester === a.subject.semester && g.section === a.section && (a.subject.departmentId === null || a.subject.departmentId === g.departmentId));
  const live = slots.filter((s) => hasStudents(s.assignment));

  if (live.length) {
    const existing = await prisma.lecture.findMany({ where: { slotId: { in: live.map((s) => s.id) }, date: { gte: from, lte: to } }, select: { slotId: true, date: true } });
    const have = new Set(existing.map((l) => `${l.slotId}|${iso(l.date)}`));
    const rows = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const weekday = weekdayOf(d);
      for (const s of live) {
        if (s.weekday === weekday && !have.has(`${s.id}|${iso(d)}`)) rows.push({ assignmentId: s.assignmentId, slotId: s.id, date: d, startTime: s.startTime, endTime: s.endTime, room: s.room });
      }
    }
    if (rows.length) out.created = (await prisma.lecture.createMany({ data: rows, skipDuplicates: true })).count;
  }

  const blocked = await calendar(from, to);
  const lectures = await prisma.lecture.findMany({
    where: { slotId: { not: null }, date: { gte: from, lte: to }, assignment: { sessionId: session.id } },
    include: { assignment: { include: { subject: true } } },
  });
  // A lecture that already has attendance took place, so it is never touched.
  const marked = new Set((await prisma.attendance.groupBy({ by: ['lectureId'], where: { lectureId: { in: lectures.map((l) => l.id) } }, _count: { _all: true } })).map((m) => m.lectureId));
  const suspend = new Map();
  const resume = [];
  for (const l of lectures) {
    if (marked.has(l.id)) continue;
    const reason = blocked(l.date, classOf(l.assignment));
    if (reason && (!l.suspended || (l.suspendAuto && l.suspendReason !== reason))) {
      if (!suspend.has(reason)) suspend.set(reason, []);
      suspend.get(reason).push(l.id);
    } else if (!reason && l.suspended && l.suspendAuto) resume.push(l.id);
  }
  for (const [reason, ids] of suspend) {
    await prisma.lecture.updateMany({ where: { id: { in: ids } }, data: { suspended: true, suspendAuto: true, suspendReason: reason.slice(0, 200) } });
    out.suspended += ids.length;
  }
  if (resume.length) {
    await prisma.lecture.updateMany({ where: { id: { in: resume } }, data: { suspended: false, suspendAuto: false, suspendReason: null } });
    out.resumed = resume.length;
  }
  return out;
}

let last = 0;
let running = null;

// Safe to call from anywhere, any number of times. Without force it runs at most once every ten minutes.
// With force (after an admin changes the timetable, holidays, exams or working days) it always runs and returns the result.
export async function refreshLectures({ force = false } = {}) {
  if (running) {
    const result = await running;
    if (!force) return result;
  }
  if (!force && Date.now() - last < THROTTLE_MS) return null;
  running = syncLectures()
    .catch((e) => {
      console.error('Lecture refresh failed:', e);
      return null;
    })
    .finally(() => {
      last = Date.now();
      running = null;
    });
  return running;
}

// Keeps lectures flowing for years without anyone running anything. Cheap, so it simply repeats.
export function startScheduler() {
  refreshLectures({ force: true });
  setInterval(() => refreshLectures({ force: true }), 6 * 60 * 60 * 1000).unref();
}

// Removes the not-yet-held, unmarked lectures of a slot (before it changes or goes away). Held lectures stay as history.
export const clearFutureLectures = (slotId) => prisma.lecture.deleteMany({ where: { slotId, date: { gte: today() }, attendance: { none: {} } } });
