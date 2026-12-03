import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  findPostFile,
  inPostDirectory,
  listPostFiles,
} from '../src/lib/postFiles.ts'
import processor from '../src/lib/processor.ts'

const directory = join(import.meta.dirname, '../samples/posts')

/** The slugs of the sample posts */
export const samples = listPostFiles(directory).map((post) => post.slug)

/** Renders a sample post, as its page has it */
export async function renderSample(slug: string) {
  const post = findPostFile(directory, slug)
  if (!post) throw new Error(`There is no sample "${slug}"`)
  return processor(readFileSync(join(directory, post.path), 'utf-8'), {
    highlighter: { themes: { light: 'github-light', dark: 'github-dark' } },
    address: `/posts/${slug}`,
    // The pages the samples quote, as they were when they were written
    fetchPage: async (address) =>
      readFileSync(
        join(
          import.meta.dirname,
          `fixtures/pages/${new URL(address).hostname}.html`,
        ),
        'utf-8',
      ),
    loadFile(path) {
      const file = join(directory, inPostDirectory(post, path))
      return existsSync(file) ? readFileSync(file, 'utf-8') : undefined
    },
  })
}
