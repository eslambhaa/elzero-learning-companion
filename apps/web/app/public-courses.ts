export const mainCourseNames = [
  'HTML',
  'CSS',
  'JavaScript',
  'Reactjs',
] as const;
export const extraCourseNames = [
  'Command Line',
  'Jest',
  'TypeScript',
  'SASS',
] as const;

export function orderedCourses<T extends { titleEn: string }>(
  courses: T[],
  names: readonly string[],
): T[] {
  return names.map((name) => {
    const course = courses.find((item) => item.titleEn === name);
    if (!course) throw new Error(`Missing public course: ${name}`);
    return course;
  });
}
