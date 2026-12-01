/**
 * Draws the publication's icon, `icon.png` beside this file: an "n" in the
 * site's noise. Run from the repository's root, once its dependencies and
 * Playwright's Chromium are installed:
 *
 *   node standard-site/icon.mjs
 *
 * The block characters are not in the Latin files of Source Code Pro: a face
 * of the machine draws them, so the image is not the same to the pixel from
 * one system to another. The one committed was drawn on macOS.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { chromium } from '@playwright/test'

/** The site's noise (`src/lib/noise.ts`), then what the icon adds to it */
const NOISE =
  '░▒▓█▚▞<>/#_' + '▀▄▌▐▖▗▘▝▙▛▜▟' + '╱╲╳┼═║╬' + '{}[]|\\=+*~^%$&@;:!?01'

const drawing = {
  noise: NOISE,
  /** Cells on a side, and those left empty around the letter */
  cells: 16,
  clearing: 6,
  /** The letter's size, in pixels of an icon of 256 */
  letter: 70,
  /** What makes the noise the same from one run to the next */
  seed: 7,
}

const font = readFileSync(
  fileURLToPath(
    new URL(
      '../node_modules/@fontsource-variable/source-code-pro/files/source-code-pro-latin-wght-normal.woff2',
      import.meta.url,
    ),
  ),
).toString('base64')

/* The red of the site's accent and the fringes of `--noise-fringe` */
const css = `
@font-face {
  font-family: 'Mono';
  src: url(data:font/woff2;base64,${font});
  font-weight: 200 900;
}
* { box-sizing: border-box; margin: 0; }
.icon { position: relative; width: 256px; height: 256px; overflow: hidden;
  background: #000; color: #fff; }
.grid { position: absolute; inset: 0; display: grid; }
.cell { display: flex; align-items: center; justify-content: center;
  overflow: hidden; font-family: 'Mono', Menlo, 'Apple Symbols', monospace;
  font-size: 15.2px; line-height: 1; color: #dc2626;
  text-shadow: 0.05em 0 #0ff, -0.05em 0 #f0f; }
.letter { position: absolute; inset: 0; display: flex; align-items: center;
  justify-content: center; font-family: 'Mono'; font-weight: 600;
  line-height: 1; }
`

const browser = await chromium.launch()
// Twice the pixels: the image is 512 on a side
const context = await browser.newContext({ deviceScaleFactor: 2 })
const page = await context.newPage()
await page.setContent(
  `<!doctype html><meta charset="utf-8"><style>${css}</style>`,
)

await page.evaluate(({ noise, cells, clearing, letter, seed }) => {
  let state = seed
  const random = () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
  const from = (cells - clearing) / 2
  const to = from + clearing - 1
  const cleared = (at) => at >= from && at <= to

  const grid = document.createElement('div')
  grid.className = 'grid'
  grid.style.gridTemplate = `repeat(${cells}, 1fr) / repeat(${cells}, 1fr)`
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const cell = document.createElement('div')
      cell.className = 'cell'
      // Both are drawn for every cell, so that the clearing moves no other
      const character = random()
      const strength = random()
      if (!(cleared(x) && cleared(y))) {
        cell.textContent = noise[Math.floor(character * noise.length)]
        cell.style.opacity = String(0.45 + strength * 0.55)
      }
      grid.append(cell)
    }
  }

  const name = document.createElement('div')
  name.className = 'letter'
  name.style.fontSize = `${letter}px`
  // The letter has no ascender: this centres its body, not its line
  name.style.paddingBottom = `${letter * 0.12}px`
  name.textContent = 'n'

  const icon = document.createElement('div')
  icon.className = 'icon'
  icon.append(grid, name)
  document.body.append(icon)
}, drawing)

await page.evaluate(() => document.fonts.ready)
await page
  .locator('.icon')
  .screenshot({ path: fileURLToPath(new URL('icon.png', import.meta.url)) })
await browser.close()
