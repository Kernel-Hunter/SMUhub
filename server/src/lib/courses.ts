/**
 * lib/courses.ts: the fixed list of SMU courses that SMUhub knows about.
 *
 * Where it fits: models/User.ts checks a student's followed courses with isCourseCode, routes/questions.ts checks
 * the course of a new question, and routes/courses.ts lists the catalogue. Nothing here touches the database.
 */
// Course catalogue: code, name, department. Keep in sync with COURSES in client/src/api/courses.ts
// until courses get their own collection.
// "as const" makes TypeScript treat every entry as a fixed, read-only tuple of exact strings.
export const COURSES = [
  ['CS101', 'Introduction to Programming', 'Computer Science'],
  ['CS201', 'Data Structures', 'Computer Science'],
  ['CS224', 'Database Systems', 'Computer Science'],
  ['CS301', 'Algorithms & Complexity', 'Computer Science'],
  ['CS324', 'Web Application Development', 'Computer Science'],
  ['MATH101', 'Calculus I', 'Mathematics'],
  ['MATH205', 'Linear Algebra', 'Mathematics'],
  ['MATH210', 'Probability & Statistics', 'Mathematics'],
  ['PHY110', 'Mechanics', 'Physics'],
  ['EE220', 'Digital Logic Design', 'Engineering'],
  ['ENG101', 'Academic Writing', 'Languages'],
  ['ECO101', 'Microeconomics', 'Business'],
  ['ACC110', 'Financial Accounting', 'Business'],
  ['MKT201', 'Marketing Principles', 'Business'],
  ['LAW105', 'Introduction to Law', 'Law'],
] as const

// Course codes a question, file or event can belong to.
// Takes only the first element (the code) of each entry.
export const COURSE_CODES = COURSES.map(([code]) => code)

/** True when the text is one of the known course codes. Used to validate user input. */
export const isCourseCode = (code: string) => (COURSE_CODES as readonly string[]).includes(code)
