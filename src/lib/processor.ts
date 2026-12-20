import { isDeepStrictEqual } from 'node:util'

import rehypeShikiFromHighlighter from '@shikijs/rehype/core'
import { transformerNotationDiff } from '@shikijs/transformers'
import type { Root } from 'hast'
import { validatePageFrontmatter, type PageFrontmatter } from 'myst-frontmatter'
import { mystParse } from 'myst-parser'
import { formatHtml, mystToHast } from 'myst-to-html'
import {
  basicTransformationsPlugin,
  DOITransformer,
  enumerateTargetsPlugin,
  getFrontmatter,
  GithubTransformer,
  inlineMathSimplificationPlugin,
  linksPlugin,
  ReferenceState,
  resolveReferencesPlugin,
  RRIDTransformer,
  WikiTransformer,
} from 'myst-transforms'
import rehypeAutolinkHeadings from 'rehype-autolink-headings'
import rehypeExternalLinks from 'rehype-external-links'
import rehypeKatex from 'rehype-katex'
import rehypeParse from 'rehype-parse'
import rehypeStringify from 'rehype-stringify'
import {
  bundledLanguages,
  createHighlighter,
  createJavaScriptRegexEngine,
  type Highlighter,
} from 'shiki'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'
import { VFile } from 'vfile'

import { defaultOptions, type BlogOptions } from './blogData.ts'
import {
  citationsTransform,
  loadBibliography,
  rehypeReferences,
  type LoadFile,
} from './citations.ts'
import {
  captionNumber,
  crossReferencesTransform,
  reportMessages,
} from './crossReferences.ts'
import { anchorSign, rehypeIds } from './ids.ts'
import { imageLinks, zoomTransform } from './imageLinks.ts'
import {
  bskyPostDirective,
  marginNoteDirective,
  resolveNetworkPosts,
  xPostDirective,
  type FetchJson,
  type LoadCopy,
  type SaveCopy,
} from './networkPosts.ts'
import {
  quoteDirective,
  quotesTransform,
  resolveQuotes,
  type FetchPage,
} from './quotes.ts'
import { resolveRichLinks, type FetchText } from './richLinks.ts'
import { snippetDirective, snippetsTransform } from './snippets.ts'
import {
  rehypeTableOfContents,
  type TableOfContentsEntry,
} from './tableOfContents.ts'

export type ParseOptions = Pick<
  BlogOptions,
  'highlighter' | 'defaultAuthors'
> & {
  /** Reads the files a post refers to: the bibliographies it lists */
  loadFile?: LoadFile
  /** The address of the post, which the pages of its snippets are under */
  address?: string
  /** Reads a page of the web: the one a quote is read from */
  fetchPage?: FetchPage
  /**
   * Asks an address for JSON: the one a post of Bluesky or of X is read
   * from, and the records of the pages the post links to
   */
  fetchJson?: FetchJson
  /** Reads an address as text: the publication a domain declares */
  fetchText?: FetchText
  /** Reads the copy of a post of Bluesky or of X, from the posts' directory */
  loadCopy?: LoadCopy
  /** Writes the copy a post of Bluesky or of X wants and does not have */
  saveCopy?: SaveCopy
  /** Fails on a post of Bluesky or of X that wants a copy and has none */
  requireCopies?: boolean
}

/**
 * A post's frontmatter: MyST's, and what the site adds to it.
 */
export type PostFrontmatter = PageFrontmatter & {
  /**
   * `false` keeps the post out of the listings and the feeds. Its pages are
   * built all the same.
   */
  listed?: boolean
}

/**
 * The keys of a post's frontmatter that say what the site does with the post
 * and nothing of what the post says: `site.bskyUri`, `site.documentUri`,
 * `listed`, and its card, `thumbnail` with `site.thumbnailAlt`
 * (`postCard.ts`). A commit that changes nothing else makes no version of the
 * post.
 */
export const SITE_KEYS = [
  'site',
  'listed',
  'thumbnail',
] as const satisfies (keyof PostFrontmatter)[]

interface Message {
  property: string
  message: string
}

export interface Messages {
  errors?: Message[]
  warnings?: Message[]
}

const highlighters = new Map<string, Promise<Highlighter>>()

/**
 * Share a highlighter per theme set. Load grammars as posts need them.
 *
 * Shiki's default Oniguruma engine decodes its WASM binary at module scope,
 * which workerd rejects ("Disallowed operation called within global scope"),
 * so the versioned-post SSR route could not render. The JavaScript regex
 * engine needs no WASM and runs in both Node and workerd.
 */
