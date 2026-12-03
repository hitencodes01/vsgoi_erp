import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';

import { currentSession, getSettings } from '../lib/settings.js';
import { facultyOf, hodScopes } from '../lib/hod.js';

const router = Router();
router.use(requireAuth);

// Course > department structure and settings used by forms and filters on every screen.
router.get('/', async (req, res) => {
  const [courses, session, settings] = await Promise.all([
    prisma.course.findMany({ include: { departments: { orderBy: { code: 'asc' } } }, orderBy: { code: 'asc' } }),
    currentSession(),
    getSettings(),
  ]);
  // A head of department only sees their own course/department in pickers, and their own faculty.
  const scopes = req.user.role === 'TEACHER' ? await hodScopes(req.user.id) : [];
  const shown = scopes.length
    ? courses.filter((c) => scopes.some((s) => s.courseId === c.id)).map((c) => ({ ...c, departments: c.departments.filter((d) => scopes.some((s) => s.courseId === c.id && (s.departmentId === null || s.departmentId === d.id))) }))
    : courses;
  const out = {
    hod: scopes.length ? { scopes } : null,
    session: session ? { id: session.id, name: session.name } : null,
    sections: settings.sections,
    settings,
    courses: shown.map((c) => ({
      id: c.id, code: c.code, name: c.name, semesters: c.semesters, commonSemesters: c.commonSemesters,
      departments: c.departments.map((d) => ({ id: d.id, code: d.code, name: d.name, semesters: d.semesters ?? c.semesters })),
    })),
  };
  if (req.user.role === 'ADMIN' || scopes.length) {
    const [teachers, sessions] = await Promise.all([
      prisma.teacher.findMany({ where: scopes.length ? facultyOf(scopes) : {}, include: { user: { select: { name: true, active: true } } }, orderBy: { employeeCode: 'asc' } }),
      req.user.role === 'ADMIN' ? prisma.session.findMany({ orderBy: { name: 'desc' } }) : [],
    ]);
    out.teachers = teachers.map((t) => ({ id: t.id, name: t.user.name, employeeCode: t.employeeCode, active: t.user.active }));
    if (req.user.role === 'ADMIN') out.sessions = sessions.map((s) => ({ id: s.id, name: s.name, isCurrent: s.isCurrent }));
  }
  res.json(out);
});

export default router;
