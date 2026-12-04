import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { addDays, iso, parseDate, today } from '../lib/dates.js';
import { fail, guard, idOf } from '../lib/http.js';
import { scopeOf } from '../lib/scope.js';
import { refreshLectures } from '../lib/timetable.js';

// Holidays and breaks (one day or a whole range, such as a two-week vacation).
// Everyone can read them; only the admin changes them. Lectures follow automatically (lib/timetable.js).
const router = Router();
router.use(requireAuth);

const row = (h) => ({
  id: h.id, title: h.title, startDate: iso(h.startDate), endDate: iso(h.endDate), days: Math.round((h.endDate - h.startDate) / 86400000) + 1,
  courseId: h.courseId ?? '', course: h.course?.code ?? 'All courses',
});

// Which courses' holidays a person needs to see: students their own course, faculty the courses they teach or belong to, admin all.
async function visibleCourses(user) {
  if (user.role === 'ADMIN') return null;
  if (user.role === 'STUDENT') {
    const s = await prisma.student.findUnique({ where: { userId: user.id }, select: { courseId: true } });
    return s ? [s.courseId] : [];
  }
  const { assignments } = await scopeOf(user);
  const ids = new Set(assignments.map((a) => a.subject.courseId));
  const t = await prisma.teacher.findUnique({ where: { userId: user.id }, select: { courseId: true } });
  if (t?.courseId) ids.add(t.courseId);
  return [...ids];
}

router.get('/', guard(async (req, res) => {
  const upcoming = req.query.upcoming === '1';
  const ids = await visibleCourses(req.user);
  const rows = await prisma.holiday.findMany({
    where: { ...(upcoming ? { endDate: { gte: today() } } : {}), ...(ids ? { OR: [{ courseId: null }, { courseId: { in: ids } }] } : {}) },
    include: { course: { select: { code: true } } },
    orderBy: { startDate: upcoming ? 'asc' : 'desc' }, take: 300,
  });
  res.json({ rows: rows.map(row) });
}));

const schema = z.object({
  title: z.string().trim().min(2, 'Enter the holiday name, like Diwali break.').max(100, 'The name is too long.'),
  startDate: z.string(),
  endDate: z.string(),
  courseId: z.number().int().nullable().optional(),
});

async function input(req, res) {
  const p = schema.safeParse(req.body);
  if (!p.success) return void fail(res, p.error.issues[0].message);
  const startDate = parseDate(p.data.startDate);
  const endDate = parseDate(p.data.endDate);
  if (!startDate || !endDate) return void fail(res, 'Enter valid dates.');
  if (endDate < startDate) return void fail(res, 'The last day cannot be before the first day.');
  if (endDate > addDays(startDate, 120)) return void fail(res, 'A holiday can be at most 120 days long.');
  if (p.data.courseId && !(await prisma.course.findUnique({ where: { id: p.data.courseId }, select: { id: true } }))) return void fail(res, 'Choose a valid course.');
  return { title: p.data.title, startDate, endDate, courseId: p.data.courseId || null };
}

const admin = requireRole('ADMIN');

router.post('/', admin, guard(async (req, res) => {
  const b = await input(req, res);
  if (!b) return;
  const h = await prisma.holiday.create({ data: b });
  res.status(201).json({ id: h.id, sync: await refreshLectures({ force: true }) });
}));

router.put('/:id', admin, guard(async (req, res) => {
  const id = idOf(req);
  if (!id || !(await prisma.holiday.findUnique({ where: { id }, select: { id: true } }))) return fail(res, 'Holiday not found.', 404);
  const b = await input(req, res);
  if (!b) return;
  await prisma.holiday.update({ where: { id }, data: b });
  res.json({ saved: true, sync: await refreshLectures({ force: true }) });
}));

router.delete('/:id', admin, guard(async (req, res) => {
  const id = idOf(req);
  if (!id || !(await prisma.holiday.findUnique({ where: { id }, select: { id: true } }))) return fail(res, 'Holiday not found.', 404);
  await prisma.holiday.delete({ where: { id } });
  res.json({ deleted: true, sync: await refreshLectures({ force: true }) });
}));

export default router;
