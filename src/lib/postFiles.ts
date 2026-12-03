import { existsSync, readdirSync } from 'node:fs'
import { join, posix } from 'node:path'

/**
 * Where a post is in the posts' directory: a file of its own,
 * `<slug>.md`, or a folder, `<slug>/index.md`, which also holds the files
 * that are the post's (a bibliography, a copy). Both are read the same:
 * a post becomes a folder when it has files of its own, and its address,
 * versions and permalinks stay.
 */
export interface PostFile {
  slug: string
  /** The post's file, from the posts' directory */
  path: string
  /**
   * The directory the post's own files are read from, from the posts'
   * directory: its folder, or the posts' directory itself (`''`)
   */
  directory: string
}

/** The file of a post that is a folder */
export const FOLDER_INDEX = 'index.md'

/** Where a post can be, the folder first, from the posts' directory */
export function postPaths(slug: string): string[] {
  return [`${slug}/${FOLDER_INDEX}`, `${slug}.md`]
}

/** The directory of a post's own files, from the path of its file */
export function postDirectory(path: string): string {
  const directory = posix.dirname(path)
  return directory === '.' ? '' : directory
}

/** A path of a post's own files, from the posts' directory */
export function inPostDirectory(
  post: Pick<PostFile, 'directory'>,
  path: string,
) {
  return post.directory ? posix.join(post.directory, path) : path
}

function postFile(slug: string, path: string): PostFile {
  return { slug, path, directory: postDirectory(path) }
}

/**
 * The posts of a directory, by their slug: its `.md` files, and its folders
 * that have an `index.md`. A folder without one holds no post. A post that
 * is both a file and a folder is an error: which one is the post?
 */
export function listPostFiles(contentDir: string): PostFile[] {
  // Git does not track empty directories: with nothing published, the
  // content directory does not exist in a fresh clone.
  if (!existsSync(contentDir)) return []

  const posts = new Map<string, PostFile>()
  for (const entry of readdirSync(contentDir, { withFileTypes: true })) {
    let post: PostFile | undefined
    if (entry.isDirectory()) {
      const path = `${entry.name}/${FOLDER_INDEX}`
      if (existsSync(join(contentDir, path))) post = postFile(entry.name, path)
    } else if (entry.name.endsWith('.md')) {
      post = postFile(entry.name.slice(0, -'.md'.length), entry.name)
    }
    if (!post) continue

    const other = posts.get(post.slug)
    if (other) {
      throw new Error(
        `Post "${post.slug}" is both ${other.path} and ${post.path}: keep one`,
      )
    }
    posts.set(post.slug, post)
  }
  return [...posts.values()].sort((a, b) => a.slug.localeCompare(b.slug))
}

/** Where the post of a slug is, if there is one */
export function findPostFile(
  contentDir: string,
  slug: string,
): PostFile | undefined {
  return listPostFiles(contentDir).find((post) => post.slug === slug)
}
