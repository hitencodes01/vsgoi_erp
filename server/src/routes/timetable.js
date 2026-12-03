import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { hodScopes, inScope } from '../lib/hod.js';
import { DAY_NAMES } from '../lib/dates.js';
import { classLabel, resolveClass, sameClass } from '../lib/classes.js';
import { fail, guard, idOf } from '../lib/http.js';
import { currentSession, getSettings } from '../lib/settings.js';
import { assignmentInclude, scopeOf } from '../lib/scope.js';
import { classOf, clearFutureLectures, refreshLectures } from '../lib/timetable.js';

// The weekly timetable. The admin first defines each course's day structure (periods and breaks); the timetable of a section
// then only fills those periods with subjects. Admin edits any section, a head of department only their own department's.
// Lectures are generated from it automatically (lib/timetable.js).
const router = Router();
router.use(requireAuth);

const admin = requireRole('ADMIN');
// Admin, or a head of department (req.hod holds their scope; null for the admin).
const manager = guard(async (req, res, next) => {
  if (req.user.role === 'ADMIN') {
    req.hod = null;
    return next();
  }
  req.hod = req.user.role === 'TEACHER' ? await hodScopes(req.user.id) : [];
  if (req.hod.length) return next();
  res.status(403).json({ error: 'You do not have access to this.' });
});
const outside = (req, c) => Boolean(req.hod) && !inScope(req.hod, c);
const OUTSIDE = 'That class is outside your department.';

const slotRow = (s) => ({
  id: s.id, assignmentId: s.assignmentId, periodId: s.periodId, weekday: s.weekday, startTime: s.startTime, endTime: s.endTime, room: s.room ?? '',
  code: s.assignment.subject.code, subject: s.assignment.subject.name, teacher: s.assignment.teacher.user.name,
  classLabel: classLabel({ course: s.assignment.subject.course, department: s.assignment.subject.department, semester: s.assignment.subject.semester, section: s.assignment.section }),
});
const slotInclude = { assignment: { include: assignmentInclude } };

// Everything the signed-in user teaches or attends, as a weekly grid.
router.get('/mine', guard(async (req, res) => {
  const [{ assignments }, settings] = await Promise.all([scopeOf(req.user), getSettings()]);
  const slots = await prisma.timetableSlot.findMany({ where: { assignmentId: { in: assignments.map((a) => a.id) } }, include: slotInclude, orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }] });
  res.json({ days: settings.workingDays, slots: slots.map(slotRow) });
}));

// ---------- the timetable of one section ----------
router.get('/class', manager, guard(async (req, res) => {
  const c = { courseId: Number(req.query.courseId), departmentId: req.query.departmentId ? Number(req.query.departmentId) : null, semester: Number(req.query.semester) };
  const section = String(req.query.section ?? '');
  const cls = await resolveClass(c, { common: true });
  if (cls.error) return fail(res, cls.error);
  const session = await currentSession();
  if (!session) return fail(res, 'Create an academic session first.');
  const deptId = cls.department?.id ?? null;
  if (outside(req, { courseId: c.courseId, departmentId: deptId })) return fail(res, OUTSIDE, 403);
  const assignments = await prisma.assignment.findMany({
    where: { sessionId: session.id, section, subject: { courseId: c.courseId, semester: c.semester, ...(deptId ? { OR: [{ departmentId: deptId }, { departmentId: null }] } : { departmentId: null }) } },
    include: assignmentInclude, orderBy: { subject: { code: 'asc' } },
  });
  const [slots, settings, periods] = await Promise.all([
    prisma.timetableSlot.findMany({ where: { assignmentId: { in: assignments.map((a) => a.id) } }, include: slotInclude, orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }] }),
    getSettings(),
    prisma.timetablePeriod.findMany({ where: { courseId: c.courseId }, orderBy: { position: 'asc' } }),
  ]);
  res.json({
    days: settings.workingDays,
    periods: periods.map(periodRow),
    assignments: assignments.map((a) => ({ id: a.id, label: `${a.subject.code} · ${a.subject.name} (${a.teacher.user.name})` })),
    slots: slots.map(slotRow),
  });
}));

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:30.');
const periodRow = (p) => ({ id: p.id, position: p.position, label: p.label, startTime: p.startTime, endTime: p.endTime, isBreak: p.isBreak });

