/**
 * The numbers behind uploads and XP, in one place.
 *
 * Where it fits: pages -> api client -> server. The server has its own copy and is the one that actually
 * enforces the rules. The client only shows them. Imported by the Upload, ResourceDetail and Leaderboard
 * pages and by AuthLayout, and also exposed as api.rules in client.ts.
 */
// Gamification + upload rules. The server MUST enforce every one of these;
// the client only reads them to explain the system to students.
// Fields:
// - allowedExt: file types a student may upload.
// - maxBytes / minBytes: 25 MB at most, 10 KB at least (blocks empty or near-empty files).
// - uploadsPerDay: uploads one student may make per day, to stop spam.
// - dailyXpCap: most XP one student can earn per day, so nobody farms points.
// - pairWeeklyCap and verifyThreshold: explained on their own lines below.
// - points: XP paid for each kind of action (a file rated helpful, a file verified, an accepted answer, upvotes).
// "as const" makes every value read-only and keeps the exact literal types (e.g. 'pdf', not just string).
export const RULES = {
  allowedExt: ['pdf', 'docx', 'pptx', 'xlsx', 'png', 'jpg'] as const,
  maxBytes: 25 * 1024 * 1024,
  minBytes: 10 * 1024,
  uploadsPerDay: 5,
  dailyXpCap: 120,
  pairWeeklyCap: 3, // max XP-earning interactions from one voter to one author per 7 days
  verifyThreshold: 3, // distinct downloaders who rate a file helpful
  points: { helpful: 5, verified: 30, accepted: 15, answerUp: 2, questionUp: 1, voiceUp: 1 },
} as const
