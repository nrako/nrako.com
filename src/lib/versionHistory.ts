import { formatDay } from './days.ts'
import type { CommitInfo } from './gitVersioning.ts'
import { latestVersion } from './permalinks.ts'

export interface VersionEntry {
  version: CommitInfo
  /** What its commit did to the post, or `draft` when it has none */
  kind: 'created' | 'edited' | 'draft'
  /** Whether it is the latest committed version */
  latest: boolean
  /** Whether it is the version the page shows */
  shown: boolean
}

/**
 * A post's versions, newest first, as its list says them. The oldest created
 * the post and the others edited it.
 */
export function versionEntries(
  versions: CommitInfo[],
  /** The version the page shows; the newest, a draft included, when absent */
  shortSha: string | undefined = versions[0]?.shortSha,
): VersionEntry[] {
  const latest = latestVersion(versions)
  return versions.map((version, index) => ({
    version,
    kind:
      version.sha === 'draft'
        ? 'draft'
        : index === versions.length - 1
          ? 'created'
          : 'edited',
    latest: version === latest,
    shown: version.shortSha === shortSha,
  }))
}

export interface DateLine {
  /** What the date is of: the post, or the edit that made the version */
  words: 'Posted' | 'Edited' | 'Last edited'
  /** The date, when there is one to give */
  date?: string
  /** Whether the page shows a draft of the post, later than that date */
  draft: boolean
}

/**
 * What a post's header says of its dates, which is also its button to the
 * version list. A post never edited was posted on the date its frontmatter
 * gives, the one the listings and the feeds show: git knows when a commit was
 * made, not when a post was published. An edited one says when its latest
 * version was committed. A version's page says the same of its own version:
 * "Posted" for the oldest, "Last edited" for the latest only. A draft has no
 * date: it is named after the line of the version it starts from.
 */
export function dateLine(
  versions: CommitInfo[],
  /** The date of the frontmatter shown */
  posted?: string,
  /** The version the page shows; the newest, a draft included, when absent */
  shortSha?: string,
): DateLine {
  const committed = versions.filter((version) => version.sha !== 'draft')
  const draft = shortSha === undefined && committed.length < versions.length
  const shown =
    committed.find((version) => version.shortSha === shortSha) ?? committed[0]
  if (!shown || shown === committed.at(-1)) {
    return { words: 'Posted', date: posted, draft }
  }
  return {
    words: shown === committed[0] ? 'Last edited' : 'Edited',
    date: shown.date,
    draft,
  }
}

/**
 * A date line in words, e.g. "Last edited December 1, 2026, draft". Without a
 * date it names what its button opens.
 */
export function dateLineText(
  { words, date, draft }: DateLine,
  language?: string,
): string {
  const text = date
    ? `${words} ${formatDay(date, language)}`
    : 'Version history'
  return draft ? `${text}, draft` : text
}

/** The name of the button a date line is: it says what the button opens */
export function dateLineName(line: DateLine, language?: string): string {
  const text = dateLineText(line, language)
  return line.date ? `${text}, version history` : text
}

/** What sets an entry apart in the list, in words; none for the others */
export function entryStatus({
  latest,
  shown,
}: VersionEntry): string | undefined {
  if (latest && shown) return 'Latest version, shown here'
  if (latest) return 'Latest version'
  if (shown) return 'Shown here'
  return undefined
}
