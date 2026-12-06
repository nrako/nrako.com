/**
 * Shows what differs between the site's standard.site records and those its
 * AT Protocol repository holds, and writes it when asked to:
 *
 *   pnpm run standard-site:sync
 *   pnpm run standard-site:sync --write
 *
 * Writing signs in with the app password in `ATPROTO_APP_PASSWORD`.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { deployedSite, recordReader, signIn } from '../src/lib/atproto.ts'
import { defaultOptions } from '../src/lib/blogData.ts'
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from '../src/lib/site.ts'
import { parseRecordUri } from '../src/lib/standardSite.ts'
import {
  applyChanges,
  describeChange,
  planSync,
  publishedPosts,
} from '../src/lib/standardSiteSync.ts'

const args = process.argv.slice(2)
const write = args.includes('--write')
if (args.some((arg) => arg !== '--write')) {
  throw new Error('Usage: pnpm run standard-site:sync [--write]')
}

const say = (text: string) => process.stdout.write(`${text}\n`)
const root = fileURLToPath(new URL('..', import.meta.url))
const { publicationUri, versioning } = defaultOptions

// The site's posts, whatever `POSTS_DIR` and the working directory are
const posts = await publishedPosts({
  ...defaultOptions,
  contentDir: fileURLToPath(new URL('../posts', import.meta.url)),
  publicDir: fileURLToPath(new URL('../public', import.meta.url)),
  versioning: versioning && { ...versioning, cwd: root },
})
for (const { slug, messages } of posts) {
  const { errors = [], warnings = [] } = messages
  for (const { message } of [...errors, ...warnings]) {
    console.warn(`${slug}: ${message}`)
  }
}

const icon = readFileSync(new URL('icon.png', import.meta.url))
const plan = await planSync(
  {
    publicationUri,
    publication: {
      url: SITE_URL,
      name: SITE_NAME,
      description: SITE_DESCRIPTION,
    },
    icon,
    posts,
  },
  recordReader(),
  deployedSite(SITE_URL),
)

for (const slug of plan.withoutUri) {
  say(`no record: post "${slug}" has no "site.documentUri"`)
}
for (const { change, reason } of plan.refused) {
  say(`refused, ${reason}: ${describeChange(change)}`)
}
for (const change of plan.changes) say(describeChange(change))

if (plan.changes.length === 0) {
  say(plan.refused.length > 0 ? 'Nothing to write.' : 'Nothing to change.')
} else if (write) {
  const password = process.env.ATPROTO_APP_PASSWORD
  if (!password) {
    throw new Error('Writing takes an app password, in ATPROTO_APP_PASSWORD')
  }
  const { did } = parseRecordUri(publicationUri)
  const writer = await signIn(did, password)
  await applyChanges(plan.changes, plan.blobs, writer, ({ kind, uri }) =>
    say(`done: ${kind} ${uri}`),
  )
} else {
  say('Nothing is written without --write.')
}

// What was asked for was not all written
if (write && plan.refused.length > 0) process.exitCode = 1
