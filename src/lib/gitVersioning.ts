import { execFile } from 'node:child_process'
import { posix } from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'

import type { BlogOptions, Post } from './blogData.ts'
import { calculateReadingTime, readCopy } from './blogData.ts'
import { fetchJson } from './networkPosts.ts'
import { versionPath } from './permalinks.ts'
import {
  findPostFile,
  inPostDirectory,
  postDirectory,
  postPaths,
} from './postFiles.ts'
import processor, { withoutSiteKeys } from './processor.ts'
import { fetchPage } from './quotes.ts'
import { fetchText } from './richLinks.ts'

export interface CommitInfo {
  sha: string
  shortSha: string
  message: string
  date: string
  /** The commit's author, by the name `.mailmap` gives them */
  author: string
  /** Whether git checked the commit's signature as good (`%G?` is `G`) */
  verified: boolean
  /**
   * The post's file at that commit, from the posts' directory: `<slug>.md`,
   * or `<slug>/index.md` once the post is a folder
   */
  path: string
}

/**
 * Where a post's history is read: the local git repository the site is built
 * from, at a ref whose commits stay, so that a permalink keeps its commit.
 */
export interface VersioningOptions {
  /** A directory of the repository; the working directory when absent */
  cwd?: string
  /** The ref the history is read from, e.g. `refs/remotes/origin/main` */
  ref: string
  /** The posts' directory, from the root of the repository */
  postsPath: string
  /**
   * Whether every file of the posts' directory has to be as `ref` has it: a
   * build to deploy, which must not publish a draft
   */
  published?: boolean
  /**
   * Where a commit is published, `{sha}` standing for its full SHA; a
   * version's page does not link its commit when absent
   */
  commitUrl?: string
  /**
   * Where a file is published as it is at a commit, `{sha}` standing for its
   * full SHA and `{path}` for the file's path from the root of the repository;
   * a version's page does not link its source when absent
   */
  sourceUrl?: string
}

const execGit = promisify(execFile)

