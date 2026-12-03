import type { Entry, MentionsAnswer } from '../../src/lib/mentions'
import { expect, skipWithoutFixturePosts, test, type Page } from './fixtures'

const SLUG = 'fixture-post'
const POST = `/posts/${SLUG}`
const SITE = 'did:plc:site'
const FRIEND = 'did:plc:friend'
const STRANGER = 'did:plc:stranger'

function entry(
  author: string,
  key: string,
  passages: Entry['passages'],
  more: Partial<Entry> = {},
): Entry {
  const name = author.slice('did:plc:'.length)
  return {
    uri: `at://${author}/at.margin.note/${key}`,
    source: 'margin.at',
    author,
    handle: `${name}.example`,
    displayName: name,
    createdAt: '2026-12-01T10:00:00Z',
    passages,
    text: `Words of ${name} on ${key}`,
    url: `https://margin.at/at/${author}/${key}`,
    ...more,
  }
}

/**
 * The site's answer: which passages are marked is the endpoint's rule,
 * tested with it; the page marks what it is told
 */
const answer: MentionsAnswer = {
  mentions: 7,
  shown: [
    // The site's own, and a liked record on words within them
    entry(SITE, 'own', [{ start: 'shows its date and its reading time' }], {
      marked: true,
    }),
    entry(STRANGER, 'liked', [{ start: 'its reading time' }], {
      marked: true,
    }),
    // A followed account that is not liked: listed only
    entry(FRIEND, 'followed', [{ start: 'A post can set math' }]),
    // Words the post no longer has, and words a browser finds first in the
    // title: nowhere in the text to mark
    entry(SITE, 'edited', [{ start: 'words the post no longer has' }], {
      marked: true,
    }),
    entry(SITE, 'title', [{ start: 'Fixture post' }], { marked: true }),
    // A link, and a snippet's button, whose words are not painted
    entry(SITE, 'link', [{ prefix: 'Outside', start: 'Example 1' }], {
      marked: true,
    }),
    entry(SITE, 'demo', [{ start: 'Press', suffix: '0' }], { marked: true }),
  ],
  readAt: '2026-12-02T12:00:00.000Z',
}

/**
 * The words painted as marks, in the order they were found, their spaces
 * plain (a reference's number is after a no-break space)
 */
function markedWords(page: Page) {
  return page.evaluate(() => {
    const marks = CSS.highlights.get('passage-marks')
    return marks
      ? ([...marks] as Range[]).map((range) =>
          range.toString().replace(/\s/g, ' '),
        )
      : []
  })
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
        'Example 1',
      ])
    // Every passage shown is still listed under the post
    await expect(page.locator('#reactions details summary')).toHaveText(
      '7 passages picked out',
    )
    expect(errors).toEqual([])
  })

  test("the post's markup and text are the same with marks", async ({
    page,
  }) => {
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(3)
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
    await expect.poll(() => markedWords(page)).toHaveLength(3)

    // Words within those of another record: both are listed
    const { x, y } = await middleOf(page, 'its reading time')
    await page.mouse.click(x, y)
    await expect(panel(page)).toBeVisible()
    await expect(panel(page).locator('li')).toHaveCount(2)
    await expect(panel(page)).toContainText('Words of site on own')
    await expect(panel(page)).toContainText('Words of stranger on liked')
    await expect(
      panel(page).getByRole('link', { name: 'margin.at' }).first(),
    ).toHaveAttribute('href', `https://margin.at/at/${SITE}/own`)
    // Under the words pressed
    const box = await panel(page).boundingBox()
    expect(box!.y).toBeGreaterThan(y)
    // The words pressed keep the accent while it is open, and lose it after
    const accented = () =>
      page.evaluate(() =>
        ([...(CSS.highlights.get('passage-marks-hover') ?? [])] as Range[]).map(
          (range) => range.toString(),
        ),
      )
    await page.mouse.move(1, 1)
    await expect
      .poll(accented)
      .toEqual(['shows its date and its reading time', 'its reading time'])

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
    await expect.poll(() => markedWords(page)).toHaveLength(3)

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
    await expect.poll(() => markedWords(page)).toHaveLength(3)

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

  test('the highlights can be hidden, all of them, and shown again', async ({
    page,
  }) => {
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(3)

    const { x, y } = await middleOf(page, 'its reading time')
    await page.mouse.click(x, y)
    await panel(page)
      .getByRole('button', { name: 'Hide all highlights' })
      .click()
    await expect(panel(page)).toBeHidden()
    await expect(page.locator('html')).toHaveAttribute(
      'data-reading-highlights',
      'off',
    )
    await expect.poll(() => markedWords(page)).toEqual([])
    // The toast undoes it, then hide them again
    const toast = page.locator('.passage-toast')
    await expect(toast).toContainText('Highlights hidden')
    await toast.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => markedWords(page)).toHaveLength(3)
    await expect(toast).toBeHidden()
    await page.mouse.click(x, y)
    await panel(page)
      .getByRole('button', { name: 'Hide all highlights' })
      .click()
    await expect.poll(() => markedWords(page)).toEqual([])
    // Nothing to press where a mark was; the list under the post stays
    await page.mouse.click(x, y)
    await expect(panel(page)).toBeHidden()
    await expect(page.locator('#reactions details summary')).toHaveText(
      '7 passages picked out',
    )

    // The reading settings say so, and turn them back on
    await page.getByRole('button', { name: 'Reading settings' }).click()
    const menu = page.locator('#reading-settings')
    const off = menu.getByRole('radio', { name: 'Off', exact: true })
    const on = menu.getByRole('radio', { name: 'On', exact: true })
    await expect(off).toBeChecked()
    await menu
      .locator('label')
      .filter({ has: page.getByRole('radio', { name: 'On', exact: true }) })
      .click()
    await expect(on).toBeChecked()
    await expect.poll(() => markedWords(page)).toHaveLength(3)
    await expect(page.locator('html')).not.toHaveAttribute(
      'data-reading-highlights',
    )
  })

  test("the panel's help leads to the reading settings", async ({ page }) => {
    await page.goto(POST)
    await expect.poll(() => markedWords(page)).toHaveLength(3)
    const { x, y } = await middleOf(page, 'its reading time')
    await page.mouse.click(x, y)

    const help = panel(page).getByRole('button', {
      name: 'About the highlights',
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

  test('hidden highlights stay hidden on the next page', async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem('reading-highlights', 'off'),
    )
    await page.goto(POST)
    await expect(page.locator('#reactions details summary')).toHaveText(
      '7 passages picked out',
    )
    expect(await markedWords(page)).toEqual([])
  })
})
