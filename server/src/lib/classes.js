import { prisma } from './prisma.js';

export const yearOf = (semester) => Math.ceil(semester / 2);

// A "class" = course + optional department + semester (+ section for a student group).
// A subject with no department in a course that has departments is common to all of them.
export const classLabel = ({ course, department, semester, section }) =>
  `${course.code}${department ? ` ${department.code}` : course._count?.departments ? ' (all depts)' : ''} · Sem ${semester}${section ? ` · Sec ${section}` : ''}`;

export const maxSemester = (course, department) => department?.semesters ?? course.semesters;

// The one rule that separates courses: if a course has departments, a department is required; otherwise none is allowed.
// Subjects pass { common: true }: they may leave the department empty during the course's common opening semesters (Course.commonSemesters).
export async function resolveClass({ courseId, departmentId, semester }, { common = false } = {}) {
  const course = courseId ? await prisma.course.findUnique({ where: { id: courseId }, include: { departments: true } }) : null;
  if (!course) return { error: 'Choose a valid course.' };
  let department = null;
  if (course.departments.length) {
    department = course.departments.find((d) => d.id === departmentId) ?? null;
    if (!department && !(common && !departmentId)) return { error: `Choose a department for ${course.code}.` };
    if (!department && semester > course.commonSemesters) {
      return { error: course.commonSemesters ? `Only the first ${course.commonSemesters} semesters can be common to all departments. Choose a department for Semester ${semester}.` : `Choose a department for ${course.code}.` };
    }
  } else if (departmentId) {
    return { error: `${course.code} has no departments.` };
  }
  const max = maxSemester(course, department);
  if (!Number.isInteger(semester) || semester < 1 || semester > max) {
    return { error: `Semester must be 1 to ${max} for ${department?.code ?? course.code}.` };
  }
  return { course, department, max };
}

// Students who attend a subject's lectures for one section. A subject with no department is common: every department's students attend.
export const studentWhere = (subject, section) => ({
  courseId: subject.courseId,
  ...(subject.departmentId ? { departmentId: subject.departmentId } : {}),
  semester: subject.semester,
  status: 'ACTIVE',
  ...(section ? { section } : {}),
});

// Two classes share students when course, semester and section match and their departments match,
// or either one is common (no department). Used to find clashes between lectures, exams and timetable slots.
export const sameClass = (a, b) =>
  a.courseId === b.courseId && a.semester === b.semester && a.section === b.section
  && (a.departmentId === b.departmentId || a.departmentId === null || b.departmentId === null);
