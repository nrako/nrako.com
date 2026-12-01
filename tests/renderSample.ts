import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import processor from '../src/lib/processor.ts'

const directory = join(import.meta.dirname, '../samples/posts')

/** The slugs of the sample posts */
export const samples = readdirSync(directory)
  .filter((file) => file.endsWith('.md'))
  .map((file) => file.replace('.md', ''))

/** Renders a sample post, as its page has it */
export async function renderSample(slug: string) {
  return processor(readFileSync(join(directory, `${slug}.md`), 'utf-8'), {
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
      const file = join(directory, path)
      return existsSync(file) ? readFileSync(file, 'utf-8') : undefined
    },
  })
}