function getHighlighter(
  themes: ParseOptions['highlighter']['themes'],
): Promise<Highlighter> {
  const themeNames = Object.values(themes)
  const key = themeNames.join('|')
  let highlighter = highlighters.get(key)
  if (!highlighter) {
    highlighter = createHighlighter({
      themes: themeNames,
      langs: [],
      engine: createJavaScriptRegexEngine(),
    })
    highlighters.set(key, highlighter)
  }
  return highlighter
}

/*
 * MyST's packages are typed against unified 10 and vfile 5, and the site runs
 * unified 11 and vfile 6: the objects are the ones MyST expects, their types
 * are not. These two are where that is said, and nowhere else.
 */

/** A file, as MyST's types want one */
// oxlint-disable-next-line typescript/no-explicit-any
const mystFile = (file: VFile): any => file

/** A pipeline that takes MyST's plugins */
// oxlint-disable-next-line typescript/no-explicit-any
const mystPipeline = (): any => unified()

/**
 * Parses a post into its tree and its raw frontmatter. `citations` turns on
 * the `@key` and `[@key]` citation syntax; the `{cite}` roles always parse.
 */
function parseMyst(text: string, citations: boolean) {
  const file = new VFile()
  const mdast = mystParse(text, {
    markdownit: { linkify: true },
    extensions: { citations },
    directives: [
      snippetDirective,
      quoteDirective,
      bskyPostDirective,
      xPostDirective,
      marginNoteDirective,
    ],
    vfile: mystFile(file),
  })
  imageLinks(mdast, file)
  const { frontmatter } = getFrontmatter(mystFile(new VFile()), mdast, {
    propagateTargets: true,
  })
  return { mdast, frontmatter, file }
}

/** What YAML says as a frontmatter, or undefined when it does not parse */
export function readFrontmatter(
  yaml: string,
): Record<string, unknown> | undefined {
  const file = new VFile()
  // What MyST's parser makes of a frontmatter
  const mdast = {
    type: 'root',
    children: [{ type: 'code', lang: 'yaml', value: yaml }],
  } as ReturnType<typeof mystParse>
  const { frontmatter } = getFrontmatter(mystFile(file), mdast, {
    propagateTargets: false,
  })
  return file.messages.length === 0 ? { ...frontmatter } : undefined
}

// Closed by the first line that could close it for MyST, whatever its length
export const FRONTMATTER = /^---\n([^]*?\n) {0,3}-{3,}[ \t]*(?:\n|$)/

/**
 * A post's text without the lines of `SITE_KEYS` in its frontmatter: what two
 * texts are compared by, to tell whether the post says the same. The rest is
 * kept to the letter.
 *
 * The text is given back whole when the keys cannot be taken out of it for
 * sure: the frontmatter does not parse, or what is left of it does not say
 * what it said but these keys. Two texts are then the same only if they are
 * to the letter.
 */
export function withoutSiteKeys(text: string): string {
  const yaml = FRONTMATTER.exec(text)?.[1]
  if (yaml === undefined) return text

  let ofSiteKey = false
  const kept = yaml
    .split('\n')
    .filter((line) => {
      // An indented line belongs to the key before it
      if (!/^[ \t]/.test(line)) {
        ofSiteKey = SITE_KEYS.some((key) => line.startsWith(`${key}:`))
      }
      return !ofSiteKey
    })
    .join('\n')

  const expected = readFrontmatter(yaml)
  if (!expected) return text
  for (const key of SITE_KEYS) delete expected[key]
  if (!isDeepStrictEqual(readFrontmatter(kept), expected)) return text

  const start = '---\n'
  return start + kept + text.slice(start.length + yaml.length)
}

