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
    // The pages the samples quote, as they were when they were written: an
    // excerpt. A page that has none here is empty, as is the page of the
    // account of X they link
    fetchPage: async (address) => {
      const file = join(
        import.meta.dirname,
        `fixtures/pages/${new URL(address).hostname}.html`,
      )
      return existsSync(file)
        ? readFileSync(file, 'utf-8')
        : '<!doctype html><title></title>'
    },
    // The posts the samples link, as their networks answered of them when
    // they were written: an answer is named by what is asked for (the
    // account, or the post), and what has none is not found
    fetchJson: async (address) => {
      const url = new URL(address)
      const asked = url.searchParams
      // What Bluesky's card service answers of the pages they link, named
      // by the page: a page that has none here describes nothing, and its
      // link stays plain
      if (url.hostname === 'cardyb.bsky.app') {
        const page = new URL(asked.get('url') ?? '')
        const name = `${page.host}${page.pathname}`
          .toLowerCase()
          .replace(/[^a-z0-9.]+/g, '-')
          .replace(/^-|-$/g, '')
        const file = join(import.meta.dirname, `fixtures/cards/${name}.json`)
        return {
          status: 200,
          body: existsSync(file)
            ? JSON.parse(readFileSync(file, 'utf-8'))
            : { error: '', title: '' },
        }
      }
      // The documents of the DIDs of the accounts whose videos they play,
      // which name their servers
      if (url.hostname === 'plc.directory') {
        const did = url.pathname.slice(1).replaceAll(':', '-')
        const file = join(import.meta.dirname, `fixtures/dids/${did}.json`)
        return existsSync(file)
          ? { status: 200, body: JSON.parse(readFileSync(file, 'utf-8')) }
          : { status: 404 }
      }
      const name = (asked.get('handle') ?? asked.get('uris') ?? asked.get('id'))
        ?.split('/')
        .pop()
      // The records the domains they link declare, named by their key, and
      // the profiles of the accounts they link, named by the DID
      const record = asked.get('rkey')
      const actor = asked.get('actor')
      const file = join(
        import.meta.dirname,
        record
          ? `fixtures/records/${record}.json`
          : actor
            ? `fixtures/profiles/${actor}.json`
            : `fixtures/network-posts/${name}.json`,
      )
      return existsSync(file)
        ? { status: 200, body: JSON.parse(readFileSync(file, 'utf-8')) }
        : { status: 404 }
    },
    // The publications the domains the samples link declare
    fetchText: async (address) => {
      const file = join(
        import.meta.dirname,
        `fixtures/well-known/${new URL(address).hostname}.txt`,
      )
      if (!existsSync(file)) throw new Error('it answered 404')
      return readFileSync(file, 'utf-8')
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