// A slot is one cell of the grid: a period (preferred) or, for entries outside the structure, explicit times.
const slotSchema = z.object({
  assignmentId: z.number({ invalid_type_error: 'Choose a subject.', required_error: 'Choose a subject.' }).int(),
  weekday: z.number({ invalid_type_error: 'Choose a day.', required_error: 'Choose a day.' }).int().min(1, 'Choose a day.').max(7, 'Choose a day.'),
  periodId: z.number().int().nullable().optional(),
  startTime: time.optional(),
  endTime: time.optional(),
  room: z.string().trim().max(50, 'Room name is too long.').optional(),
});

// The same three rules as for a single lecture, applied to the repeating week: the faculty, the class and the room can each be in one place only.
async function clash({ assignment, weekday, startTime, endTime, room, ignoreId }) {
  const others = await prisma.timetableSlot.findMany({
    where: { weekday, startTime: { lt: endTime }, endTime: { gt: startTime }, assignment: { sessionId: assignment.sessionId }, ...(ignoreId ? { id: { not: ignoreId } } : {}) },
    include: { assignment: { include: { subject: true, teacher: { include: { user: { select: { name: true } } } } } } },
  });
  const mine = classOf(assignment);
  for (const o of others) {
    const a = o.assignment;
    const when = `${DAY_NAMES[weekday - 1]} ${o.startTime}–${o.endTime}`;
    if (a.teacherId === assignment.teacherId) return `${a.teacher.user.name} already teaches ${a.subject.code} on ${when}.`;
    if (sameClass(classOf(a), mine)) return `This class already has ${a.subject.code} on ${when}.`;
    if (room && o.room && o.room.toLowerCase() === room.toLowerCase()) return `Room ${o.room} is already used by ${a.subject.code} on ${when}.`;
  }
  return null;
}

async function validated(req, res, ignoreId) {
  const p = slotSchema.safeParse(req.body);
  if (!p.success) return void fail(res, p.error.issues[0].message);
  const assignment = await prisma.assignment.findUnique({ where: { id: p.data.assignmentId }, include: { subject: true } });
  if (!assignment) return void fail(res, 'Choose a valid subject.');
  if (outside(req, { courseId: assignment.subject.courseId, departmentId: assignment.subject.departmentId })) return void fail(res, OUTSIDE, 403);

  let { startTime, endTime } = p.data;
  const periodId = p.data.periodId ?? null;
  if (periodId) {
    const period = await prisma.timetablePeriod.findUnique({ where: { id: periodId } });
    if (!period || period.courseId !== assignment.subject.courseId) return void fail(res, 'Choose a period of this course’s timetable structure.');
    if (period.isBreak) return void fail(res, `${period.label} is a break. Lectures cannot be placed in it.`);
    ({ startTime, endTime } = period);
  }
  if (!startTime || !endTime) return void fail(res, 'Choose a period.');
  if (endTime <= startTime) return void fail(res, 'End time must be after the start time.');

  const { workingDays } = await getSettings();
  if (!workingDays.includes(p.data.weekday)) return void fail(res, `${DAY_NAMES[p.data.weekday - 1]} is not a working day. Change working days in Session & settings.`);
  const b = { assignmentId: assignment.id, weekday: p.data.weekday, startTime, endTime, room: p.data.room || null, periodId };
  const problem = await clash({ assignment, ...b, ignoreId });
  if (problem) return void fail(res, problem, 409);
  return b;
}

router.post('/', manager, guard(async (req, res) => {
  const b = await validated(req, res);
  if (!b) return;
  const s = await prisma.timetableSlot.create({ data: b });
  await refreshLectures({ force: true });
  res.status(201).json({ id: s.id });
}));

async function slotFor(req, res) {
  const id = idOf(req);
  const s = id && (await prisma.timetableSlot.findUnique({ where: { id }, include: { assignment: { include: { subject: true } } } }));
  if (!s) return void fail(res, 'That timetable entry was not found.', 404);
  if (outside(req, { courseId: s.assignment.subject.courseId, departmentId: s.assignment.subject.departmentId })) return void fail(res, OUTSIDE, 403);
  return s;
}

router.put('/:id', manager, guard(async (req, res) => {
  const s = await slotFor(req, res);
  if (!s) return;
  const b = await validated(req, res, s.id);
  if (!b) return;
  // Lectures not yet held are regenerated from the changed entry; held ones stay as they were.
  await clearFutureLectures(s.id);
  await prisma.timetableSlot.update({ where: { id: s.id }, data: b });
  await refreshLectures({ force: true });
  res.json({ saved: true });
}));

router.delete('/:id', manager, guard(async (req, res) => {
  const s = await slotFor(req, res);
  if (!s) return;
  await clearFutureLectures(s.id);
  await prisma.timetableSlot.delete({ where: { id: s.id } });
  res.json({ deleted: true });
}));

