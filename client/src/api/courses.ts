/**
 * The fixed list of SMU courses known to the app.
 *
 * Where it fits: pages -> api client -> server. client.ts uses it to check a question's course before
 * sending it, and pages use it to fill course pickers without waiting for the network.
 */
// Course catalogue: code, name, department. Keep in sync with COURSES in server/src/lib/courses.ts
// until courses get their own collection. Used for instant checks; counts come from GET /api/courses.
// Each row is a tuple [code, name, department]. "as const" keeps the exact strings, so TypeScript
// knows every course code, and makes the list read-only.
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
