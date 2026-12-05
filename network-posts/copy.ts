/**
 * Copies the posts of Bluesky and of X, and the notes of margin.at, whose
 * directive says `:copy:`, beside the posts that link them, for the site to
 * show them once their network no longer does:
 *
 *   pnpm run network-posts:copy [--refresh]
 *
 * A copy is what the network answered of the post, as it answered it, under
 * `copies/` in the directory of the post that links it: its folder, or the
 * posts' directory (`POSTS_DIR` or `posts/`) for a post that is a file. A
 * post that has one keeps it: `--refresh` copies again those its network
 * still has. The dev server writes a copy too, as it renders the post.
 * A post its network no longer has, or keeps from who is not signed in, is
 * not copied, and the command then exits with 1. It writes in the posts'
 * directory only, and signs in nowhere.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { defaultOptions } from '../src/lib/blogData.ts'
import {
  answerOf,
  copiesWanted,
  copyPath,
  copyText,
  fetchJson,
  type Reference,
} from '../src/lib/networkPosts.ts'
import { inPostDirectory, listPostFiles } from '../src/lib/postFiles.ts'

const refresh = process.argv.includes('--refresh')
if (process.argv.slice(2).some((arg) => arg !== '--refresh')) {
  throw new Error('Usage: pnpm run network-posts:copy [--refresh]')
}

const say = (text: string) => process.stdout.write(`${text}\n`)
const directory = defaultOptions.contentDir

// The posts wanted, once each beside each post that links them, by their
// path from the posts' directory
const wanted = new Map<string, Reference>()
for (const post of listPostFiles(directory)) {
  const text = readFileSync(join(directory, post.path), 'utf-8')
  for (const reference of copiesWanted(text)) {
    wanted.set(inPostDirectory(post, copyPath(reference)), reference)
  }
}

let failed = 0
for (const [path, reference] of wanted) {
  const file = join(directory, path)
  if (existsSync(file) && !refresh) {
    say(`kept    ${path}`)
    continue
  }
  try {
    const answer = await answerOf(reference, fetchJson)
    if (answer === 'gone') throw new Error('its network no longer has it')
    // What a network keeps from who is not signed in is not copied either
    const author = (answer as { author?: { labels?: { val: string }[] } })
      .author
    if (author?.labels?.some((label) => label.val === '!no-unauthenticated')) {
      throw new Error('its author shows their posts to signed-in accounts only')
    }
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, copyText(reference, answer, new Date()))
    say(`copied  ${path}`)
  } catch (error) {
    failed++
    const why = error instanceof Error ? error.message : String(error)
    say(`failed  ${path}: ${why}`)
  }
}

say(
  wanted.size === 0
    ? `No post in ${directory} says :copy:.`
    : `${wanted.size} to copy, ${failed} failed.`,
)
if (failed > 0) process.exitCode = 1
