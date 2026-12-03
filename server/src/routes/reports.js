import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { classLabel, studentWhere } from '../lib/classes.js';
import { fail, guard } from '../lib/http.js';
import { iso } from '../lib/dates.js';
import { currentSession, getSettings } from '../lib/settings.js';
import { assignmentInclude, assignmentLabel, scopeOf } from '../lib/scope.js';
import { coordinatedClasses } from '../lib/coordinator.js';
import { hodScopes, inScope, studentsOf } from '../lib/hod.js';
import { emptyCounts, groupToMap, rate, sumCounts } from '../lib/stats.js';

// Student reports: attendance and marks, for a whole class at a glance or for one student in detail.
//   admin        any class and any student
//   HOD          every class and student of their department (or course)
//   faculty      the students of each subject they teach (only that subject's numbers), and every subject for classes they coordinate
//   student      their own report
const router = Router();
router.use(requireAuth);

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

// All subjects (with faculty) that a class studies this session: its own department's plus the common ones.
const classAssignments = (session, c) => prisma.assignment.findMany({
  where: {
    sessionId: session?.id ?? -1, section: c.section,
    subject: { courseId: c.courseId, semester: c.semester, ...(c.departmentId ? { OR: [{ departmentId: c.departmentId }, { departmentId: null }] } : { departmentId: null }) },
  },
  include: assignmentInclude, orderBy: { subject: { code: 'asc' } },
});

