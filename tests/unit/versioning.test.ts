import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { after, test } from 'node:test'

import { type BlogOptions, defaultOptions } from '../../src/lib/blogData.ts'
import { getPosts } from '../../src/lib/blogData.ts'
import {
  assertPublished,
  getCommitHistory,
  getPostAtVersion,
  isDraftVersion,
  unpublishedFiles,
  type VersioningOptions,
} from '../../src/lib/gitVersioning.ts'
import { withoutSiteKeys } from '../../src/lib/processor.ts'
import {
  redirectsFile,
  versionRedirects,
} from '../../src/lib/versionRedirects.ts'

// The repositories of the tests read no configuration of the machine's
const emptyConfig = join(mkdtempSync(join(tmpdir(), 'git-config-')), 'config')
writeFileSync(emptyConfig, '')
process.env.GIT_CONFIG_GLOBAL = emptyConfig
process.env.GIT_CONFIG_NOSYSTEM = '1'

const directories: string[] = [emptyConfig.replace(/\/config$/, '')]
after(() => {
  for (const directory of directories) {
    rmSync(directory, { recursive: true, force: true })
  }
})

const fence = '```'
function post(text: string, siteKeys = '') {
  return `---
title: A post
bibliography:
  - a-post.bib
${siteKeys}---

${text} [@a-work]

:::{snippet} A caption
:label: ex-a

${fence}html
<p>${text}</p>
${fence}
:::
`
}
function bibliography(title: string) {
  return `@book{a-work, author = {Someone}, title = {${title}}, year = {2020}}\n`
}

/** A repository whose `main` is also its `origin/main` */
function repository() {
  const cwd = mkdtempSync(join(tmpdir(), 'versioning-'))
  directories.push(cwd)
  mkdirSync(join(cwd, 'posts'))

  const git = (...args: string[]) =>
    execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim()
  git('init', '--quiet', '--initial-branch=main')
  git('config', 'user.name', 'Someone')
  git('config', 'user.email', 'someone@example.com')
  git('config', 'commit.gpgsign', 'false')

  const commit = (message: string, files: Record<string, string | null>) => {
    for (const [path, content] of Object.entries(files)) {
      const file = join(cwd, 'posts', path)
      if (content === null) rmSync(file)
      else {
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, content)
      }
    }
    git('add', '--all', 'posts')
    git('commit', '--quiet', '--allow-empty', '--message', message)
    return git('rev-parse', 'HEAD')
  }
  const push = () =>
    git('update-ref', 'refs/remotes/origin/main', 'refs/heads/main')

  const options: VersioningOptions = {
    ...(defaultOptions.versioning as VersioningOptions),
    cwd,
  }
  const blogOptions: BlogOptions = { ...defaultOptions, versioning: options }
  return { cwd, git, commit, push, options, blogOptions }
}

test('the history of a post is the commits of origin/main that change it', async () => {
  const repo = repository()
  const first = repo.commit('feat: a post\n\nWith a body.', {
    'a-post.md': post('First'),
    'a-post.bib': bibliography('A first title'),
  })
  repo.commit('chore: another post', { 'another.md': post('Another') })
  // Only the bibliography: no version of the post
  repo.commit('fix: the title of a work', {
    'a-post.bib': bibliography('A second title'),
  })
  const second = repo.commit('fix: a word', { 'a-post.md': post('Second') })
  repo.push()
  // Not pushed: not a version, whose permalink would name a commit that
  // may not stay
  repo.commit('fix: not pushed', { 'a-post.md': post('Third') })

  const history = await getCommitHistory('a-post', repo.options)

  assert.deepEqual(
    history.map(({ sha, shortSha, message, author, verified }) => ({
      sha,
      shortSha,
      message,
      author,
      verified,
    })),
    [
      {
        sha: second,
        shortSha: second.slice(0, 7),
        message: 'fix: a word',
        author: 'Someone',
        verified: false,
      },
      {
        sha: first,
        shortSha: first.slice(0, 7),
        message: 'feat: a post\n\nWith a body.',
        author: 'Someone',
        verified: false,
      },
    ],
  )
  assert.ok(history.every(({ date }) => !Number.isNaN(Date.parse(date))))
})