async function parse(text: string, options: ParseOptions) {
  // An @ is text, as in CommonMark, unless the post lists a bibliography:
  // only then do `@key` and `[@key]` cite. The frontmatter that says so is
  // only known once the post is parsed, hence the second parse.
  let parsed = parseMyst(text, false)
  // `listed` is the site's own key: MyST's validation would drop it with a
  // warning, so it is taken out first.
  const { listed, ...rawPageFrontmatter } = parsed.frontmatter
  if (listed !== undefined && typeof listed !== 'boolean') {
    throw new Error(
      `"listed" is true or false in a post's frontmatter, not ${JSON.stringify(listed)}`,
    )
  }

  const messages: Messages = {}
  const frontmatter: PostFrontmatter = validatePageFrontmatter(
    {
      authors: options.defaultAuthors,
      ...rawPageFrontmatter,
    },
    { property: 'frontmatter', messages },
  )
  if (listed !== undefined) frontmatter.listed = listed

  const bibliography = frontmatter.bibliography ?? []
  if (bibliography.length > 0) {
    parsed = parseMyst(text, true)
  }
  const { mdast } = parsed
  reportMessages(parsed.file, messages)
  // These directives own separate nodes. Keep their diagnostics in the same
  // order even when the social networks answer before the quoted pages.
  const networkMessages: Messages = {}
  await Promise.all([
    resolveQuotes(mdast, messages, options.fetchPage),
    resolveNetworkPosts(mdast, networkMessages, {
      fetchJson: options.fetchJson,
      loadCopy: options.loadCopy,
      saveCopy: options.saveCopy,
      requireCopies: options.requireCopies,
    }),
  ])
  if (networkMessages.warnings) {
    messages.warnings ??= []
    messages.warnings.push(...networkMessages.warnings)
  }
  const citationRenderers = await loadBibliography(
    bibliography,
    options.loadFile,
  )

  const linkTransforms = [
    new WikiTransformer(),
    new GithubTransformer(),
    new DOITransformer(),
    new RRIDTransformer(),
  ]

  // For the mdast that we show, duplicate, strip positions and dump to yaml
  // Also run some of the transforms, like the links
  const mdastPre = JSON.parse(JSON.stringify(mdast))
  const file = new VFile()
  const state = new ReferenceState('', {
    frontmatter,
    vfile: mystFile(file),
  })
  mystPipeline()
    .use(basicTransformationsPlugin, {})
    .use(inlineMathSimplificationPlugin)
    .use(enumerateTargetsPlugin, { state })
    .use(linksPlugin, { transformers: linkTransforms })
    .use(resolveReferencesPlugin, { state })
    .runSync(mdastPre, file)

  reportMessages(file, messages)
  // Once MyST has written its short links (`wiki:`, `doi:`, `owner/repo#1`)
  // as the addresses they lead to
  await resolveRichLinks(mdastPre, messages, {
    fetchPage: options.fetchPage,
    fetchJson: options.fetchJson,
    fetchText: options.fetchText,
  })
  crossReferencesTransform(mdastPre)
  zoomTransform(mdastPre)
  const snippets = snippetsTransform(mdastPre, options.address)
  quotesTransform(mdastPre)

  const references = citationsTransform(mdastPre, citationRenderers, messages)

  visit(mdastPre, (n) => delete (n as { position?: unknown }).position)
  // The renderer of `mystToHtml`, without the transforms it runs first: they
  // number, title and resolve a second time what MyST's own have just done
  // above, which showed the title of a callout twice.
  const toHtml = mystPipeline()
    .use(mystToHast, { allowDangerousHtml: true, handlers: { captionNumber } })
    .use(formatHtml)
    .use(rehypeStringify, { allowDangerousHtml: true })
  const htmlString = (
    toHtml.stringify(toHtml.runSync(mdastPre)) as string
  ).trim()

  const highlighter = await getHighlighter(options.highlighter.themes)
  const tableOfContents: TableOfContentsEntry[] = []

  const r = await unified()
    .use(rehypeParse, { fragment: true })
    .use(() => async (tree: Root) => {
      // Leave unrecognised languages untouched, as rehype-shiki does.
      const languages = new Set<string>()
      visit(tree, 'element', (node) => {
        if (node.tagName !== 'code') return
        const classes = node.properties.className
        if (!Array.isArray(classes)) return
        for (const name of classes) {
          if (typeof name === 'string' && name.startsWith('language-')) {
            languages.add(name.slice('language-'.length))
          }
        }
      })
      const loaded = new Set(highlighter.getLoadedLanguages())
      const missing = [...languages].filter(
        (lang): lang is keyof typeof bundledLanguages =>
          !loaded.has(lang) && Object.hasOwn(bundledLanguages, lang),
      )
      if (missing.length) await highlighter.loadLanguage(...missing)
    })
    .use(rehypeShikiFromHighlighter, highlighter, {
      ...options.highlighter,
      // Says a block's language (`language-ts`) to what reads the HTML alone
      addLanguageClass: true,
      transformers: [transformerNotationDiff()],
    })
    .use(rehypeReferences, references)
    .use(rehypeExternalLinks, { rel: ['noopener'] })
    .use(rehypeKatex)
    // After the references, which add a section, and after KaTeX, which
    // says what of a formula is read
    .use(rehypeTableOfContents, tableOfContents)
    .use(rehypeIds, messages)
    .use(rehypeAutolinkHeadings, {
      behavior: 'append',
      content() {
        return anchorSign()
      },
    })
    .use(rehypeStringify)
    .process(htmlString)

  const html = r.value as string

  return { frontmatter, html, messages, snippets, tableOfContents }
}

export default async function processor(
  content: string,
  options: ParseOptions = defaultOptions,
) {
  return await parse(content, options)
}