// What the signed-in user may open: "a:<assignment>" = one subject and section, "c:<course>:<dept>:<semester>:<section>" = a whole class.
// Every class that has students, for the admin (where = {}) or a head of department (where = their scope).
async function classOptions(where) {
  const [groups, courses, departments] = await Promise.all([
    prisma.student.groupBy({ by: ['courseId', 'departmentId', 'semester', 'section'], where: { status: 'ACTIVE', ...where }, _count: { _all: true } }),
    prisma.course.findMany(),
    prisma.department.findMany(),
  ]);
  const c = new Map(courses.map((x) => [x.id, x]));
  const d = new Map(departments.map((x) => [x.id, x]));
  return groups
    .map((g) => ({ key: `c:${g.courseId}:${g.departmentId ?? 0}:${g.semester}:${g.section}`, label: classLabel({ course: c.get(g.courseId), department: d.get(g.departmentId), semester: g.semester, section: g.section }) }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
}

async function optionsFor(user) {
  if (user.role === 'ADMIN') return classOptions({});
  if (user.role !== 'TEACHER') return [];
  const [{ assignments }, coordinated, scopes] = await Promise.all([scopeOf(user), coordinatedClasses(user.id), hodScopes(user.id)]);
  const mine = scopes.length ? (await classOptions(studentsOf(scopes))).map((o) => ({ ...o, label: `${o.label} · all subjects (HOD)` })) : [];
  const seen = new Set(mine.map((o) => o.key));
  return [
    ...mine,
    ...coordinated.filter((c) => !seen.has(`c:${c.courseId}:${c.departmentId ?? 0}:${c.semester}:${c.section}`)).map((c) => ({ key: `c:${c.courseId}:${c.departmentId ?? 0}:${c.semester}:${c.section}`, label: `${classLabel({ course: c.course, department: c.department, semester: c.semester, section: c.section })} · all subjects (coordinator)` })),
    ...assignments.map((a) => ({ key: `a:${a.id}`, label: assignmentLabel(a) })),
  ];
}

async function scopeFor(user, key) {
  const opt = (await optionsFor(user)).find((o) => o.key === key);
  if (!opt) return null;
  if (key.startsWith('a:')) {
    const a = await prisma.assignment.findUnique({ where: { id: Number(key.slice(2)) }, include: assignmentInclude });
    return { ...opt, where: studentWhere(a.subject, a.section), ids: [a.id] };
  }
  const [courseId, dept, semester, section] = key.slice(2).split(':');
  const c = { courseId: Number(courseId), departmentId: Number(dept) || null, semester: Number(semester), section };
  const ids = (await classAssignments(await currentSession(), c)).map((a) => a.id);
  return { ...opt, ids, where: { courseId: c.courseId, ...(c.departmentId ? { departmentId: c.departmentId } : {}), semester: c.semester, section: c.section, status: 'ACTIVE' } };
}

router.get('/options', guard(async (req, res) => {
  if (req.user.role === 'STUDENT') return fail(res, 'Students open their own report.', 403);
  res.json({ options: await optionsFor(req.user) });
}));

// ---------- one class: every student with attendance and marks ----------
router.get('/class', guard(async (req, res) => {
  if (req.user.role === 'STUDENT') return fail(res, 'Students open their own report.', 403);
  const scope = await scopeFor(req.user, String(req.query.scope ?? ''));
  if (!scope) return fail(res, 'Choose a class from the list.', 403);
  const { attendanceThreshold: threshold } = await getSettings();

  const students = await prisma.student.findMany({ where: scope.where, include: { user: { select: { name: true } } }, orderBy: { enrollmentNo: 'asc' } });
  const studentIds = students.map((s) => s.id);
  const [att, marks] = await Promise.all([
    prisma.attendance.groupBy({ by: ['studentId', 'status'], where: { assignmentId: { in: scope.ids }, studentId: { in: studentIds } }, _count: { _all: true } }),
    prisma.mark.findMany({ where: { studentId: { in: studentIds }, exam: { assignmentId: { in: scope.ids } } }, select: { studentId: true, score: true, exam: { select: { maxMarks: true } } } }),
  ]);
  const counts = groupToMap(att, 'studentId');
  const exam = new Map();
  for (const m of marks) {
    const e = exam.get(m.studentId) ?? { got: 0, max: 0 };
    e.got += m.score;
    e.max += m.exam.maxMarks;
    exam.set(m.studentId, e);
  }

  const rows = students.map((s) => {
    const c = counts.get(s.id) ?? emptyCounts();
    const r = rate(c);
    const e = exam.get(s.id);
    return { studentId: s.id, enrollmentNo: s.enrollmentNo, name: s.user.name, present: c.PRESENT, absent: c.ABSENT, late: c.LATE, excused: c.EXCUSED, rate: r, low: r !== null && r < threshold, examPercent: e ? pct(e.got, e.max) : null };
  });
  const all = sumCounts([...counts.values()]);
  const graded = rows.filter((r) => r.examPercent !== null);
  res.json({
    label: scope.label, threshold, rows,
    summary: {
      students: rows.length, rate: rate(all), low: rows.filter((r) => r.low).length,
      examPercent: graded.length ? Math.round((graded.reduce((x, r) => x + r.examPercent, 0) / graded.length) * 10) / 10 : null,
    },
  });
}));

// ---------- one student in detail ("me" for a student's own report) ----------
router.get('/student/:id', guard(async (req, res) => {
  const include = { user: { select: { name: true, phone: true } }, course: true, department: true };
  let student;
  if (req.params.id === 'me') {
    if (req.user.role !== 'STUDENT') return fail(res, 'Only students have a personal report.', 403);
    student = await prisma.student.findUnique({ where: { userId: req.user.id }, include });
  } else {
    if (req.user.role === 'STUDENT') return fail(res, 'You can only see your own report.', 403);
    const id = Number(req.params.id);
    student = Number.isInteger(id) && id > 0 ? await prisma.student.findUnique({ where: { id }, include }) : null;
  }
  if (!student) return fail(res, 'Student not found.', 404);

  const [session, settings] = await Promise.all([currentSession(), getSettings()]);
  const cls = { courseId: student.courseId, departmentId: student.departmentId, semester: student.semester, section: student.section };
  const all = await classAssignments(session, cls);
  let visible = all;
  if (req.user.role === 'TEACHER') {
    const heads = inScope(await hodScopes(req.user.id), cls);
    const coordinates = heads || (await coordinatedClasses(req.user.id)).some((c) => c.courseId === cls.courseId && c.departmentId === cls.departmentId && c.semester === cls.semester && c.section === cls.section);
    if (!coordinates) {
      const teacher = await prisma.teacher.findUnique({ where: { userId: req.user.id }, select: { id: true } });
      visible = all.filter((a) => a.teacherId === teacher?.id);
      if (!visible.length) return fail(res, 'This student is not in a class you teach.', 403);
    }
  }
  const ids = visible.map((a) => a.id);

  const [att, records, marks] = await Promise.all([
    prisma.attendance.groupBy({ by: ['assignmentId', 'status'], where: { studentId: student.id, assignmentId: { in: ids } }, _count: { _all: true } }),
    prisma.attendance.findMany({ where: { studentId: student.id, assignmentId: { in: ids } }, select: { date: true, status: true, assignmentId: true }, orderBy: [{ date: 'desc' }, { id: 'desc' }] }),
    prisma.mark.findMany({ where: { studentId: student.id, exam: { assignmentId: { in: ids } } }, include: { exam: { include: { assignment: { include: { subject: true } } } } }, orderBy: { exam: { id: 'desc' } } }),
  ]);
  const byAssignment = groupToMap(att, 'assignmentId');
  const overall = sumCounts([...byAssignment.values()]);
  const code = new Map(visible.map((a) => [a.id, a.subject.code]));

  const months = new Map();
  for (const r of records) {
    const k = iso(r.date).slice(0, 7);
    const c = months.get(k) ?? emptyCounts();
    c[r.status] += 1;
    months.set(k, c);
  }

  res.json({
    threshold: settings.attendanceThreshold, passPercent: settings.passPercent,
    note: visible.length < all.length ? 'Showing only the subjects you teach.' : '',
    student: {
      id: student.id, name: student.user.name, enrollmentNo: student.enrollmentNo, phone: req.user.role === 'STUDENT' ? '' : student.user.phone ?? '',
      classLabel: classLabel({ course: student.course, department: student.department, semester: student.semester, section: student.section }),
    },
    overall: { rate: rate(overall), present: overall.PRESENT, late: overall.LATE, absent: overall.ABSENT, excused: overall.EXCUSED },
    subjects: visible.map((a) => {
      const c = byAssignment.get(a.id) ?? emptyCounts();
      const r = rate(c);
      return { code: a.subject.code, title: a.subject.name, faculty: a.teacher.user.name, rate: r, attended: c.PRESENT + c.LATE, total: c.PRESENT + c.LATE + c.ABSENT, low: r !== null && r < settings.attendanceThreshold };
    }),
    monthly: [...months.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-6).map(([month, c]) => ({ month, rate: rate(c) })),
    recent: records.filter((r) => r.status === 'ABSENT' || r.status === 'LATE').slice(0, 15).map((r) => ({ date: iso(r.date), subject: code.get(r.assignmentId), status: r.status })),
    exams: marks.map((m) => ({ subject: m.exam.assignment.subject.code, exam: m.exam.name, date: m.exam.date ? iso(m.exam.date) : '', score: m.score, max: m.exam.maxMarks, percent: pct(m.score, m.exam.maxMarks), pass: pct(m.score, m.exam.maxMarks) >= settings.passPercent })),
  });
}));

export default router;