async function git(
  options: VersioningOptions,
  args: string[],
): Promise<string> {
  const { stdout } = await execGit(
    'git',
    ['-C', options.cwd ?? process.cwd(), ...args],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
  return stdout
}

/**
 * The commit the history is read from. A shallow clone fails: its history
 * stops at its depth, and the versions before would be missing without a
 * word, along with their pages.
 */
async function historyTip(options: VersioningOptions): Promise<string> {
  let shallow: string
  try {
    shallow = await git(options, ['rev-parse', '--is-shallow-repository'])
  } catch (error) {
    throw new Error(
      'Cannot read the history of the posts: not in a git repository',
      { cause: error },
    )
  }
  if (shallow.trim() === 'true') {
    throw new Error(
      'Cannot read the history of the posts from a shallow clone: fetch the whole history (`git fetch --unshallow`, or `fetch-depth: 0` in CI)',
    )
  }

  try {
    const tip = await git(options, [
      'rev-parse',
      '--verify',
      '--end-of-options',
      `${options.ref}^{commit}`,
    ])
    return tip.trim()
  } catch (error) {
    throw new Error(
      `Cannot read the history of the posts from ${options.ref}: it is not a commit of the repository (fetch it, e.g. \`git fetch origin main\`)`,
      { cause: error },
    )
  }
}

function postPath(path: string, options: VersioningOptions): string {
  return posix.join(options.postsPath, path)
}

/** The contents of the files read from git, by their object id */
const blobs = new Map<string, Promise<string>>()

/**
 * A file by its object id, which names its content: read once per build,
 * whatever the commits and the posts that have it.
 */
function readBlob(id: string, options: VersioningOptions): Promise<string> {
  let blob = blobs.get(id)
  if (!blob) {
    blob = git(options, ['cat-file', 'blob', id])
    blobs.set(id, blob)
  }
  return blob
}

/** The object id git gives a file that a commit does not have */
const NO_FILE = /^0+$/

/**
 * The versions of a post, newest first: the commits of `options.ref` that
 * change what its file says, a file of its own or the `index.md` of its
 * folder (`postPaths`), whichever the commit has.
 *
 * A commit that deletes the file is left out: it has no version to show. A
 * post deleted and later added again keeps the versions it had before. Left
 * out too is a commit that only changes the site's own keys of the
 * frontmatter (`SITE_KEYS`), and one that only moves the post from its file
 * to a folder or back: the version before it keeps its permalink.
 *
 * Each commit is compared with its parents, whose files `git log` names along
 * with its own: on a branch merged since, the commit before in the list is not
 * the one that was edited. A merge is a version when the post says what it
 * says in none of its parents, which is what `-c` is for: without it, git
 * lists no merge. A move is read as the deletion of one path and the addition
 * of the other (`--no-renames`): the text before is that of the path deleted.
 */
export async function getCommitHistory(
  slug: string,
  options: VersioningOptions,
): Promise<CommitInfo[]> {
  const tip = await historyTip(options)
  const paths = postPaths(slug).map((path) => postPath(path, options))
  const log = await git(options, [
    'log',
    '-z',
    '-c',
    '--raw',
    '--no-abbrev',
    '--no-renames',
    '--format=%H%x1f%cI%x1f%aN%x1f%G?%x1f%B',
    tip,
    '--',
    ...paths,
  ])

  // Each commit is its record, then a change and a path for each of the
  // post's paths it changes. A change is a colon by parent, then the modes,
  // the objects and the status: `:mode mode object object status` with one
  // parent
  const fields = log.split('\0').filter((field) => field.trim() !== '')
  const records: { record: string; changes: Change[] }[] = []
  for (let index = 0; index < fields.length; index++) {
    const field = fields[index].trim()
    if (!field.startsWith(':')) {
      records.push({ record: fields[index].trimStart(), changes: [] })
      continue
    }
    const current = records[records.length - 1]
    const path = fields[++index]
    if (!current || path === undefined) {
      throw new Error(`Could not read the history of post "${slug}" from git`)
    }
    current.changes.push(readChange(field, path))
  }

  const commits = []
  for (const { record, changes } of records) {
    const [sha = '', date = '', author = '', signature = '', ...message] =
      record.split('\x1f')
    // The post after the commit: the path it has, the folder first
    const kept = paths
      .map((path) => changes.find((change) => change.path === path))
      .find((change) => change !== undefined && !NO_FILE.test(change.own))
    if (!kept) continue
    // The post before it, in each parent: at whichever path it had there
    const parents = kept.parents.map((_, parent) =>
      changes
        .map((change) => change.parents[parent])
        .filter((object) => object !== undefined && !NO_FILE.test(object)),
    )
    const commit: CommitInfo = {
      sha,
      shortSha: sha.substring(0, 7),
      message: message.join('\x1f').trimEnd(),
      date,
      author,
      verified: signature === 'G',
      path: posix.relative(options.postsPath, kept.path),
    }
    commits.push({ commit, own: kept.own, parents: parents.flat() })
  }

  const versions = await Promise.all(
    commits.map(async ({ commit, own, parents }) => {
      const text = withoutSiteKeys(await readBlob(own, options))
      const before = await Promise.all(
        parents.map((parent) => readBlob(parent, options)),
      )
      const saidBefore = before.some(
        (parent) => withoutSiteKeys(parent) === text,
      )
      return saidBefore ? undefined : commit
    }),
  )
  return versions.filter((version) => version !== undefined)
}

/** What a commit does to one path: its object before, by parent, and after */
interface Change {
  path: string
  parents: string[]
  own: string
}

function readChange(change: string, path: string): Change {
  const parentCount = change.lastIndexOf(':') + 1
  const objects = change
    .split(' ')
    .slice(parentCount + 1, 2 * (parentCount + 1))
  return {
    path,
    parents: objects.slice(0, parentCount),
    own: objects[parentCount],
  }
}

/**
 * The files of the posts' directory that are not as `options.ref` has them,
 * by their path from the root of the repository: changed, staged, committed
 * but not pushed, deleted, or new and not ignored.
 */
export async function unpublishedFiles(
  options: VersioningOptions,
): Promise<string[]> {
  const tip = await historyTip(options)
  const directory = postPath('', options)
  const changed = await git(options, [
    'diff',
    '--name-only',
    '-z',
    tip,
    '--',
    directory,
  ])
  const untracked = await git(options, [
    'ls-files',
    '--others',
    '--exclude-standard',
    '--full-name',
    '-z',
    '--',
    directory,
  ])
  return [...changed.split('\0'), ...untracked.split('\0')]
    .filter((path) => path !== '')
    .sort()
}

/**
 * Fails when a build to deploy (`options.published`) would publish a post
 * that is not committed and pushed: a draft has no permalink, and what it
 * says is in no commit.
 */
export async function assertPublished(
  options: VersioningOptions,
): Promise<void> {
  if (!options.published) return
  const files = await unpublishedFiles(options)
  if (files.length > 0) {
    throw new Error(
      `Cannot deploy posts that are not as ${options.ref} has them; commit and push them first:\n${files.map((file) => `  ${file}`).join('\n')}`,
    )
  }
}

/**
 * A file of the posts directory, by its path from that directory, as it is
 * at a commit, or undefined when the commit has no such file.
 */
async function readFileAtVersion(
  path: string,
  sha: string,
  options: VersioningOptions,
): Promise<string | undefined> {
  let blob: string
  try {
    blob = await git(options, [
      'rev-parse',
      '--verify',
      '--quiet',
      '--end-of-options',
      `${sha}:${postPath(path, options)}`,
    ])
  } catch (error) {
    // `--quiet` exits with 1, and says nothing, when there is no such file
    if ((error as { code?: unknown }).code === 1) return undefined
    throw error
  }
  return readBlob(blob.trim(), options)
}

/**
 * Whether a post's file says something else than its latest version: a file
 * that differs from it by the site's own keys only (`SITE_KEYS`) is no draft,
 * as the commit of that change would be no version. The version is listed in
 * the post's history: failing to read it fails the build.
 */
export async function isDraftVersion(
  slug: string,
  currentContent: string,
  latestCommit: CommitInfo,
  options: VersioningOptions,
): Promise<boolean> {
  const latestContent = await readFileAtVersion(
    latestCommit.path,
    latestCommit.sha,
    options,
  )
  if (latestContent === undefined) {
    throw new Error(
      `Could not read version ${latestCommit.shortSha} of post "${slug}" from git`,
    )
  }
  return (
    withoutSiteKeys(latestContent).trim() !==
    withoutSiteKeys(currentContent).trim()
  )
}

/** The posts at a version, by `slug@sha`, each read once per build */
const postsAtVersion = new Map<string, Promise<Post | null>>()

/**
 * Reads and processes a post at a specific version (SHA). The version page
 * and the pages of its snippets all ask for it: it is read and processed
 * once, and the others get the same post.
 */
export function getPostAtVersion(
  slug: string,
  sha: string,
  options: BlogOptions,
): Promise<Post | null> {
  if (!options.versioning) throw new Error('Versioning is not enabled')

  const key = `${slug}@${sha}`
  let post = postsAtVersion.get(key)
  if (!post) {
    post = loadPostAtVersion(slug, sha, options, options.versioning)
    postsAtVersion.set(key, post)
  }
  return post
}

async function loadPostAtVersion(
  slug: string,
  sha: string,
  options: BlogOptions,
  versioning: VersioningOptions,
): Promise<Post | null> {
  // The post as it was at that commit: a file of its own, or a folder
  let path: string | undefined
  let content: string | undefined
  for (const candidate of postPaths(slug)) {
    content = await readFileAtVersion(candidate, sha, versioning)
    if (content !== undefined) {
      path = candidate
      break
    }
  }
  if (content === undefined || path === undefined) return null
  const directory = postDirectory(path)
  // The copies are those the post has now, beside it as it is now
  const current = findPostFile(options.contentDir, slug)

  // The files the post refers to are read at the same version as the post
  const { frontmatter, html, messages, snippets, tableOfContents } =
    await processor(content, {
      ...options,
      // The pages of its snippets are those of this version
      address: versionPath(slug, sha),
      loadFile(own) {
        return readFileAtVersion(
          inPostDirectory({ directory }, own),
          sha,
          versioning,
        )
      },
      // What a quote quotes is read from its page as it is now, at any
      // version of the post
      fetchPage,
      // A post of Bluesky or of X is read from its network, or from the copy
      // the post has now
      fetchJson,
      // A link shows what its page says it leads to, as it is now
      fetchText,
      loadCopy: (path) =>
        current ? readCopy(options.contentDir, current, path) : undefined,
    })

  return {
    slug,
    frontmatter,
    content: html,
    messages,
    snippets,
    tableOfContents,
    readingTimeMinutes: calculateReadingTime(html),
  }
}
