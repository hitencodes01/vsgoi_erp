import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { DAY_NAMES } from '../lib/dates.js';
import { classLabel, resolveClass, sameClass } from '../lib/classes.js';
import { fail, guard, idOf } from '../lib/http.js';
import { currentSession, getSettings } from '../lib/settings.js';
import { assignmentInclude, scopeOf } from '../lib/scope.js';
import { classOf, clearFutureLectures, refreshLectures } from '../lib/timetable.js';

// The weekly timetable. Admin builds it once per section; lectures are then generated from it (lib/timetable.js).
const router = Router();
router.use(requireAuth);

const slotRow = (s) => ({
  id: s.id, assignmentId: s.assignmentId, weekday: s.weekday, startTime: s.startTime, endTime: s.endTime, room: s.room ?? '',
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

// ---------- admin: the timetable of one section ----------
const admin = requireRole('ADMIN');

router.get('/class', admin, guard(async (req, res) => {
  const c = { courseId: Number(req.query.courseId), departmentId: req.query.departmentId ? Number(req.query.departmentId) : null, semester: Number(req.query.semester) };
  const section = String(req.query.section ?? '');
  const cls = await resolveClass(c, { common: true });
  if (cls.error) return fail(res, cls.error);
  const session = await currentSession();
  if (!session) return fail(res, 'Create an academic session first.');
  const deptId = cls.department?.id ?? null;
  const assignments = await prisma.assignment.findMany({
    where: { sessionId: session.id, section, subject: { courseId: c.courseId, semester: c.semester, ...(deptId ? { OR: [{ departmentId: deptId }, { departmentId: null }] } : { departmentId: null }) } },
    include: assignmentInclude, orderBy: { subject: { code: 'asc' } },
  });
  const [slots, settings] = await Promise.all([
    prisma.timetableSlot.findMany({ where: { assignmentId: { in: assignments.map((a) => a.id) } }, include: slotInclude, orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }] }),
    getSettings(),
  ]);
  res.json({
    days: settings.workingDays,
    assignments: assignments.map((a) => ({ id: a.id, label: `${a.subject.code} · ${a.subject.name} (${a.teacher.user.name})` })),
    slots: slots.map(slotRow),
  });
}));

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:30.');
const slotSchema = z.object({
  assignmentId: z.number({ invalid_type_error: 'Choose a subject.', required_error: 'Choose a subject.' }).int(),
  weekday: z.number({ invalid_type_error: 'Choose a day.', required_error: 'Choose a day.' }).int().min(1, 'Choose a day.').max(7, 'Choose a day.'),
  startTime: time,
  endTime: time,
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
  const b = { ...p.data, room: p.data.room || null };
  if (b.endTime <= b.startTime) return void fail(res, 'End time must be after the start time.');
  const assignment = await prisma.assignment.findUnique({ where: { id: b.assignmentId }, include: { subject: true } });
  if (!assignment) return void fail(res, 'Choose a valid subject.');
  const { workingDays } = await getSettings();
  if (!workingDays.includes(b.weekday)) return void fail(res, `${DAY_NAMES[b.weekday - 1]} is not a working day. Change working days in Session & settings.`);
  const problem = await clash({ assignment, ...b, ignoreId });
  if (problem) return void fail(res, problem, 409);
  return b;
}

router.post('/', admin, guard(async (req, res) => {
  const b = await validated(req, res);
  if (!b) return;
  const s = await prisma.timetableSlot.create({ data: b });
  await refreshLectures({ force: true });
  res.status(201).json({ id: s.id });
}));

async function slotFor(req, res) {
  const id = idOf(req);
  const s = id && (await prisma.timetableSlot.findUnique({ where: { id } }));
  if (!s) return void fail(res, 'That timetable entry was not found.', 404);
  return s;
}

router.put('/:id', admin, guard(async (req, res) => {
  const s = await slotFor(req, res);
  if (!s) return;
  if (req.body?.assignmentId !== s.assignmentId) return fail(res, 'The subject of a timetable entry cannot change. Delete it and add a new one.');
  const b = await validated(req, res, s.id);
  if (!b) return;
  // Lectures not yet held are regenerated from the new slot; held ones stay as they were.
  await clearFutureLectures(s.id);
  await prisma.timetableSlot.update({ where: { id: s.id }, data: { weekday: b.weekday, startTime: b.startTime, endTime: b.endTime, room: b.room } });
  await refreshLectures({ force: true });
  res.json({ saved: true });
}));

router.delete('/:id', admin, guard(async (req, res) => {
  const s = await slotFor(req, res);
  if (!s) return;
  await clearFutureLectures(s.id);
  await prisma.timetableSlot.delete({ where: { id: s.id } });
  res.json({ deleted: true });
}));

export default router;