test("an author is named as the repository's .mailmap names them", async () => {
  const repo = repository()
  writeFileSync(join(repo.cwd, '.mailmap'), 'nrako <someone@example.com>\n')
  repo.commit('feat: a post', { 'a-post.md': post('First') })
  repo.push()

  const history = await getCommitHistory('a-post', repo.options)

  assert.deepEqual(
    history.map(({ author }) => author),
    ['nrako'],
  )
})

test('a post deleted and added again keeps its versions, not its deletion', async () => {
  const repo = repository()
  const first = repo.commit('feat: a post', { 'a-post.md': post('First') })
  repo.commit('chore: unpublish a post', { 'a-post.md': null })
  const again = repo.commit('feat: publish a post again', {
    'a-post.md': post('Again'),
  })
  repo.push()

  const history = await getCommitHistory('a-post', repo.options)

  assert.deepEqual(
    history.map(({ sha }) => sha),
    [again, first],
  )
})

test('a post never committed on origin/main has no history', async () => {
  const repo = repository()
  repo.commit('feat: another post', { 'another.md': post('Another') })
  repo.push()

  assert.deepEqual(await getCommitHistory('a-post', repo.options), [])
})

test('a signature that git checks as good marks the commit verified', async () => {
  const repo = repository()
  const key = join(repo.cwd, 'key')
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', key])
  const signers = join(repo.cwd, 'allowed-signers')
  writeFileSync(
    signers,
    `someone@example.com ${readFileSync(`${key}.pub`, 'utf8')}`,
  )
  repo.git('config', 'gpg.format', 'ssh')
  repo.git('config', 'user.signingkey', key)
  repo.git('config', 'gpg.ssh.allowedSignersFile', signers)

  repo.commit('feat: unsigned', { 'a-post.md': post('First') })
  repo.git('config', 'commit.gpgsign', 'true')
  repo.commit('fix: signed', { 'a-post.md': post('Second') })
  repo.push()

  const history = await getCommitHistory('a-post', repo.options)

  assert.deepEqual(
    history.map(({ message, verified }) => ({ message, verified })),
    [
      { message: 'fix: signed', verified: true },
      { message: 'feat: unsigned', verified: false },
    ],
  )
})

test('a shallow clone fails rather than listing fewer versions', async () => {
  const repo = repository()
  repo.commit('feat: a post', { 'a-post.md': post('First') })
  repo.commit('fix: a word', { 'a-post.md': post('Second') })
  repo.push()

  const cwd = mkdtempSync(join(tmpdir(), 'versioning-shallow-'))
  directories.push(cwd)
  execFileSync('git', [
    'clone',
    '--quiet',
    '--depth=1',
    `file://${repo.cwd}`,
    cwd,
  ])

  await assert.rejects(
    getCommitHistory('a-post', { ...repo.options, cwd }),
    /shallow clone/,
  )
})

test('a shallow clone fails as such, whatever its refs', async () => {
  const repo = repository()
  repo.commit('feat: a post', { 'a-post.md': post('First') })
  repo.git('branch', 'other')

  const cwd = mkdtempSync(join(tmpdir(), 'versioning-shallow-'))
  directories.push(cwd)
  execFileSync('git', [
    'clone',
    '--quiet',
    '--depth=1',
    '--branch=other',
    `file://${repo.cwd}`,
    cwd,
  ])
  // A clone of a single branch has no origin/main
  assert.throws(() =>
    execFileSync('git', ['-C', cwd, 'rev-parse', '--verify', 'origin/main'], {
      stdio: 'ignore',
    }),
  )

  await assert.rejects(
    getCommitHistory('a-post', { ...repo.options, cwd }),
    /shallow clone/,
  )
})

