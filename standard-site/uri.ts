/**
 * Gives a post the address of its standard.site document, in its frontmatter:
 *
 *   pnpm run standard-site:uri <slug>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { defaultOptions } from '../src/lib/blogData.ts'
import { findPostFile } from '../src/lib/postFiles.ts'
import { addDocumentUri, newDocumentUri } from '../src/lib/standardSite.ts'

const [slug, ...rest] = process.argv.slice(2)
if (!slug || rest.length > 0 || /[/\\]/.test(slug)) {
  throw new Error('Usage: pnpm run standard-site:uri <slug>')
}

// The site's posts, whatever `POSTS_DIR` says: a file or a folder
const directory = fileURLToPath(new URL('../posts', import.meta.url))
const post = findPostFile(directory, slug)
if (!post) throw new Error(`There is no post "${slug}"`)
const file = join(directory, post.path)

const uri = newDocumentUri(defaultOptions.publicationUri)
writeFileSync(file, addDocumentUri(readFileSync(file, 'utf-8'), uri))
process.stdout.write(`posts/${post.path}: ${uri}\n`)
