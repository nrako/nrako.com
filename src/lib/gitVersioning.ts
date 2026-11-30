import { execFile } from 'node:child_process'
import { posix } from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'

import type { BlogOptions, Post } from './blogData.ts'
import { calculateReadingTime } from './blogData.ts'
import { versionPath } from './permalinks.ts'
import processor, { withoutSiteKeys } from './processor.ts'
import { fetchPage } from './quotes.ts'

export interface CommitInfo {
  sha: string
  shortSha: string
  message: string
  date: string
  /** The commit's author, by the name `.mailmap` gives them */
  author: string
  /** Whether git checked the commit's signature as good (`%G?` is `G`) */
  verified: boolean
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
 * change what its file says.
 *
 * A commit that deletes the file is left out: it has no version to show. A
 * post deleted and later added again keeps the versions it had before. Left
 * out too is a commit that only changes the site's own keys of the
 * frontmatter (`SITE_KEYS`): the version before it keeps its permalink.
 *
 * Each commit is compared with its parents, whose files `git log` names along
 * with its own: on a branch merged since, the commit before in the list is not
 * the one that was edited. A merge is a version when the post says what it
 * says in none of its parents, which is what `-c` is for: without it, git
 * lists no merge.
 */
export async function getCommitHistory(
  slug: string,
  options: VersioningOptions,
): Promise<CommitInfo[]> {
  const tip = await historyTip(options)
  const log = await git(options, [
    'log',
    '-z',
    '-c',
    '--raw',
    '--no-abbrev',
    '--format=%H%x1f%cI%x1f%aN%x1f%G?%x1f%B',
    tip,
    '--',
    postPath(`${slug}.md`, options),
  ])

  // Each commit is its record, its change and the path of the file, which is
  // the same for all. The change is a colon by parent, then the modes, the
  // objects and the status: `:mode mode object object status` with one parent
  const fields = log.split('\0').filter((field) => field.trim() !== '')
  const commits = []
  for (let index = 0; index + 2 < fields.length; index += 3) {
    const [sha = '', date = '', author = '', signature = '', ...message] =
      fields[index].split('\x1f')
    const change = fields[index + 1].trim()
    if (!change.startsWith(':')) {
      throw new Error(`Could not read the history of post "${slug}" from git`)
    }
    const parentCount = change.lastIndexOf(':') + 1
    const objects = change
      .split(' ')
      .slice(parentCount + 1, 2 * (parentCount + 1))
    const own = objects[parentCount]
    const parents = objects.slice(0, parentCount)
    const commit: CommitInfo = {
      sha,
      shortSha: sha.substring(0, 7),
      message: message.join('\x1f').trimEnd(),
      date,
      author,
      verified: signature === 'G',
    }
    if (!NO_FILE.test(own)) commits.push({ commit, own, parents })
  }

  const versions = await Promise.all(
    commits.map(async ({ commit, own, parents }) => {
      const text = withoutSiteKeys(await readBlob(own, options))
      const before = await Promise.all(
        parents
          .filter((parent) => !NO_FILE.test(parent))
          .map((parent) => readBlob(parent, options)),
      )
      const saidBefore = before.some(
        (parent) => withoutSiteKeys(parent) === text,
      )
      return saidBefore ? undefined : commit
    }),
  )
  return versions.filter((version) => version !== undefined)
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
    `${slug}.md`,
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
  const content = await readFileAtVersion(`${slug}.md`, sha, versioning)
  if (content === undefined) return null

  // The files the post refers to are read at the same version as the post
  const { frontmatter, html, messages, snippets, tableOfContents } =
    await processor(content, {
      ...options,
      // The pages of its snippets are those of this version
      address: versionPath(slug, sha),
      loadFile(path) {
        return readFileAtVersion(path, sha, versioning)
      },
      // What a quote quotes is read from its page as it is now, at any
      // version of the post
      fetchPage,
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