test('a ref that does not exist fails', async () => {
  const repo = repository()
  repo.commit('feat: a post', { 'a-post.md': post('First') })

  await assert.rejects(
    getCommitHistory('a-post', repo.options),
    /refs\/remotes\/origin\/main/,
  )
})

test('the history is read from a worktree', async () => {
  const repo = repository()
  const first = repo.commit('feat: a post', { 'a-post.md': post('First') })
  repo.push()

  const cwd = join(mkdtempSync(join(tmpdir(), 'versioning-worktree-')), 'wt')
  directories.push(cwd.replace(/\/wt$/, ''))
  repo.git('worktree', 'add', '--quiet', '-b', 'a-branch', cwd)

  const history = await getCommitHistory('a-post', { ...repo.options, cwd })

  assert.deepEqual(
    history.map(({ sha }) => sha),
    [first],
  )
})

test('a post differs from its latest version when its file was changed', async () => {
  const repo = repository()
  repo.commit('feat: a post', { 'a-post.md': post('First') })
  repo.push()
  const [latest] = await getCommitHistory('a-post', repo.options)
  assert.ok(latest)

  assert.equal(
    await isDraftVersion('a-post', post('First'), latest, repo.options),
    false,
  )
  assert.equal(
    await isDraftVersion('a-post', post('Edited'), latest, repo.options),
    true,
  )
})

test('a version is the post and its bibliography at its commit', async () => {
  const repo = repository()
  const first = repo.commit('feat: a post', {
    'a-post.md': post('First'),
    'a-post.bib': bibliography('A first title'),
  })
  repo.commit('fix: a word and a title', {
    'a-post.md': post('Second'),
    'a-post.bib': bibliography('A second title'),
  })
  repo.push()

  const version = await getPostAtVersion(
    'a-post',
    first.slice(0, 7),
    repo.blogOptions,
  )

  assert.ok(version)
  assert.ok(version.content.includes('<p>First</p>'))
  assert.ok(version.content.includes('A first title'))
  assert.ok(!version.content.includes('A second title'))
})

test("a version's snippets have their pages under the version's", async () => {
  const repo = repository()
  const sha = repo.commit('feat: a post', {
    'a-post.md': post('First'),
    'a-post.bib': bibliography('A title'),
  })
  const shortSha = sha.slice(0, 7)

  const version = await getPostAtVersion('a-post', shortSha, repo.blogOptions)

  assert.ok(version)
  assert.deepEqual(
    version.snippets.map((snippet) => snippet.label),
    ['ex-a'],
  )
  assert.ok(
    version.content.includes(`href="/posts/a-post/${shortSha}/snippets/ex-a"`),
  )
  assert.ok(
    version.content.includes(
      `href="/posts/a-post/${shortSha}/snippets/ex-a?source"`,
    ),
  )
  assert.ok(!version.content.includes('href="/posts/a-post/snippets/'))
})

test('a version is read once for its page and its snippets', async () => {
  const repo = repository()
  const sha = repo.commit('feat: a post', {
    'a-post.md': post('First'),
    'a-post.bib': bibliography('A title'),
  })
  const shortSha = sha.slice(0, 7)

  const [page, snippets] = await Promise.all([
    getPostAtVersion('a-post', shortSha, repo.blogOptions),
    getPostAtVersion('a-post', shortSha, repo.blogOptions),
  ])
  // Nothing left to read: the version comes from what was read before
  rmSync(repo.cwd, { recursive: true, force: true })
  const again = await getPostAtVersion('a-post', shortSha, repo.blogOptions)

  assert.ok(page)
  assert.equal(page, snippets)
  assert.equal(page, again)
})

test('a version whose commit has no such post is none', async () => {
  const repo = repository()
  const sha = repo.commit('feat: another post', {
    'another.md': post('Another'),
  })

  assert.equal(
    await getPostAtVersion('a-post', sha.slice(0, 7), repo.blogOptions),
    null,
  )
})

