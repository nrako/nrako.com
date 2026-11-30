/**
 * The day a date names, as `YYYY-MM-DD`: the one it is written with, whatever
 * the timezone of the machine that builds. A frontmatter's date is a day, and
 * a commit's is taken at the offset it was made with (`2026-12-01T00:30+01:00`
 * is December 1). A `Date` has no offset of its own: its day is UTC's.
 */
export function dayOf(date: Date | string): string {
  if (typeof date === 'string') {
    const written = /^\d{4}-\d{2}-\d{2}/.exec(date)
    if (written) return written[0]
  }
  return new Date(date).toISOString().slice(0, 10)
}

/** A day in words, e.g. "November 30, 2026" */
export function formatDay(date: Date | string, language = 'en'): string {
  return new Date(`${dayOf(date)}T00:00:00Z`).toLocaleDateString(language, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
}
