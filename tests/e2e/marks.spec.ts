import type { MentionsAnswer } from '../../src/lib/mentions'
import annotations from '../fixtures/mentions/fixture-annotations-post.json' with { type: 'json' }
import fixture from '../fixtures/mentions/fixture-post.json' with { type: 'json' }
import { expect, skipWithoutFixturePosts, test, type Page } from './fixtures'

// The count of the annotations under the post, which opens their list
const ANNOTATIONS = '#reactions button[aria-controls="reactions-annotations"]'

const SLUG = 'fixture-post'
const POST = `/posts/${SLUG}`
const SITE = 'did:plc:site'

/**
 * The site's answer, which the dev server also serves with `MENTIONS_DIR`
 * (`astro-dev-fixtures`). Which passages are marked is the endpoint's rule,
 * tested with it; the page marks what it is told. Of those marked, a
 * stranger's and a reader's overlap the site's own words, a reader picks
 * out the very words of another of the site's, one is no longer in the
 * post, one is found first in the title, one is a link and one a snippet's
 * button, which is not painted; a followed account's is not marked.
 */
const answer = fixture as MentionsAnswer

/** The words painted under a highlight, their spaces plain */
function painted(page: Page, name: string) {
  return page.evaluate((name) => {
    const marks = CSS.highlights.get(name)
    return marks
      ? ([...marks] as Range[]).map((range) =>
          range.toString().replace(/\s/g, ' '),
        )
      : []
  }, name)
}

/**
 * The words painted as marks, in the order they were found, their spaces
 * plain (a reference's number is after a no-break space)
 */
function markedWords(page: Page) {
  return painted(page, 'passage-marks')
}

/** The middle of the first line of marked words, in the window */
async function middleOf(page: Page, words: string) {
  return page.evaluate((words) => {
    const marks = [...(CSS.highlights.get('passage-marks') ?? [])] as Range[]
    const range = marks.find(
      (mark) => mark.toString().replace(/\s/g, ' ') === words,
    )
    if (!range) throw new Error(`${words} is not marked`)
    range.startContainer.parentElement?.scrollIntoView({ block: 'center' })
    const rect = range.getClientRects()[0]
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  }, words)
}

const panel = (page: Page) => page.locator('.passage-panel')