test('the posts not as origin/main has them are the unpublished ones', async () => {
  const repo = repository()
  repo.commit('feat: posts', {
    'a-post.md': post('First'),
    'a-post.bib': bibliography('A title'),
    'staged.md': post('Staged'),
    'deleted.md': post('Deleted'),
  })
  repo.push()
  assert.deepEqual(await unpublishedFiles(repo.options), [])

  // Committed, not pushed
  repo.commit('fix: a word', { 'a-post.md': post('Second') })
  // Changed, staged, deleted, new
  writeFileSync(
    join(repo.cwd, 'posts', 'a-post.bib'),
    bibliography('Another title'),
  )
  writeFileSync(join(repo.cwd, 'posts', 'staged.md'), post('Staged again'))
  repo.git('add', 'posts/staged.md')
  rmSync(join(repo.cwd, 'posts', 'deleted.md'))
  writeFileSync(join(repo.cwd, 'posts', 'new.md'), post('New'))
  // Ignored: not a post
  writeFileSync(join(repo.cwd, '.gitignore'), '.DS_Store\n')
  writeFileSync(join(repo.cwd, 'posts', '.DS_Store'), '')

  assert.deepEqual(await unpublishedFiles(repo.options), [
    'posts/a-post.bib',
    'posts/a-post.md',
    'posts/deleted.md',
    'posts/new.md',
    'posts/staged.md',
  ])
})

test('a build to deploy fails on a draft, a build otherwise shows it', async () => {
  const repo = repository()
  repo.commit('feat: a post', {
    'a-post.md': post('First'),
    'a-post.bib': bibliography('A title'),
  })
  repo.push()
  writeFileSync(join(repo.cwd, 'posts', 'a-post.md'), post('Edited'))

  const options = {
    ...repo.blogOptions,
    contentDir: join(repo.cwd, 'posts'),
  }
  const [shown] = await getPosts(options)
  assert.equal(shown?.versions?.[0]?.sha, 'draft')

  const deploy = {
    ...options,
    versioning: { ...repo.options, published: true },
  }
  await assert.rejects(getPosts(deploy), /commit and push[^]*posts\/a-post\.md/)
  await assert.rejects(assertPublished(deploy.versioning))

  repo.commit('fix: a word', {})
  repo.push()
  await assertPublished(deploy.versioning)
  assert.equal((await getPosts(deploy)).length, 1)
})

/** The one post of a repository, and its redirects */
async function redirectsOf(repo: ReturnType<typeof repository>) {
  const options = { ...repo.blogOptions, contentDir: join(repo.cwd, 'posts') }
  const [found] = await getPosts(options)
  assert.ok(found)
  return versionRedirects(found, options)
}

test("the latest version redirects to the post, and its snippets' pages too", async () => {
  const repo = repository()
  repo.commit('feat: a post', {
    'a-post.md': post('First'),
    'a-post.bib': bibliography('A title'),
  })
  const sha = repo.commit('fix: a word', { 'a-post.md': post('Second') })
  repo.push()
  const from = `/posts/a-post/${sha.slice(0, 7)}`

  assert.deepEqual(await redirectsOf(repo), [
    { from, to: '/posts/a-post' },
    { from: `${from}/snippets/ex-a`, to: '/posts/a-post/snippets/ex-a' },
  ])
})

test('a draft keeps the latest version a page', async () => {
  const repo = repository()
  repo.commit('feat: a post', {
    'a-post.md': post('First'),
    'a-post.bib': bibliography('A title'),
  })
  repo.push()
  writeFileSync(join(repo.cwd, 'posts', 'a-post.md'), post('Draft'))

  assert.deepEqual(await redirectsOf(repo), [])
})

test('a bibliography changed since keeps the latest version a page', async () => {
  const repo = repository()
  repo.commit('feat: a post', {
    'a-post.md': post('First'),
    'a-post.bib': bibliography('A title'),
  })
  repo.commit('fix: a title', { 'a-post.bib': bibliography('Another title') })
  repo.push()

  assert.deepEqual(await redirectsOf(repo), [])
})

