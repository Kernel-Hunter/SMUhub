/**
 * The numbers behind uploads and XP (experience points), in one place.
 *
 * Where it fits: pages -> api client -> server. The server has its own copy and is the one that really
 * enforces the rules. The client only shows them to students. Imported by the Upload, ResourceDetail and
 * Leaderboard pages and by AuthLayout, and also exposed as api.rules in client.ts.
 */
// Gamification and upload rules. The server MUST enforce every one of them;
// the client only reads them to explain the system to students.
// "as const" makes every value read-only and keeps the exact values as types (e.g. 'pdf', not just string).
export const RULES = {
  // File types a student may upload.
  allowedExt: ['pdf', 'docx', 'pptx', 'xlsx', 'png', 'jpg'] as const,
  // Biggest allowed file: 25 MB (25 x 1024 x 1024 bytes).
  maxBytes: 25 * 1024 * 1024,
  // Smallest allowed file: 10 KB. Blocks empty or almost empty files.
  minBytes: 10 * 1024,
  // Uploads one student may make per day, to stop spam.
  uploadsPerDay: 5,
  // Most XP one student can earn in one day, so nobody can farm points.
  dailyXpCap: 120,
  // Most XP-earning actions from one voter to one author per 7 days, so two friends cannot boost each other.
  pairWeeklyCap: 3,
  // How many different downloaders must rate a file helpful before it gets the "verified" badge.
  verifyThreshold: 3,
  // XP paid for each kind of action: a file rated helpful, a file verified, an accepted answer,
  // and an upvote on an answer, a question or a Campus Voice post.
  points: { helpful: 5, verified: 30, accepted: 15, answerUp: 2, questionUp: 1, voiceUp: 1 },
} as const