test.describe('Marked passages', () => {
  test.beforeEach(async ({ page }) => {
    skipWithoutFixturePosts()
    await page.route(`**/api/mentions/${SLUG}`, (route) =>
      route.fulfill({ json: answer }),
    )
  })

  test('the words of the passages marked are painted, and no others', async ({
    page,
  }) => {
    const errors: Error[] = []
    page.on('pageerror', (error) => errors.push(error))
    await page.goto(POST)

    await expect
      .poll(() => markedWords(page))
      .toEqual([
        'shows its date and its reading time',
        'its reading time',
        'date and its reading',
        'Example 1',
        'cites the works of its bibliography',
        'cites the works of its bibliography',
      ])
    // Every passage shown is still listed under the post
    await expect(page.locator(ANNOTATIONS)).toHaveText('10 annotations')
    expect(errors).toEqual([])
  })

  test('words more passages pick out are painted a step stronger', async ({
    page,
  }) => {
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(6)
    // Three passages on "its reading", two on what one other shares with it;
    // the very same words twice are two deep from end to end
    expect(await painted(page, 'passage-marks-2')).toEqual([
      'date and ',
      ' time',
      'cites the works of its bibliography',
    ])
    expect(await painted(page, 'passage-marks-3')).toEqual(['its reading'])
  })

  test("the post's markup and text are the same with marks", async ({
    page,
  }) => {
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(6)
    const marked = await page.locator('.post-content').innerHTML()
    const copied = await page.evaluate(() => {
      const paragraph = [...document.querySelectorAll('.post-content p')].find(
        (element) => element.textContent?.includes('its reading time'),
      )!
      getSelection()!.selectAllChildren(paragraph)
      return getSelection()!.toString()
    })
    expect(copied).toBe('A post shows its date and its reading time.')

    await page.unroute(`**/api/mentions/${SLUG}`)
    await page.goto(POST)
    await expect(page.locator('.post-content')).toBeVisible()
    expect(await markedWords(page)).toEqual([])
    expect(await page.locator('.post-content').innerHTML()).toBe(marked)
  })

  test('a press on a mark says who picked the words out', async ({ page }) => {
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(6)

    // Words within those of two other records: the three are listed
    const { x, y } = await middleOf(page, 'its reading time')
    const scrolled = await page.evaluate(() => scrollY)
    await page.mouse.click(x, y)
    await expect(
      page.getByRole('dialog', { name: 'Annotations of these words' }),
    ).toBeVisible()
    // It takes the focus, as a dialog does, itself rather than its close
    // button, and the page stays where it is
    await expect(panel(page)).toBeFocused()
    expect(await page.evaluate(() => scrollY)).toBe(scrolled)
    await page.keyboard.press('Tab')
    await expect(
      panel(page).getByRole('button', { name: 'Close' }),
    ).toBeFocused()
    await expect(panel(page).locator('li')).toHaveCount(3)
    await expect(panel(page)).toContainText(
      'Worth keeping in mind for the next post.',
    )
    await expect(panel(page)).toContainText('the bit that convinced me')
    await expect(panel(page)).toContainText('side by side')
    await expect(
      panel(page).getByRole('link', { name: 'margin.at' }).first(),
    ).toHaveAttribute('href', `https://margin.at/at/${SITE}/own`)
    // Under the words pressed
    const box = await panel(page).boundingBox()
    expect(box!.y).toBeGreaterThan(y)
    // The words the three share keep the accent while it is open
    const accented = () => painted(page, 'passage-marks-hover')
    await page.mouse.move(1, 1)
    await expect.poll(accented).toEqual(['its reading'])
    // A record of the panel under the mouse shows its own words, whole
    await panel(page)
      .locator('li', { hasText: 'Worth keeping in mind' })
      .hover()
    await expect.poll(accented).toEqual(['shows its date and its reading time'])
    await page.mouse.move(1, 1)
    await expect.poll(accented).toEqual(['its reading'])

    await panel(page).getByRole('button', { name: 'Close' }).click()
    await expect(panel(page)).toBeHidden()
    await expect.poll(accented).toEqual([])

    // Before the words of the other record: only the site's own
    const { y: line } = await middleOf(
      page,
      'shows its date and its reading time',
    )
    const start = await page.evaluate(() => {
      const range = [...CSS.highlights.get('passage-marks')!][0] as Range
      return range.getClientRects()[0].left + 4
    })
    await page.mouse.click(start, line)
    await expect(panel(page).locator('li')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(panel(page)).toBeHidden()

    // Beside the mark, past the end of its line: nothing
    const paragraph = page.locator('.post-content p', {
      hasText: 'its reading time',
    })
    const right = await paragraph.boundingBox()
    await page.mouse.click(right!.x + right!.width - 2, line)
    await expect(panel(page)).toBeHidden()
  })

  test('a link in a mark does what it does, and a button has none', async ({
    page,
  }) => {
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(6)

    // The button's words are picked out, and not painted: it only presses
    await page.locator('#fixture-press').click()
    await expect(page.locator('#fixture-pressed')).toHaveText('1')
    await expect(panel(page)).toBeHidden()

    const link = await middleOf(page, 'Example 1')
    await page.mouse.click(link.x, link.y)
    await expect(page).toHaveURL(/#ex-fixture$/)
    await expect(panel(page)).toBeHidden()
  })

  test('selecting marked text opens nothing', async ({ page }) => {
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(6)

    const { x, y } = await middleOf(page, 'its reading time')
    await page.mouse.move(x - 40, y)
    await page.mouse.down()
    await page.mouse.move(x + 20, y, { steps: 5 })
    await page.mouse.up()
    expect(
      await page.evaluate(() => getSelection()?.toString().length),
    ).toBeGreaterThan(0)
    await expect(panel(page)).toBeHidden()
  })

  test('a record of the panel is replied to and shared where it is read', async ({
    page,
  }) => {
    // No sheet to share by: the link is copied
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'share', { value: undefined })
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text: string) => {
            ;(window as unknown as { copied: string }).copied = text
          },
        },
      })
    })
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(6)

    const { x, y } = await middleOf(page, 'its reading time')
    await page.mouse.click(x, y)
    const own = panel(page).locator('li', { hasText: 'Worth keeping in mind' })
    // An annotation is replied to where it is read
    await expect(own.getByRole('link', { name: 'Reply' })).toHaveAttribute(
      'href',
      `https://margin.at/at/${SITE}/own`,
    )
    await own.getByRole('button', { name: 'Share' }).click()
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { copied?: string }).copied),
      )
      .toBe(`https://margin.at/at/${SITE}/own`)
    await expect(page.locator('.passage-toast')).toHaveText('Link copied')
  })

  test('a record whose author wrote nothing says it is a highlight', async ({
    page,
  }) => {
    const json = structuredClone(answer)
    const highlight = json.listed.find(
      (entry) => entry.text === 'Worth keeping in mind for the next post.',
    )
    // Neither words nor a motivation of its own
    if (highlight) {
      delete highlight.text
      delete highlight.motivation
    }
    await page.route(`**/api/mentions/${SLUG}`, (route) =>
      route.fulfill({ json }),
    )
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(6)

    const { x, y } = await middleOf(page, 'its reading time')
    await page.mouse.click(x, y)
    const own = panel(page).locator('li', {
      has: page.locator(`a[href="https://margin.at/at/${SITE}/own"]`),
    })
    await expect(own.locator('.record-kind')).toHaveText('Highlighted')
    // The others keep their words
    await expect(panel(page).locator('.record-kind')).toHaveCount(1)

    // A highlight is annotated where it is read; an annotation replied to
    await expect(own.locator('.record-actions a')).toHaveText('Annotate')
    const liked = panel(page).locator('li', {
      has: page.locator(
        'a[href="https://margin.at/at/did:plc:stranger/liked"]',
      ),
    })
    await expect(liked.locator('.record-actions a')).toHaveText('Reply')
  })

  test('the list says which words the post no longer has, and leads to where they were picked out', async ({
    page,
  }) => {
    await page.goto(POST)
    const list = page.locator('#reactions .post-mention-passages')
    await page.locator(ANNOTATIONS).click()
    const quote = (words: string) =>
      list.locator('blockquote', { hasText: words })

    // The words of a record on the post's page lead to them on this page
    await expect(
      quote('shows its date and its reading time').getByRole('link'),
    ).toHaveAttribute(
      'href',
      '#:~:text=shows%20its%20date%20and%20its%20reading%20time',
    )
    // Words edited out since: the record named a version, which has them
    await expect(quote('words the post no longer has')).toContainText(
      'No longer in the post',
    )
    await expect(
      quote('words the post no longer has').getByRole('link'),
    ).toHaveAttribute(
      'href',
      `${POST}/0123456789abcdef0123456789abcdef01234567#:~:text=words%20the%20post%20no%20longer%20has`,
    )
    // Words found first in the title are still the post's
    await expect(list.locator('.passage-missing')).toHaveCount(1)
    // The records the site's account likes show it, the site's own do not
    await expect(list.getByTitle('Liked by site')).toHaveCount(3)
    // What they are, how many are marked, and where every mention is
    await expect(list.locator('.passage-about')).toContainText(
      '6 of them are marked in the text.',
    )
    await expect(
      list
        .locator('.passage-about')
        .getByRole('link', { name: 'All 18 mentions' }),
    ).toHaveAttribute('href', `${POST}/mentions`)
  })

  test('the annotations can be hidden, all of them, and shown again', async ({
    page,
  }) => {
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(6)

    const { x, y } = await middleOf(page, 'its reading time')
    await page.mouse.click(x, y)
    await panel(page).getByRole('button', { name: 'Hide annotations' }).click()
    await expect(panel(page)).toBeHidden()
    await expect(page.locator('html')).toHaveAttribute(
      'data-reading-annotations',
      'hidden',
    )
    await expect.poll(() => markedWords(page)).toEqual([])
    // The toast undoes it, then hide them again
    const toast = page.locator('.passage-toast')
    await expect(toast).toContainText('Annotations hidden')
    await toast.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => markedWords(page)).toHaveLength(6)
    await expect(toast).toBeHidden()
    // Its button under the window, the panel scrolled the page to reach it
    const again = await middleOf(page, 'its reading time')
    await page.mouse.click(again.x, again.y)
    await panel(page).getByRole('button', { name: 'Hide annotations' }).click()
    await expect.poll(() => markedWords(page)).toEqual([])
    // Nothing to press where a mark was; the list under the post stays
    await page.mouse.click(x, y)
    await expect(panel(page)).toBeHidden()
    await expect(page.locator(ANNOTATIONS)).toHaveText('10 annotations')

    // The reading settings say so, and turn them back on
    await page.getByRole('button', { name: 'Reading settings' }).click()
    const menu = page.locator('#reading-settings')
    const hidden = menu.getByRole('radio', { name: 'Hidden', exact: true })
    const shown = menu.getByRole('radio', { name: 'Shown', exact: true })
    await expect(hidden).toBeChecked()
    await menu
      .locator('label')
      .filter({ has: page.getByRole('radio', { name: 'Shown', exact: true }) })
      .click()
    await expect(shown).toBeChecked()
    await expect.poll(() => markedWords(page)).toHaveLength(6)
    await expect(page.locator('html')).not.toHaveAttribute(
      'data-reading-annotations',
    )
  })

  test('the margin says where the marks are, hidden or not', async ({
    page,
  }) => {
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(6)
    // The bar beside the line of the three records, out of the post's text
    const index = await page.evaluate(() => {
      const range = [...CSS.highlights.get('passage-marks')!][0] as Range
      const line = range.getClientRects()[0]
      return [...document.querySelectorAll('.passage-gutter-bar')].findIndex(
        (bar) => {
          const rect = bar.getBoundingClientRect()
          return rect.top <= line.top && rect.bottom >= line.bottom
        },
      )
    })
    expect(index).toBeGreaterThanOrEqual(0)
    await expect(page.locator('.post-content .passage-gutter-bar')).toHaveCount(
      0,
    )
    const bar = page.locator('.passage-gutter-bar').nth(index)

    // Hidden, the bar stays and opens the panel, which shows them again
    await page.addInitScript(() =>
      localStorage.setItem('reading-annotations', 'hidden'),
    )
    await page.reload()
    await expect(page.locator('.passage-gutter-bar')).not.toHaveCount(0)
    expect(await markedWords(page)).toEqual([])
    await bar.click()
    await expect(panel(page).locator('li')).toHaveCount(3)
    // The words of its records show while the panel is open, and only then
    await expect
      .poll(() => painted(page, 'passage-marks-hover'))
      .toEqual([
        'shows its date and its reading time',
        'its reading time',
        'date and its reading',
      ])
    await page.keyboard.press('Escape')
    await expect.poll(() => painted(page, 'passage-marks-hover')).toEqual([])
    await bar.click()
    await panel(page).getByRole('button', { name: 'Show annotations' }).click()
    await expect(panel(page)).toBeHidden()
    await expect.poll(() => markedWords(page)).toHaveLength(6)
  })

  test('a bar of the margin opens its annotations from the keyboard', async ({
    page,
  }) => {
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(6)

    // Named by how many records it holds and their first words
    const bar = page.getByRole('button', {
      name: '3 annotations of “shows its date and its reading time”',
    })
    await bar.focus()
    await page.keyboard.press('Enter')
    await expect(panel(page)).toBeFocused()
    await expect(panel(page).locator('li')).toHaveCount(3)
    // Closed, the focus is back on the bar
    await page.keyboard.press('Escape')
    await expect(panel(page)).toBeHidden()
    await expect(bar).toBeFocused()
  })

  test("the panel's help leads to the reading settings", async ({ page }) => {
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(6)
    const { x, y } = await middleOf(page, 'its reading time')
    await page.mouse.click(x, y)

    const help = panel(page).getByRole('button', {
      name: 'About annotations',
    })
    await help.click()
    await expect(help).toHaveAttribute('aria-expanded', 'true')
    await panel(page)
      .getByRole('button', { name: 'Open the reading settings' })
      .click()
    await expect(page.locator('#reading-settings')).toBeVisible()
    await expect(panel(page)).toBeHidden()
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  })

  test('hidden annotations stay hidden on the next page', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('reading-annotations', 'hidden'),
    )
    await page.goto(POST)
    await expect(page.locator(ANNOTATIONS)).toHaveText('10 annotations')
    expect(await markedWords(page)).toEqual([])
  })
})