test('a post without history has no redirect', async () => {
  const repo = repository()
  repo.commit('chore: nothing', {})
  repo.push()
  writeFileSync(join(repo.cwd, 'posts', 'a-post.md'), '# A post\n\nIts text.')

  assert.deepEqual(await redirectsOf(repo), [])
})

test('the redirects are temporary and name no fragment', () => {
  assert.equal(
    redirectsFile([
      { from: '/posts/a-post/aaaaaaa', to: '/posts/a-post' },
      { from: '/posts/b-post/bbbbbbb', to: '/posts/b-post' },
    ]),
    '/posts/a-post/aaaaaaa /posts/a-post 302\n/posts/b-post/bbbbbbb /posts/b-post 302\n',
  )
  assert.equal(redirectsFile([]), '')
})

test('more redirects than Cloudflare reads fail', () => {
  const redirects = Array.from({ length: 2001 }, (_, index) => ({
    from: `/posts/a-post/${index}`,
    to: '/posts/a-post',
  }))

  assert.equal(redirectsFile(redirects.slice(1)).split('\n').length, 2001)
  assert.throws(() => redirectsFile(redirects), /2000 static redirects/)
})

const reactions = 'site:\n  bskyUri: at://did:plc:a/app.bsky.feed.post/b\n'

/** The SHAs of a post's versions, newest first */
async function versionsOf(repo: ReturnType<typeof repository>) {
  const history = await getCommitHistory('a-post', repo.options)
  return history.map(({ sha }) => sha)
}

test("a commit that only changes the site's keys is no version", async () => {
  const repo = repository()
  const first = repo.commit('feat: a post', { 'a-post.md': post('First') })
  repo.commit('chore: name the Bluesky post', {
    'a-post.md': post('First', reactions),
  })
  repo.push()
  assert.deepEqual(await versionsOf(repo), [first])

  repo.commit('chore: unlist the post', {
    'a-post.md': post('First', `${reactions}listed: false\n`),
  })
  repo.push()
  assert.deepEqual(await versionsOf(repo), [first])

  const second = repo.commit('fix: a word', {
    'a-post.md': post('Second', `${reactions}listed: false\n`),
  })
  repo.push()
  assert.deepEqual(await versionsOf(repo), [second, first])

  repo.commit('chore: list the post, name no Bluesky post', {
    'a-post.md': post('Second'),
  })
  repo.push()
  assert.deepEqual(await versionsOf(repo), [second, first])
})

test("a commit that changes the site's keys and a word is a version", async () => {
  const repo = repository()
  const first = repo.commit('feat: a post', { 'a-post.md': post('First') })
  const second = repo.commit('fix: a word, and the reactions', {
    'a-post.md': post('Second', reactions),
  })
  repo.push()

  assert.deepEqual(await versionsOf(repo), [second, first])
})

test("a change to a frontmatter key that is not the site's is a version", async () => {
  const repo = repository()
  const first = repo.commit('feat: a post', { 'a-post.md': post('First') })
  const second = repo.commit('fix: the subtitle', {
    'a-post.md': post('First', 'subtitle: Of a kind\n'),
  })
  repo.push()

  assert.deepEqual(await versionsOf(repo), [second, first])
})

test('a frontmatter that does not parse merges no versions', async () => {
  const repo = repository()
  const broken = 'tags: [unclosed\n'
  const first = repo.commit('feat: a post', {
    'a-post.md': post('First', broken),
  })
  const second = repo.commit('chore: the reactions, in a broken frontmatter', {
    'a-post.md': post('First', broken + reactions),
  })
  const third = repo.commit('fix: the frontmatter', {
    'a-post.md': post('First', reactions),
  })
  repo.push()

  assert.deepEqual(await versionsOf(repo), [third, second, first])
})

