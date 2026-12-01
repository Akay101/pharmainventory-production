// Terms and conditions on bill PDFs: limits and the sample points.
// KEEP IN SYNC with backend-node/utils/billTerms.js
export const TERMS_LIMITS = { points: 8, pointChars: 160, totalChars: 600 };

export const tidyPoint = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
export const wordCount = (points) => points.reduce((n, p) => n + tidyPoint(p).split(" ").filter(Boolean).length, 0);
export const charCount = (points) => points.reduce((n, p) => n + tidyPoint(p).length, 0);

// The first problem with a list of points, or null
export function termsProblem(points) {
  const clean = points.map(tidyPoint).filter(Boolean);
  if (clean.length > TERMS_LIMITS.points) return `At most ${TERMS_LIMITS.points} points`;
  const long = clean.findIndex((p) => p.length > TERMS_LIMITS.pointChars);
  if (long >= 0) return `Point ${long + 1} is too long (at most ${TERMS_LIMITS.pointChars} characters)`;
  if (charCount(clean) > TERMS_LIMITS.totalChars) return `At most ${TERMS_LIMITS.totalChars} characters in all`;
  return null;
}
