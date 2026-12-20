import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import process from 'node:process'

import { parseHTML } from 'linkedom'
import type { PageFrontmatter } from 'myst-frontmatter'

import { CODE_COLOR_REPLACEMENTS, CODE_THEMES } from './codeThemes.ts'
import type { CommitInfo, VersioningOptions } from './gitVersioning.ts'
import {
  assertPublished,
  getCommitHistory,
  isDraftVersion,
} from './gitVersioning.ts'
import { fetchJson } from './networkPosts.ts'
import { postCard, type PostCard } from './postCard.ts'
import {
  findPostFile,
  inPostDirectory,
  listPostFiles,
  type PostFile,
} from './postFiles.ts'
import type { Messages, PostFrontmatter } from './processor.ts'
import processor from './processor.ts'
import { fetchPage } from './quotes.ts'
import { fetchText } from './richLinks.ts'
import { COPYRIGHT_HOLDER, COPYRIGHT_SINCE } from './site.ts'
import type { PostSnippet } from './snippets.ts'
import type { TableOfContentsEntry } from './tableOfContents.ts'

// 200 word-per-minute is on the lower range of the average reading speed 200-300 wpm
const WPM = 200

export interface BlogOptions {
  title: string
  /** Description of the posts, used in the feeds */
  description: string
  /** BCP 47 language code, used to format dates and times */
  language: string
  /**
   * Directory of the markdown (*.md) posts. The `POSTS_DIR` environment
   * variable overrides it, which the e2e tests use to build the site from
   * fixture posts.
   */
  contentDir: string
  /** The directory the site serves as it is, where a post's card is */
  publicDir?: string
  /** Path of the favicon, used in the feeds */
  favicon: string
  /** Who writes the posts: the author of the feeds */
  author: string
  /** Rights of the feeds, `{{year}}` being the year of the build */
  copyright: string
  /** Program named in the RSS 2.0 feed's `generator` */
  generator: string
  /** Shiki themes, see https://shiki.style/themes */
  highlighter: {
    themes: {
      light: string
      dark: string
    }
    /** Colours swapped in a theme, by theme name */
    colorReplacements?: Record<string, Record<string, string>>
  }
  /** Authors of every post whose frontmatter names none */
  defaultAuthors?: PageFrontmatter['authors']
  /**
   * Where authors are shown: `always` (listings and posts), `only_in_posts`
   * or `never`
   */
  showAuthors: 'always' | 'only_in_posts' | 'never'
  /**
   * The address of the site's standard.site publication record, by the
   * account's DID: what reads the records compares it as text
   */
  publicationUri: string
  /** Where the history of the posts is read, none when absent */
  versioning: VersioningOptions | undefined
  /**
   * Whether a post of Bluesky or of X that wants a copy and has none gets it
   * written, from what its network answers: the dev server's alone
   */
  writeCopies?: boolean
}

export interface Post {
  /** slug of the post, derived from the filename */
  slug: string
  frontmatter: PostFrontmatter
  /** HTML content of the post */
  content: string
  messages: Messages
  /** The snippets of the post that have a page of their own */
  snippets: PostSnippet[]
  /** The sections of the post, in order */
  tableOfContents: TableOfContentsEntry[]
  readingTimeMinutes: number
  versions?: CommitInfo[]
  /** The image a link to the post shows (`postCard.ts`) */
  card?: PostCard
}

export const defaultOptions: BlogOptions = {
  title: "nrako's Posts",
  description: 'All my posts as seen on nrako.com',
  language: 'en',
  contentDir: process.env.POSTS_DIR || './posts',
  favicon: '/favicon.ico',
  author: 'nrako',
  copyright: `Copyright ${COPYRIGHT_SINCE}–{{year}} ${COPYRIGHT_HOLDER}. All rights reserved.`,
  generator: 'Feed (https://github.com/jpmonette/feed) for Node.js',
  highlighter: {
    themes: CODE_THEMES,
    colorReplacements: CODE_COLOR_REPLACEMENTS,
  },
  showAuthors: 'only_in_posts',
  publicationUri:
    'at://did:plc:vtkhwe3kf5awbwey2ryipjoy/site.standard.publication/3n3mecc77limm',
  // The dev server alone writes in the posts' directory: a build that did
  // would leave a copy no commit has, which a deploy refuses
  writeCopies: import.meta.env?.DEV === true,
  versioning: {
    // Pushed commits only: a permalink names a commit that stays
    ref: 'refs/remotes/origin/main',
    // Under `posts/` whatever `POSTS_DIR` says: fixtures have no history
    postsPath: 'posts',
    // `pnpm run deploy` builds with `DEPLOY=1`: no draft is published
    published: process.env.DEPLOY === '1',
    // Where a reader checks a version. Nothing is read from there: to move the
    // repository, change these and build again
    // The repository on Tangled, by its DID, which a new handle leaves as it is
    commitUrl:
      'https://tangled.org/did:plc:q5qsdik5lup7c25cozndmutf/commit/{sha}',
    // `code=true`: the text as written, which Tangled would render as Markdown
    sourceUrl:
      'https://tangled.org/did:plc:q5qsdik5lup7c25cozndmutf/blob/{sha}/{path}?code=true',
  },
}

// Static routes share one snapshot. Dev and standalone callers reread files.
let builtPosts: Promise<Post[]> | undefined