test("the site's keys set on a branch make no version once it is merged", async () => {
  const repo = repository()
  const first = repo.commit('feat: a post', { 'a-post.md': post('First') })
  repo.git('switch', '--quiet', '--create', 'reactions')
  repo.commit('chore: name the Bluesky post', {
    'a-post.md': post('First', reactions),
  })
  repo.git('switch', '--quiet', 'main')
  const second = repo.commit('fix: a word', { 'a-post.md': post('Second') })
  repo.git('merge', '--quiet', '--no-edit', 'reactions')
  repo.push()

  assert.deepEqual(await versionsOf(repo), [second, first])
  const merged = readFileSync(join(repo.cwd, 'posts', 'a-post.md'), 'utf8')
  assert.equal(merged, post('Second', reactions))
})

test('a merge that says what neither of its parents does is a version', async () => {
  const repo = repository()
  const subtitle = 'subtitle: Of a kind\n'
  const first = repo.commit('feat: a post', { 'a-post.md': post('First') })
  repo.git('switch', '--quiet', '--create', 'subtitle')
  const branch = repo.commit('fix: the subtitle', {
    'a-post.md': post('First', subtitle),
  })
  repo.git('switch', '--quiet', 'main')
  const main = repo.commit('fix: a word', { 'a-post.md': post('Second') })
  repo.git('merge', '--quiet', '--no-edit', 'subtitle')
  const merge = repo.git('rev-parse', 'HEAD')
  repo.push()

  const merged = readFileSync(join(repo.cwd, 'posts', 'a-post.md'), 'utf8')
  assert.equal(merged, post('Second', subtitle))
  const [latest, ...others] = await versionsOf(repo)
  assert.equal(latest, merge)
  // Both of the same second, or not: their order is git's
  assert.deepEqual(others.slice(0, 2).sort(), [branch, main].sort())
  assert.deepEqual(others.slice(2), [first])

  // No draft: the post is as its latest version has it
  repo.commit('feat: a bibliography', {
    'a-post.bib': bibliography('A title'),
  })
  repo.push()
  const [found] = await getPosts({
    ...repo.blogOptions,
    contentDir: join(repo.cwd, 'posts'),
  })
  assert.equal(found?.versions?.[0]?.sha, merge)
})

test('a merge that brings a post as a branch has it is no version', async () => {
  const repo = repository()
  const first = repo.commit('feat: a post', { 'a-post.md': post('First') })
  repo.git('switch', '--quiet', '--create', 'word')
  const second = repo.commit('fix: a word', { 'a-post.md': post('Second') })
  repo.git('switch', '--quiet', 'main')
  repo.commit('feat: another post', { 'another.md': post('Another') })
  repo.git('merge', '--quiet', '--no-edit', 'word')
  repo.push()

  assert.deepEqual(await versionsOf(repo), [second, first])
})

test('a merge that deletes a post is no version', async () => {
  const repo = repository()
  const first = repo.commit('feat: a post', { 'a-post.md': post('First') })
  repo.git('switch', '--quiet', '--create', 'other')
  const branch = repo.commit('fix: a word', { 'a-post.md': post('Second') })
  repo.git('switch', '--quiet', 'main')
  const main = repo.commit('fix: the subtitle', {
    'a-post.md': post('First', 'subtitle: Of a kind\n'),
  })
  repo.git('merge', '--quiet', '--no-commit', 'other')
  repo.git('rm', '--quiet', '--force', 'posts/a-post.md')
  repo.git('commit', '--quiet', '--message', 'chore: unpublish a post')
  // It was the only file of the directory
  mkdirSync(join(repo.cwd, 'posts'), { recursive: true })
  const again = repo.commit('feat: publish a post again', {
    'a-post.md': post('Again'),
  })
  repo.push()

  const [latest, ...others] = await versionsOf(repo)
  assert.equal(latest, again)
  assert.deepEqual(others.sort(), [first, branch, main].sort())
})