test.describe('The annotations post', () => {
  const slug = 'fixture-annotations-post'

  test.beforeEach(async ({ page }) => {
    skipWithoutFixturePosts()
    await page.route(`**/api/mentions/${slug}`, (route) =>
      route.fulfill({ json: annotations as MentionsAnswer }),
    )
  })

  test('paints every case as its text says', async ({ page }) => {
    await page.goto(`/posts/${slug}`)
    await expect(page.locator(ANNOTATIONS)).toHaveText('18 annotations')
    // Listed and not marked: a followed reader's, words edited out, words
    // found first in the title
    await expect.poll(() => markedWords(page)).toHaveLength(15)
    await expect(page.locator('.passage-about')).toContainText(
      '15 of them are marked in the text. All 18 mentions are listed on a page of their own.',
    )
    // Two: the same words twice, the rings of the depth, the overlaps of the
    // chain; three or more: the heart of the depth, five as three
    expect(await painted(page, 'passage-marks-2')).toEqual([
      'Two readers picked out exactly these words',
      'picked out ',
      ', down to the word',
      'overlaps by a few',
      'so the depth',
    ])
    expect(await painted(page, 'passage-marks-3')).toEqual([
      'ever fewer ',
      'words of ',
      'this',
      ' sentence',
    ])
  })

  test("a Bluesky post is replied to on Bluesky, and its link goes to the system's sheet", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'share', {
        value: async (data: ShareData) => {
          ;(window as unknown as { shared: ShareData }).shared = data
        },
      })
    })
    await page.goto(`/posts/${slug}`)
    await expect.poll(() => markedWords(page)).toHaveLength(15)

    const { x, y } = await middleOf(
      page,
      'Two readers picked out exactly these words',
    )
    await page.mouse.click(x, y)
    const post = panel(page).locator('li', {
      hasText: 'The same words, from Bluesky.',
    })
    const url = 'https://bsky.app/profile/ben.example/post/same-bluesky'
    await expect(post.getByRole('link', { name: 'Reply' })).toHaveAttribute(
      'href',
      url,
    )
    await post.getByRole('button', { name: 'Share' }).click()
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { shared?: ShareData }).shared,
        ),
      )
      .toEqual({ url })
    // The sheet says what became of it: the page says nothing
    await expect(page.locator('.passage-toast')).toBeHidden()
  })
})
