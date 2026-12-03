import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { fail, guard } from '../lib/http.js';
import { today } from '../lib/dates.js';
import { classLabel } from '../lib/classes.js';
import { currentSession, getSettings } from '../lib/settings.js';
import { facultyOf, hodScopes, studentsOf } from '../lib/hod.js';
import { assignmentInclude, assignmentLabel } from '../lib/scope.js';
import { emptyCounts, groupToMap, rate, sumCounts } from '../lib/stats.js';

// The head-of-department desk: everything about their department (or whole course): students, faculty, workload and gaps.
const router = Router();
router.use(requireAuth, guard(async (req, res, next) => {
  req.hod = req.user.role === 'TEACHER' ? await hodScopes(req.user.id) : [];
  if (!req.hod.length) return fail(res, 'This page is for heads of department.', 403);
  next();
}));

const subjectsOf = (scopes) => ({ OR: scopes.map((s) => ({ courseId: s.courseId, ...(s.departmentId ? { departmentId: s.departmentId } : {}) })) });
const lastOf = (list) => list.sort((a, b) => (a.rate ?? 101) - (b.rate ?? 101));

router.get('/overview', guard(async (req, res) => {
  const [session, settings] = await Promise.all([currentSession(), getSettings()]);
  const sessionId = session?.id ?? -1;
  const threshold = settings.attendanceThreshold;

  const [students, teachers, assignments, subjects] = await Promise.all([
    prisma.student.findMany({ where: { status: 'ACTIVE', ...studentsOf(req.hod) }, include: { user: { select: { name: true } }, course: true, department: true } }),
    prisma.teacher.findMany({ where: facultyOf(req.hod), include: { user: { select: { name: true, active: true } } }, orderBy: { employeeCode: 'asc' } }),
    prisma.assignment.findMany({ where: { sessionId, subject: subjectsOf(req.hod) }, select: { id: true, teacherId: true, subjectId: true, section: true } }),
    prisma.subject.findMany({ where: subjectsOf(req.hod), include: { course: true, department: true } }),
  ]);
  const studentIds = students.map((s) => s.id);
  const assignmentIds = assignments.map((a) => a.id);

  // Attendance of the department's students across every subject they attend this session (common subjects included).
  const [att, held, pending, todays] = await Promise.all([
    prisma.attendance.groupBy({ by: ['studentId', 'status'], where: { studentId: { in: studentIds }, assignment: { sessionId } }, _count: { _all: true } }),
    prisma.lecture.groupBy({ by: ['assignmentId'], where: { assignmentId: { in: assignmentIds }, suspended: false, date: { lt: today() } }, _count: { _all: true } }),
    prisma.lecture.groupBy({ by: ['assignmentId'], where: { assignmentId: { in: assignmentIds }, suspended: false, date: { lte: today() }, attendance: { none: {} } }, _count: { _all: true } }),
    prisma.lecture.findMany({ where: { assignmentId: { in: assignmentIds }, date: today() }, select: { suspended: true } }),
  ]);
  const byStudent = groupToMap(att, 'studentId');
  const rows = students.map((s) => ({ s, rate: rate(byStudent.get(s.id) ?? emptyCounts()) }));

  // By semester
  const sems = new Map();
  for (const { s } of rows) {
    const e = sems.get(s.semester) ?? { semester: s.semester, students: 0, counts: [] };
    e.students += 1;
    e.counts.push(byStudent.get(s.id) ?? emptyCounts());
    sems.set(s.semester, e);
  }
  const bySemester = [...sems.values()].sort((a, b) => a.semester - b.semester).map((e) => ({ label: `Sem ${e.semester}`, students: e.students, rate: rate(sumCounts(e.counts)) }));

  const low = lastOf(rows.filter((r) => r.rate !== null && r.rate < threshold));

  // Faculty workload: classes taught, lectures held, lectures still waiting for attendance, and class attendance.
  const asgByTeacher = new Map();
  for (const a of assignments) asgByTeacher.set(a.teacherId, [...(asgByTeacher.get(a.teacherId) ?? []), a.id]);
  const heldMap = new Map(held.map((h) => [h.assignmentId, h._count._all]));
  const pendingMap = new Map(pending.map((h) => [h.assignmentId, h._count._all]));
  const attOfClasses = groupToMap(await prisma.attendance.groupBy({ by: ['assignmentId', 'status'], where: { assignmentId: { in: assignmentIds } }, _count: { _all: true } }), 'assignmentId');
  const faculty = teachers.map((t) => {
    const ids = asgByTeacher.get(t.id) ?? [];
    return {
      id: t.id, name: t.user.name, employeeCode: t.employeeCode, active: t.user.active, hod: t.isHod,
      classes: ids.length, held: ids.reduce((n, id) => n + (heldMap.get(id) ?? 0), 0), pending: ids.reduce((n, id) => n + (pendingMap.get(id) ?? 0), 0),
      rate: rate(sumCounts(ids.map((id) => attOfClasses.get(id) ?? emptyCounts()))),
    };
  });

  // Subjects that have students but no faculty yet: the gaps this desk exists to close.
  const groups = new Map();
  for (const s of students) groups.set(`${s.courseId}|${s.departmentId}|${s.semester}|${s.section}`, { courseId: s.courseId, departmentId: s.departmentId, semester: s.semester, section: s.section });
  const have = new Set(assignments.map((a) => `${a.subjectId}|${a.section}`));
  const unassigned = [];
  for (const sub of subjects) {
    for (const g of groups.values()) {
      if (g.courseId === sub.courseId && g.semester === sub.semester && (sub.departmentId === null || sub.departmentId === g.departmentId) && !have.has(`${sub.id}|${g.section}`)) {
        unassigned.push({ key: `${sub.id}|${g.section}`, code: sub.code, subject: sub.name, class: classLabel({ course: sub.course, department: sub.department, semester: sub.semester, section: g.section }) });
      }
    }
  }

  res.json({
    scope: req.hod.map((h) => h.label).join(', '), session: session?.name ?? null, threshold,
    kpis: {
      students: students.length, faculty: teachers.length, rate: rate(sumCounts([...byStudent.values()])), low: low.length,
      unassigned: unassigned.length, pendingMarking: [...pendingMap.values()].reduce((a, b) => a + b, 0),
      lecturesToday: todays.filter((l) => !l.suspended).length, suspendedToday: todays.filter((l) => l.suspended).length,
    },
    bySemester,
    lowStudents: low.slice(0, 10).map((r) => ({ id: r.s.id, name: r.s.user.name, enrollmentNo: r.s.enrollmentNo, class: classLabel({ course: r.s.course, department: r.s.department, semester: r.s.semester, section: r.s.section }), rate: r.rate })),
    faculty,
    unassigned: unassigned.slice(0, 40),
  });
}));