test('a post added again as it was is a version', async () => {
  const repo = repository()
  const first = repo.commit('feat: a post', { 'a-post.md': post('First') })
  repo.commit('chore: unpublish a post', { 'a-post.md': null })
  const again = repo.commit('feat: publish a post again', {
    'a-post.md': post('First', reactions),
  })
  repo.push()

  assert.deepEqual(await versionsOf(repo), [again, first])
})

test("a post shows its latest version, whatever the site's keys say since", async () => {
  const repo = repository()
  const sha = repo.commit('feat: a post', {
    'a-post.md': post('First'),
    'a-post.bib': bibliography('A title'),
  })
  repo.commit('chore: name the Bluesky post', {
    'a-post.md': post('First', reactions),
  })
  repo.push()
  const from = `/posts/a-post/${sha.slice(0, 7)}`
  const redirects = [
    { from, to: '/posts/a-post' },
    { from: `${from}/snippets/ex-a`, to: '/posts/a-post/snippets/ex-a' },
  ]
  const options = { ...repo.blogOptions, contentDir: join(repo.cwd, 'posts') }
  const deploy = {
    ...options,
    versioning: { ...repo.options, published: true },
  }

  const [found] = await getPosts(deploy)
  assert.ok(found)
  assert.equal(
    found.frontmatter.site?.bskyUri,
    'at://did:plc:a/app.bsky.feed.post/b',
  )
  assert.deepEqual(
    found.versions?.map((version) => version.sha),
    [sha],
  )
  assert.deepEqual(await redirectsOf(repo), redirects)

  // Not committed: no draft, for the post says the same, but not deployed
  writeFileSync(
    join(repo.cwd, 'posts', 'a-post.md'),
    post('First', `${reactions}listed: false\n`),
  )
  const [edited] = await getPosts(options)
  assert.ok(edited)
  assert.deepEqual(
    edited.versions?.map((version) => version.sha),
    [sha],
  )
  assert.deepEqual(await redirectsOf(repo), redirects)
  await assert.rejects(getPosts(deploy), /commit and push[^]*posts\/a-post\.md/)
})

test("the site's keys are taken out of a frontmatter, and nothing else", () => {
  const without = (yaml: string, text = 'Text.\n') =>
    withoutSiteKeys(`---\n${yaml}---\n${text}`)
  const left = (yaml: string, text = 'Text.\n') => `---\n${yaml}---\n${text}`

  // Wherever they are, and however many lines they take
  assert.equal(without('title: A\nlisted: false\n'), left('title: A\n'))
  assert.equal(
    without('site:\n  a: b\n  c:\n    d: e\ntitle: A\n'),
    left('title: A\n'),
  )
  assert.equal(without('listed: true\n'), left(''))
  // The card, its image and its text alternative
  assert.equal(
    without('thumbnail: /a.png\ntitle: A\nsite:\n  thumbnailAlt: An image\n'),
    left('title: A\n'),
  )
  assert.equal(without('site: { a: b }\ntitle: A\n'), left('title: A\n'))

  // The rest to the letter: its comments, its order, its quotes
  const rest = '# Why\ntitle: "A"\ndate: 2026-11-25\n'
  assert.equal(without(`${rest}listed: false\n`), left(rest))

  // What only looks like one of them
  for (const same of [
    'title: A\nsiteName: b\n',
    'title: A\noptions:\n  listed: false\n',
    'title: |\n  site: a\n',
  ]) {
    assert.equal(without(same), left(same))
  }
  const body = 'listed: false\n\n---\nsite: a\n---\n'
  assert.equal(without('title: A\n', body), left('title: A\n', body))
  assert.equal(withoutSiteKeys(body), body)

  // What cannot be taken out for sure: the text as it is
  for (const same of [
    // Not YAML, or a key twice
    'tags: [unclosed\nlisted: false\n',
    'listed: false\nlisted: true\n',
    // Not a mapping of lines
    '{ title: A, listed: false }\n',
    // A key that is written otherwise, next to one that is not
    '"site": a\nlisted: false\n',
    // What another key refers to
    'site: &a b\ntitle: *a\n',
  ]) {
    assert.equal(without(same), left(same))
  }
})

