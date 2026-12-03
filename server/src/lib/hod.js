import { prisma } from './prisma.js';

// A head of department (HOD) is a faculty member with isHod set. Their scope is their home department, or the whole course
// when no department is set (BBA, BCA, MBA and other courses without departments). Common first-year subjects belong to
// no department, so only a course-wide HOD, or the admin, manages them.
export async function hodScopes(userId) {
  const t = await prisma.teacher.findUnique({
    where: { userId },
    select: { id: true, isHod: true, courseId: true, departmentId: true, course: { select: { code: true } }, department: { select: { code: true } } },
  });
  if (!t?.isHod || !t.courseId) return [];
  return [{ teacherId: t.id, courseId: t.courseId, departmentId: t.departmentId, label: t.department ? `${t.course.code} ${t.department.code}` : t.course.code }];
}

export const isHod = async (user) => user.role === 'TEACHER' && (await hodScopes(user.id)).length > 0;

// Is a class ({ courseId, departmentId }) inside the HOD's scope?
export const inScope = (scopes, c) => scopes.some((s) => s.courseId === c.courseId && (s.departmentId === null || s.departmentId === c.departmentId));

// Prisma filters for "students of my scope" and "faculty of my scope".
export const studentsOf = (scopes) => ({ OR: scopes.map((s) => ({ courseId: s.courseId, ...(s.departmentId ? { departmentId: s.departmentId } : {}) })) });
export const facultyOf = (scopes) => ({ OR: scopes.map((s) => ({ courseId: s.courseId, ...(s.departmentId ? { departmentId: s.departmentId } : {}) })) });

// A faculty row ({ courseId, departmentId } = home) inside the scope?
export const facultyInScope = (scopes, t) => scopes.some((s) => t.courseId === s.courseId && (s.departmentId === null || t.departmentId === s.departmentId));