// ---------- the structure of the day, per course (admin defines it, managers read it) ----------
router.get('/structure', manager, guard(async (req, res) => {
  const courseId = Number(req.query.courseId);
  if (!courseId || (req.hod && !req.hod.some((h) => h.courseId === courseId))) return fail(res, 'Choose a course.');
  res.json({ periods: (await prisma.timetablePeriod.findMany({ where: { courseId }, orderBy: { position: 'asc' } })).map(periodRow) });
}));

const periodsSchema = z.object({
  periods: z.array(z.object({
    id: z.number().int().optional(),
    label: z.string().trim().min(1, 'Every period needs a name.').max(40, 'A period name is too long.'),
    startTime: time, endTime: time, isBreak: z.boolean(),
  })).min(1, 'Add at least one period.').max(16, 'At most 16 periods in a day.'),
});

router.put('/structure/:courseId', admin, guard(async (req, res) => {
  const courseId = idOf(req, 'courseId');
  if (!courseId || !(await prisma.course.findUnique({ where: { id: courseId }, select: { id: true } }))) return fail(res, 'Course not found.', 404);
  const p = periodsSchema.safeParse(req.body);
  if (!p.success) return fail(res, p.error.issues[0].message);
  const list = p.data.periods;
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].endTime <= list[i].startTime) return fail(res, `${list[i].label}: the end time must be after the start time.`);
    if (i && list[i].startTime < list[i - 1].endTime) return fail(res, `${list[i].label} starts before ${list[i - 1].label} ends. Keep the periods in time order without overlap.`);
  }

  const existing = await prisma.timetablePeriod.findMany({ where: { courseId }, include: { slots: { select: { id: true } } } });
  const byId = new Map(existing.map((e) => [e.id, e]));
  if (list.some((x) => x.id && !byId.has(x.id))) return fail(res, 'That timetable structure changed meanwhile. Reload and try again.', 409);
  const kept = new Set(list.filter((x) => x.id).map((x) => x.id));
  const breakWithLectures = list.find((x) => x.id && x.isBreak && byId.get(x.id).slots.length);
  if (breakWithLectures) return fail(res, `${breakWithLectures.label} already has lectures in the timetable. Remove them before making it a break.`, 409);

  // Removed periods take their timetable entries with them; held lectures stay as history.
  for (const e of existing.filter((x) => !kept.has(x.id))) {
    for (const slot of e.slots) await clearFutureLectures(slot.id);
    await prisma.timetablePeriod.delete({ where: { id: e.id } });
  }
  for (const [i, x] of list.entries()) {
    const data = { position: i + 1, label: x.label, startTime: x.startTime, endTime: x.endTime, isBreak: x.isBreak };
    if (!x.id) {
      await prisma.timetablePeriod.create({ data: { courseId, ...data } });
      continue;
    }
    const old = byId.get(x.id);
    await prisma.timetablePeriod.update({ where: { id: x.id }, data });
    if (old.startTime !== x.startTime || old.endTime !== x.endTime) {
      // The entries follow the period's new times and their upcoming lectures are regenerated.
      for (const slot of old.slots) await clearFutureLectures(slot.id);
      await prisma.timetableSlot.updateMany({ where: { periodId: x.id }, data: { startTime: x.startTime, endTime: x.endTime } });
    }
  }
  await refreshLectures({ force: true });
  res.json({ periods: (await prisma.timetablePeriod.findMany({ where: { courseId }, orderBy: { position: 'asc' } })).map(periodRow) });
}));

// Start a course from another course's structure (only when it has none yet).
router.post('/structure/:courseId/copy', admin, guard(async (req, res) => {
  const courseId = idOf(req, 'courseId');
  const fromId = Number(req.body?.fromCourseId);
  if (!courseId || !fromId || courseId === fromId) return fail(res, 'Choose another course to copy from.');
  if (await prisma.timetablePeriod.count({ where: { courseId } })) return fail(res, 'This course already has a structure. Edit it instead.', 409);
  const src = await prisma.timetablePeriod.findMany({ where: { courseId: fromId }, orderBy: { position: 'asc' } });
  if (!src.length) return fail(res, 'The other course has no structure to copy.');
  await prisma.timetablePeriod.createMany({ data: src.map((x) => ({ courseId, position: x.position, label: x.label, startTime: x.startTime, endTime: x.endTime, isBreak: x.isBreak })) });
  res.json({ copied: src.length });
}));

export default router;