test('a post moved into a folder keeps its versions, and the move is none', async () => {
  const repo = repository()
  const first = repo.commit('feat: a post', {
    'a-post.md': post('First'),
    'a-post.bib': bibliography('A first title'),
  })
  const moved = repo.commit('refactor: a post of its own folder', {
    'a-post.md': null,
    'a-post.bib': null,
    'a-post/index.md': post('First'),
    'a-post/a-post.bib': bibliography('A first title'),
  })
  const edited = repo.commit('fix: a word', {
    'a-post/index.md': post('Second'),
  })
  repo.push()

  const history = await getCommitHistory('a-post', repo.options)
  assert.deepEqual(
    history.map(({ sha, path }) => ({ sha, path })),
    [
      { sha: edited, path: 'a-post/index.md' },
      { sha: first, path: 'a-post.md' },
    ],
  )
  assert.ok(!history.some((version) => version.sha === moved))

  // Each version is read where the post was, with its bibliography beside it
  const before = await getPostAtVersion(
    'a-post',
    first.slice(0, 7),
    repo.blogOptions,
  )
  const after = await getPostAtVersion(
    'a-post',
    edited.slice(0, 7),
    repo.blogOptions,
  )
  assert.ok(before?.content.includes('<p>First</p>'))
  assert.ok(before?.content.includes('A first title'))
  assert.ok(after?.content.includes('<p>Second</p>'))
  assert.ok(after?.content.includes('A first title'))
})

test('a post moved into a folder and edited in the same commit is a version', async () => {
  const repo = repository()
  repo.commit('feat: a post', {
    'a-post.md': post('First'),
    'a-post.bib': bibliography('A title'),
  })
  const moved = repo.commit('feat: a post of its own folder, edited', {
    'a-post.md': null,
    'a-post.bib': null,
    'a-post/index.md': post('Second'),
    'a-post/a-post.bib': bibliography('A title'),
  })
  repo.push()

  const [latest] = await getCommitHistory('a-post', repo.options)
  assert.equal(latest.sha, moved)
  assert.equal(latest.path, 'a-post/index.md')
})

test('the posts of a directory are its files and its folders that have an index', async () => {
  const repo = repository()
  repo.commit('feat: posts', {
    'a-post.md': post('A file'),
    'a-post.bib': bibliography('A title'),
    'a-folder/index.md': post('A folder', '').replace('a-post.bib', 'refs.bib'),
    'a-folder/refs.bib': bibliography('A title of its own'),
    'not-a-post/notes.txt': 'No index here.',
  })
  repo.push()

  const posts = await getPosts({
    ...repo.blogOptions,
    contentDir: join(repo.cwd, 'posts'),
  })
  assert.deepEqual(posts.map((post) => post.slug).sort(), [
    'a-folder',
    'a-post',
  ])
  const folder = posts.find((post) => post.slug === 'a-folder')
  assert.ok(folder?.content.includes('A title of its own'))
  assert.equal(folder?.versions?.[0]?.path, 'a-folder/index.md')
})

test('a post that is both a file and a folder fails the build', async () => {
  const repo = repository()
  repo.commit('feat: a post twice', {
    'a-post.md': post('A file'),
    'a-post/index.md': post('A folder'),
    'a-post.bib': bibliography('A title'),
    'a-post/a-post.bib': bibliography('A title'),
  })
  repo.push()

  await assert.rejects(
    getPosts({ ...repo.blogOptions, contentDir: join(repo.cwd, 'posts') }),
    /Post "a-post" is both a-post\/index\.md and a-post\.md: keep one|Post "a-post" is both a-post\.md and a-post\/index\.md: keep one/,
  )
})