// Students of the department, with their attendance this session.
router.get('/students', guard(async (req, res) => {
  const session = await currentSession();
  const semester = Number(req.query.semester) || null;
  const section = /^[A-Z]$/.test(req.query.section ?? '') ? req.query.section : null;
  const students = await prisma.student.findMany({
    where: { status: 'ACTIVE', ...studentsOf(req.hod), ...(semester ? { semester } : {}), ...(section ? { section } : {}) },
    include: { user: { select: { name: true, phone: true } }, course: true, department: true },
    orderBy: [{ semester: 'asc' }, { section: 'asc' }, { enrollmentNo: 'asc' }], take: 1500,
  });
  const att = await prisma.attendance.groupBy({ by: ['studentId', 'status'], where: { studentId: { in: students.map((s) => s.id) }, assignment: { sessionId: session?.id ?? -1 } }, _count: { _all: true } });
  const counts = groupToMap(att, 'studentId');
  const { attendanceThreshold: threshold } = await getSettings();
  res.json({
    threshold,
    rows: students.map((s) => {
      const r = rate(counts.get(s.id) ?? emptyCounts());
      return { id: s.id, enrollmentNo: s.enrollmentNo, name: s.user.name, contact: s.user.phone ?? '', semester: s.semester, section: s.section, class: classLabel({ course: s.course, department: s.department, semester: s.semester, section: s.section }), rate: r, low: r !== null && r < threshold };
    }),
  });
}));

// Faculty of the department with the subjects they teach this session.
router.get('/faculty', guard(async (req, res) => {
  const session = await currentSession();
  const teachers = await prisma.teacher.findMany({
    where: facultyOf(req.hod),
    include: {
      user: { select: { name: true, email: true, phone: true, active: true } },
      assignments: { where: { sessionId: session?.id ?? -1 }, include: assignmentInclude },
    },
    orderBy: { employeeCode: 'asc' },
  });
  res.json({
    rows: teachers.map((t) => ({
      id: t.id, employeeCode: t.employeeCode, name: t.user.name, email: t.user.email, contact: t.user.phone ?? '', active: t.user.active, hod: t.isHod,
      subjects: t.assignments.map((a) => assignmentLabel(a)),
    })),
  });
}));

export default router;
