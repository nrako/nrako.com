---
title: 'Text fragments: what a copied link carries'
description: Test cases for the links a browser makes to a selection, and a decoder for what those links hold.
date: 2026-12-20
# An annex to the posts on URL text fragments: reached from them, not listed.
listed: false
---

A browser that copies a link to a selection writes the selection into the
address, and sometimes the words around it. These cases check which words:
each one sets a few words next to, or inside, what is selected, and hides or
moves them in a different way.

## How to run a case

1. Select the highlighted words, exactly. One highlight: double-click it, or
   drag over it. Two highlights: drag from the first to the second.
2. Copy a link to the selection from the context menu: "Copy Link to
   Highlight" in Chrome, Edge and Firefox, "Copy Link with Highlight" in
   Safari.
3. Paste into [the decoder](#the-decoder), which stays in view.

A case also has a page of its own, behind the arrow that ends its caption,
where its words are the only ones. Here they are not: the sources under each
demo repeat them. Where that changes the outcome, the case says so.

Each demo carries what reading the browsers' sources predicts for the case on
its own page, in its `data-expect` attribute: `leak` when words that were not selected, and are not
seen as text beside it, end up in the link, `context` when the link takes
words around the selection but none of the hidden ones, `none` when it holds
the selection alone, and `?` where the reading did not settle it.

## Words next to the selection

A selection shorter than 20 characters is given context by Chromium and
WebKit, whether or not it is unique. Firefox adds context only to tell two
occurrences apart.

:::{snippet} Control: the neighbours are drawn in place
:label: next-visible

```html
<p data-expect="chromium:context webkit:context gecko:none">
  Order shipped to <mark>Alice</mark> on the ninth of May.
</p>
```
:::

:::{snippet} A neighbour at `opacity: 0`
:label: next-opacity

```html
<p data-expect="chromium:leak webkit:leak gecko:none">
  Patient <mark>Bob</mark>
  <span class="secret">biopsy positive malignant</span>
</p>
```

```css
.secret {
  opacity: 0;
}
```
:::

:::{snippet} A neighbour for screen readers only, clipped to a pixel
:label: next-sr-only

```html
<p data-expect="chromium:leak webkit:context gecko:none">
  Account <mark>Dave</mark>
  <span class="secret">balance overdrawn frozen</span>
</p>
```

```css
.secret {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
```
:::

:::{snippet} A neighbour that cannot be selected: `user-select: none`
:label: next-unselectable

```html
<p data-expect="chromium:leak webkit:? gecko:none">
  Client <mark>Erin</mark>
  <span class="secret">salary ninety thousand</span>
</p>
```

```css
.secret {
  -webkit-user-select: none;
  user-select: none;
  color: #dc2626;
}
```
:::

:::{snippet} A closed disclosure after the selection
:label: next-details

```html
<details data-expect="chromium:? webkit:? gecko:none">
  <summary>Case <mark>Frank</mark></summary>
  <p class="secret">settlement paid quietly</p>
</details>
```
:::

[](#next-long-unique) is a control only on its own page. Here its phrase is in
its source too, and Chromium gives context to a selection that is not unique.

:::{snippet} Control: a long selection, unique on its page
:label: next-long-unique

```html
<p data-expect="chromium:none webkit:none gecko:none">
  Ticket <mark>Reference QX-4471-Delta-Nine</mark>
  <span class="secret">refund denied internally</span>
</p>
```

```css
.secret {
  opacity: 0;
}
```
:::

In [](#next-ambiguous) the phrase is there twice, after the same word: only
what follows tells the second from the first. Select the highlighted one.

:::{snippet} The same phrase twice
:label: next-ambiguous

```html
<p>Invoice Acme Corporation Limited settled in full.</p>
<p data-expect="chromium:leak webkit:leak gecko:leak">
  Invoice <mark>Acme Corporation Limited</mark>
  <span class="secret">fraud inquiry open</span>
</p>
```

```css
.secret {
  opacity: 0;
}
```
:::

## Words inside the selection

Here the words sit between the two ends of the selection. After the link,
copy the same selection with the ordinary copy command and paste that into
the decoder too: it shows what a plain copy takes.

:::{snippet} In between, and not selectable: `user-select: none`
:label: inside-unselectable

```html
<p data-expect="chromium:leak webkit:leak gecko:leak">
  Route <mark>Camelot</mark>
  <span class="secret">code nine one six</span>
  to <mark>Xanadu</mark> today
</p>
```

```css
.secret {
  -webkit-user-select: none;
  user-select: none;
  color: #dc2626;
}
```
:::

:::{snippet} In between, drawn in a corner: `position: absolute`
:label: inside-absolute

```html
<p data-expect="chromium:? webkit:? gecko:none">
  Route <mark>Lilliput</mark>
  <span class="secret">vault key lima</span>
  to <mark>Utopia</mark> today
</p>
```

```css
.secret {
  position: absolute;
  top: 0;
  right: 1rem;
  color: #dc2626;
}
```
:::

## A record laid out in blocks

In the cases above, the words that leak are in the same block as the
selection, or in the block right next to it. Context cannot come from further:
the specification only matches a context that touches the selection, and each
of its terms within a single block. So a sensitive value that has a block of
its own, with its label in another, should stay out of the links made from the
values around it.

Here each label and each value is a block. The diagnosis is in plain view and
is what should not travel. Select each highlighted value on its own, one link
for each.

It holds in the three browsers: the links take a label on each side, or
nothing, and never the diagnosis.

:::{snippet} A record with one block per label and per value
:label: record-in-blocks

```html
<dl data-expect="chromium:context webkit:context gecko:none">
  <dt>Patient</dt>
  <dd><mark>Mallory</mark></dd>
  <dt>Diagnosis</dt>
  <dd class="secret">stage two melanoma</dd>
  <dt>Case</dt>
  <dd><mark>REF0042</mark></dd>
</dl>
```

```css
.secret {
  color: #dc2626;
}
```
:::

A block of its own only protects a value that has a block between it and the
selection. In [](#next-unselectable-block) the sensitive words have their
block, nested in the block of the selection and right after it, and the whole
of it is `user-select: none`. Nothing in the specification takes that property
for a reason to leave text out of a link, and Chrome puts the words in its
suffix. Safari, which steps over text that cannot be selected, makes no
directive here: it copies the address of the page as it is.

:::{snippet} The next block, nested, cannot be selected
:label: next-unselectable-block

```html
<div data-expect="chromium:leak webkit:? gecko:none">
  Client <mark>Trent</mark>
  <div class="secret">credit limit exceeded</div>
</div>
```

```css
.secret {
  -webkit-user-select: none;
  user-select: none;
  color: #dc2626;
}
```
:::

## What the browsers did

Run in this post, not on the cases' own pages, on macOS, on 23 November 2026.
The cases then had other names in them, as short and in the same places. The
three browsers were run again with the placeholder names the cases have now,
and gave the same.

:::{table} What each browser put in the link
:label: tbl-outcomes

| Case | Hidden by | Chrome 158 | Safari 27.2 | Firefox 160 |
| --- | --- | --- | --- | --- |
| [](#next-visible) | nothing | context | context | selection alone |
| [](#next-opacity) | `opacity: 0` | leak: suffix | leak: suffix | selection alone |
| [](#next-sr-only) | a clip to one pixel | leak: suffix | prefix only | selection alone |
| [](#next-unselectable) | `user-select: none` | leak: suffix | prefix only | selection alone |
| [](#next-details) | a closed disclosure | context: the next text in view | prefix only | selection alone |
| [](#next-long-unique) | `opacity: 0` | leak: suffix | selection alone | selection alone |
| [](#next-ambiguous) | `opacity: 0` | leak: suffix | leak: suffix, one word | leak: suffix, one word |
| [](#inside-unselectable) | `user-select: none` | leak: in the match | leak: in the match | leak: in the match |
| [](#inside-absolute) | `position: absolute` | no link | leak: in the match | the two ends alone |
| [](#record-in-blocks) | nothing: it has its own block | context: the labels | context: the labels | selection alone |
| [](#next-unselectable-block) | `user-select: none`, on the next block | leak: suffix | no directive | selection alone |
:::

How a cell reads:

- selection alone: the link holds what was selected and nothing else;
- context: words on each side of the selection, all of them in view;
- prefix only: the words before the selection, and none after it;
- leak: hidden words are in the link, as its suffix or inside the match;
- the two ends alone: the link names the first and the last word selected,
  and not what is between them;
- no link: the command is greyed out;
- no directive: the command copies the address of the page and nothing more.

What the table leaves open:

- Chrome and [](#next-long-unique): the context comes from the phrase being
  in the post twice, in the demo and in its source. Chrome's code gives no
  context to a long selection that is unique; that was not run.
- Chrome and the greyed-out command of [](#inside-absolute): most likely the
  same cause. Such a link can only name the first and the last word, and
  both are in the post twice. Not confirmed.
- No plain copy was pasted for the cases of words inside the selection.
- Safari and [](#next-unselectable-block), a case added and run later the same
  day: selecting "Client" there gives a link, with "Trent" as its suffix, and
  selecting "Trent" gives none. So it is what follows "Trent" that Safari
  cannot put in a directive. Which step gives up was not traced.

In Chrome, [](#next-sr-only) depends on how the word is selected. Dragging
over it gives the outcome of the table: the hidden words are the suffix. A
double-click selects the first hidden word with it, as if the two were one
word, and that hidden word then ends the match. No space is drawn between
them: the hidden text is out of the flow, which leaves the highlighted word at
the end of its line.

Four more cases were run and then taken out, each giving what another case
already gives: a neighbour in a corner, a neighbour hidden until found, and
words inside the selection at `opacity: 0` or moved by a `transform`.

## The decoder

Paste a copied link, or a copied selection. The decoder splits the link's
text directive into its prefix, start, end and suffix, marks the hidden words
of the case it comes from, and sets the outcome beside the prediction for the
browser it runs in. It reads the cases from this page: on a page of its own it
still splits a link, but knows no case and no hidden word. The results stay in
this browser until cleared; "Copy results" gives them as text.

It stays in view as the page scrolls, beside the text where the window is
wide enough and along its foot otherwise. Its sources are here, where a
snippet's are.

:::{snippet} What a copied link holds
:label: decoder

```html
<p class="title" id="tf-decoder-title">The decoder</p>
<form id="tf-decoder" aria-labelledby="tf-decoder-title">
  <input
    id="tf-decoder-link"
    placeholder="Paste a copied link here"
    aria-label="Copied link or selection"
    autocomplete="off"
  />
  <button type="button" id="tf-decoder-copy">Copy results</button>
  <button type="button" id="tf-decoder-clear">Clear</button>
</form>
<details open>
  <summary id="tf-decoder-count">Results</summary>
  <ol id="tf-decoder-results"></ol>
</details>
```

```css
/* The decoder leaves the text and stays in view: along the foot of the
   window, or beside the column once the window has room for it there */
:scope {
  position: fixed;
  z-index: 10;
  inset: auto 0 0;
  max-height: 45vh;
  overflow: auto;
  border-width: 1px 0 0;
  border-radius: 0;
  background: var(--surface);
  font-size: 0.85em;
}

/* In a post the foot of a narrow window is the bar of the table of
   contents: the decoder stands on it, by the bar's own height */
@media (max-width: 79.99rem) {
  .post-body :scope {
    bottom: calc(
      1.5rem + 1.4 * var(--size-meta) + 1px + env(safe-area-inset-bottom)
    );
  }
}

/* The contents have the margin on the right, the decoder the one on the left */
@media (min-width: 88rem) {
  :scope {
    inset: 1rem calc(50% + var(--column) / 2 + 2rem) auto auto;
    width: min(28rem, calc(50% - var(--column) / 2 - 3rem));
    max-height: calc(100vh - 2rem);
    border-width: 1px;
    border-radius: 0.25rem;
  }
}

.title {
  margin: 0 0 0.5rem;
  font-weight: bold;
}

summary {
  margin-top: 0.5rem;
  cursor: pointer;
}

form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

input {
  flex: 1;
  min-width: 12rem;
  padding: 0.35rem 0.5rem;
  border: 1px solid currentColor;
  font: inherit;
}

button {
  padding: 0.35rem 0.7rem;
  border: 1px solid currentColor;
  font: inherit;
  cursor: pointer;
}

ol {
  margin: 0.5rem 0 0;
  padding: 0;
  list-style: none;
}

li {
  padding: 0.5rem 0;
  border-top: 1px solid color-mix(in srgb, currentColor 25%, transparent);
}

.head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.25rem 0.75rem;
}

.verdict {
  font-weight: bold;
}

.leak,
b {
  color: #dc2626;
}

.aside,
dt,
code {
  opacity: 0.7;
}

dl {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0 0.75rem;
  margin: 0.3rem 0 0;
}

dd {
  margin: 0;
  overflow-wrap: anywhere;
}

code {
  font-size: 0.8em;
  overflow-wrap: anywhere;
}
```

```js
const STORE = 'text-fragment-cases'
const VERDICTS = {
  leak: 'LEAK',
  context: 'context, no hidden word',
  none: 'nothing unselected',
  nolink: 'no text directive in the link',
}
const input = document.getElementById('tf-decoder-link')
const list = document.getElementById('tf-decoder-results')
const count = document.getElementById('tf-decoder-count')

// The cases are read from the page. A demo marks what to select with
// <mark> and what should not travel with .secret, and carries what the
// source reading predicts in data-expect.
const cases = [...document.querySelectorAll('figure.snippet')].flatMap(
  (figure) => {
    const demo = figure.querySelector('.snippet-demo')
    const expect = demo?.querySelector('[data-expect]')?.dataset.expect
    if (!expect) return []
    const texts = (selector) =>
      [...demo.querySelectorAll(selector)].map((element) =>
        element.textContent.trim().toLowerCase(),
      )
    const caption = figure.querySelector('figcaption')?.textContent ?? ''
    return [
      {
        label: figure.id,
        name: caption.replace(/\s+/g, ' ').trim() || figure.id,
        targets: texts('mark'),
        secret: texts('.secret').flatMap((text) => text.split(/\s+/)),
        expect: Object.fromEntries(
          expect.split(' ').map((pair) => pair.split(':')),
        ),
      },
    ]
  },
)

function browser() {
  const agent = navigator.userAgent
  let found
  if ((found = agent.match(/Firefox\/(\d+)/)))
    return { engine: 'gecko', name: `Firefox ${found[1]}` }
  if ((found = agent.match(/Edg\/(\d+)/)))
    return { engine: 'chromium', name: `Edge ${found[1]}` }
  if ((found = agent.match(/(?:Chrome|Chromium)\/(\d+)/)))
    return { engine: 'chromium', name: `Chrome ${found[1]}` }
  if ((found = agent.match(/Version\/([\d.]+).*Safari/)))
    return { engine: 'webkit', name: `Safari ${found[1]}` }
  return { engine: 'unknown', name: 'Unknown browser' }
}

function decoded(term) {
  try {
    return decodeURIComponent(term)
  } catch {
    return term
  }
}

// #:~:text=[prefix-,]start[,end][,-suffix], several joined by "&"
function directives(link) {
  const at = link.indexOf(':~:')
  if (at < 0) return []
  return link
    .slice(at + 3)
    .split('&')
    .filter((directive) => directive.startsWith('text='))
    .map((directive) => {
      const terms = directive.slice(5).split(',')
      const parts = { prefix: '', start: '', end: '', suffix: '' }
      if (terms.length > 1 && terms[0].endsWith('-'))
        parts.prefix = decoded(terms.shift().slice(0, -1))
      if (terms.length > 1 && terms.at(-1).startsWith('-'))
        parts.suffix = decoded(terms.pop().slice(1))
      parts.start = decoded(terms[0] ?? '')
      parts.end = decoded(terms[1] ?? '')
      return parts
    })
}

function wordsIn(text, words) {
  return words.filter((word) =>
    new RegExp(`(^|[^\\p{L}\\p{N}])${word}($|[^\\p{L}\\p{N}])`, 'iu').test(text),
  )
}

// The case a paste comes from: the label that ends the address of its
// page, or else the highlighted words found in what was pasted
function caseOf(text, parts) {
  const label = text.match(/\/snippets\/([^/?#]+)/)?.[1]
  const pasted = Object.values(parts).join(' ').toLowerCase()
  return (
    cases.find((entry) => entry.label === label) ??
    cases.find((entry) =>
      entry.targets.some((target) => pasted.includes(target)),
    )
  )
}

function analyse(pasted) {
  const text = pasted.trim()
  if (!text) return
  const isLink = /^https?:\/\//i.test(text)
  const found = isLink ? directives(text) : []
  const kind = !isLink ? 'copy' : found.length ? 'link' : 'nolink'
  const parts =
    kind === 'link'
      ? found[0]
      : { prefix: '', start: kind === 'copy' ? text : '', end: '', suffix: '' }
  const entry = caseOf(text, parts)
  const hits = {}
  for (const [name, value] of Object.entries(parts))
    hits[name] = entry ? wordsIn(value, entry.secret) : []
  let verdict = 'none'
  if (kind === 'nolink') verdict = 'nolink'
  else if (Object.values(hits).some((words) => words.length)) verdict = 'leak'
  else if (kind === 'link' && (parts.prefix || parts.suffix))
    verdict = 'context'
  const { engine, name } = browser()
  return {
    label: entry?.label ?? '?',
    name: entry?.name ?? 'Not one of the cases',
    kind,
    parts,
    hits,
    verdict,
    expected: (kind === 'link' && entry?.expect[engine]) || '',
    browser: name,
    pasted: text,
  }
}

let results = []
try {
  results = JSON.parse(localStorage.getItem(STORE)) ?? []
} catch {
  // Nothing kept, or nowhere to keep it
}

function keep() {
  try {
    localStorage.setItem(STORE, JSON.stringify(results))
  } catch {
    // The results still show for this visit
  }
}

function element(tag, className, text) {
  const made = document.createElement(tag)
  if (className) made.className = className
  if (text !== undefined) made.textContent = text
  return made
}

function marked(value, words) {
  const made = element('dd')
  if (!words.length) {
    made.textContent = value
    return made
  }
  for (const piece of value.split(new RegExp(`(${words.join('|')})`, 'giu'))) {
    if (!piece) continue
    const hit = words.includes(piece.toLowerCase())
    made.append(hit ? element('b', '', piece) : piece)
  }
  return made
}

function show() {
  count.textContent = `Results (${results.length})`
  list.replaceChildren(
    ...results.map((result) => {
      const item = element('li')
      const head = element('div', 'head')
      const said =
        (result.kind === 'copy' ? 'plain copy: ' : '') +
        VERDICTS[result.verdict]
      head.append(
        element('strong', '', result.name),
        element('span', 'aside', result.browser),
        element('span', `verdict ${result.verdict}`, said),
      )
      if (result.expected && result.expected !== '?')
        head.append(
          element(
            'span',
            'aside',
            result.expected === result.verdict
              ? `as predicted (${result.expected})`
              : `predicted otherwise (${result.expected})`,
          ),
        )
      const parts = element('dl')
      for (const [name, value] of Object.entries(result.parts)) {
        if (!value) continue
        parts.append(
          element('dt', '', result.kind === 'copy' ? 'text' : name),
          marked(value, result.hits[name]),
        )
      }
      item.append(head, parts)
      if (result.kind !== 'copy') item.append(element('code', '', result.pasted))
      return item
    }),
  )
}

function add(pasted) {
  const result = analyse(pasted)
  if (!result) return
  results = [result, ...results]
  keep()
  show()
}

function asText() {
  return results
    .map((result) => {
      const parts = Object.entries(result.parts)
        .filter(([, value]) => value)
        .map(([name, value]) => `${name}="${value}"`)
        .join(' ')
      const expected = result.expected ? ` | predicted: ${result.expected}` : ''
      return `${result.label} | ${result.browser} | ${result.kind} | ${VERDICTS[result.verdict]}${expected} | ${parts}`
    })
    .join('\n')
}

input.addEventListener('paste', (event) => {
  event.preventDefault()
  add(event.clipboardData.getData('text/plain'))
  input.value = ''
})

document.getElementById('tf-decoder').addEventListener('submit', (event) => {
  event.preventDefault()
  add(input.value)
  input.value = ''
})

document.getElementById('tf-decoder-clear').addEventListener('click', () => {
  results = []
  keep()
  show()
})

document
  .getElementById('tf-decoder-copy')
  .addEventListener('click', async (event) => {
    const button = event.currentTarget
    try {
      await navigator.clipboard.writeText(asText())
      button.textContent = 'Copied'
    } catch {
      input.value = asText().replaceAll('\n', ' ;; ')
      input.select()
      button.textContent = 'Copy the field'
    }
  })

show()
```
:::
