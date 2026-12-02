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
    // The posts the samples link, as their networks answered of them when
    // they were written: an answer is named by what is asked for (the
    // account, or the post), and what has none is not found
    fetchJson: async (address) => {
      const asked = new URL(address).searchParams
      const name = (asked.get('handle') ?? asked.get('uris') ?? asked.get('id'))
        ?.split('/')
        .pop()
      const file = join(
        import.meta.dirname,
        `fixtures/network-posts/${name}.json`,
      )
      return existsSync(file)
        ? { status: 200, body: JSON.parse(readFileSync(file, 'utf-8')) }
        : { status: 404 }
    },
    // The copies the samples keep of the posts they link
    loadCopy(path) {
      const file = join(directory, inPostDirectory(post, path))
      return existsSync(file) ? readFileSync(file, 'utf-8') : undefined
    },
    loadFile(path) {
      const file = join(directory, inPostDirectory(post, path))
      return existsSync(file) ? readFileSync(file, 'utf-8') : undefined
    },
  })
}
