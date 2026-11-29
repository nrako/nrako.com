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

/**
 * How many times a post was edited since it was created, for its button. A
 * draft is no edit yet: it is named apart.
 */
export function editsLabel(versions: CommitInfo[]): string {
  const committed = versions.filter((version) => version.sha !== 'draft')
  const edits = Math.max(0, committed.length - 1)
  const label = `${edits} ${edits === 1 ? 'edit' : 'edits'}`
  return committed.length < versions.length ? `${label}, draft` : label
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