function buildingSite(options: BlogOptions) {
  return import.meta.env?.PROD && options === defaultOptions
}

/**
 * Get all posts, newest first, listed or not: every post has its pages. Reads
 * the filesystem, so it only runs in Node (build and dev), never in workerd.
 */
export async function getPosts(
  options: BlogOptions = defaultOptions,
): Promise<Post[]> {
  if (buildingSite(options)) return (builtPosts ??= readPosts(options))
  return readPosts(options)
}

async function readPosts(options: BlogOptions): Promise<Post[]> {
  // A build to deploy fails on a post that is not committed and pushed
  if (options.versioning) await assertPublished(options.versioning)

  const posts = await Promise.all(
    listPostFiles(options.contentDir).map((file) => loadPost(file, options)),
  )
  posts.sort(
    (a, b) =>
      Date.parse(b.frontmatter.date ?? '') -
      Date.parse(a.frontmatter.date ?? ''),
  )
  return posts
}

/**
 * Get the posts a listing or a feed shows, newest first: all of them but
 * those whose frontmatter says `listed: false`.
 */
export async function getListedPosts(
  options: BlogOptions = defaultOptions,
): Promise<Post[]> {
  const posts = await getPosts(options)
  return posts.filter((post) => post.frontmatter.listed !== false)
}

/**
 * Reads the copy of a post of Bluesky or of X from the directory of the post
 * that links it (`post`), as it is now: a version of a post shows the copy
 * the post has today.
 */
export function readCopy(
  contentDir: string,
  post: Pick<PostFile, 'directory'>,
  path: string,
): string | undefined {
  const file = join(contentDir, inPostDirectory(post, path))
  return existsSync(file) ? readFileSync(file, 'utf-8') : undefined
}

/** Writes the copy of a post of Bluesky or of X in the post's directory */
function writeCopy(
  contentDir: string,
  post: Pick<PostFile, 'directory'>,
  path: string,
  text: string,
) {
  const file = join(contentDir, inPostDirectory(post, path))
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)
}

/**
 * Get a single post by slug, a file of its own or a folder (`postFiles.ts`).
 * Reads the filesystem, so it only runs in Node (build and dev), never in
 * workerd.
 */
export async function getPost(
  slug: string,
  options: BlogOptions = defaultOptions,
): Promise<Post | null> {
  if (buildingSite(options)) {
    return (await getPosts(options)).find((post) => post.slug === slug) ?? null
  }
  const file = findPostFile(options.contentDir, slug)
  return file ? loadPost(file, options) : null
}

async function loadPost(file: PostFile, options: BlogOptions): Promise<Post> {
  const { slug } = file
  const text = readFileSync(join(options.contentDir, file.path), 'utf-8')
  const { frontmatter, html, messages, snippets, tableOfContents } =
    await processor(text, {
      ...options,
      address: `/posts/${slug}`,
      // The post's own files are beside it: in its folder, if it is one
      loadFile(path) {
        const own = join(options.contentDir, inPostDirectory(file, path))
        return existsSync(own) ? readFileSync(own, 'utf-8') : undefined
      },
      // What a quote quotes is read from its page
      fetchPage,
      // A post of Bluesky or of X is read from its network, or from its copy
      fetchJson,
      // A link of the post shows what its page says it leads to
      fetchText,
      loadCopy: (path) => readCopy(options.contentDir, file, path),
      // The dev server writes the copy a post wants and does not have
      saveCopy: options.writeCopies
        ? (path, text) => writeCopy(options.contentDir, file, path, text)
        : undefined,
      // A build to deploy fails on a post that wants a copy and has none.
      // Not a version's page: the copies are those the post has now, and a
      // copy an earlier version wanted may be gone with its directive
      requireCopies: options.versioning?.published === true,
    })

  const metadata: Post = {
    slug,
    frontmatter,
    content: html,
    messages,
    snippets,
    tableOfContents,
    readingTimeMinutes: calculateReadingTime(html),
  }
  const card = postCard(slug, frontmatter, options.publicDir ?? './public')
  if (card) metadata.card = card

  // The versions are read from git (only at build time or in dev)
  if (options.versioning) {
    metadata.versions = await getCommitHistory(slug, options.versioning)

    if (
      metadata.versions.length > 0 &&
      (await isDraftVersion(
        slug,
        text,
        metadata.versions[0],
        options.versioning,
      ))
    ) {
      metadata.versions.unshift({
        sha: 'draft',
        shortSha: 'draft',
        message: 'Uncommitted version',
        date: new Date().toISOString(),
        author: '',
        verified: false,
        path: file.path,
      })
    }
  }

  return metadata
}

/**
 * The minutes it takes to read a post's HTML, one at least.
 *
 * The words counted are those a reader sees, code and references included:
 * not the stylesheet, the script or the template of a snippet's demo.
 */
export function calculateReadingTime(html: string): number {
  // A post's HTML is a fragment: parsed alone, or in a `body` without its
  // `html`, linkedom leaves the document's `body` empty
  const { document } = parseHTML(`<html><body>${html}</body></html>`)

  for (const unread of document.querySelectorAll('script, style, template')) {
    unread.remove()
  }

  // Tags become spaces, so that the last word of a block is not joined to
  // the first of the next
  const text = document.body.innerHTML.replace(/<[^>]*>/g, ' ')
  const words = text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word))

  return Math.max(1, Math.ceil(words.length / WPM))
}
