---
title: "URL Text Fragments Can Share Words You Didn't Select"
description: A link to a selection can carry words you did not select. What Chrome, Safari and Firefox put in it, and why a page has no say.
date: 2026-12-20
tags:
  - Open web
thumbnail: /posts/url-text-fragments-the-hidden-costs-of-convenient-sharing/card.png
site:
  thumbnailAlt: "Only Alice is selected in blue. The example link also includes “Patient:” and “— Next surgery: April”, shown in red."
  bskyUri: at://did:plc:vtkhwe3kf5awbwey2ryipjoy/app.bsky.feed.post/3n54kf4gum22h
  documentUri: at://did:plc:vtkhwe3kf5awbwey2ryipjoy/site.standard.document/3n54iheeep2pa
---

Chrome, Safari and Firefox now let you copy a link to the text you select. My
research reveals privacy risks that go beyond the discussed attack vectors,
and they lie in that command: the link can carry sensitive words a user did
not intend to expose.

URL Text Fragments enable linking directly to specific text on a webpage,
without the author's help. Click [this link](/posts/url-text-fragments-the-hidden-costs-of-convenient-sharing#:~:text=specific%20text%20on%20a%20webpage%2C%20without%20the%20author%E2%80%99s%20help%2E%20Click%20this%20link%20to%20see%20it%20in%20action) to
see it in action. Before them, the only way to link to a part of a page was a
fragment identifier [^uri-fragment], a `#fragment` matching an `id` the author
put in the page: no `id`, no link.

<figure class="numbered">
  <video class="mx-auto" src="/assets/url_text_fragments/Google_featured_snippet.mp4" autoplay muted webkit-playsinline playsinline loop></video>
  <figcaption>
    <p>Video of Text Fragments used by Google's featured snippet, in 2024</p>
  </figcaption>
</figure>

Google put this feature into Chrome and its search results first. Safari and
Firefox followed.

## Content Leaks Through Context Matching

When users select text, they can generate a link using the "Copy Link to
Highlight" option in the context menu, "Copy Link with Highlight" in Safari:

<figure class="numbered">
  <img class="mx-auto" width="340" src="/assets/url_text_fragments/safari_ios_copy_link_with_highlight.webp" alt="Screenshot of Safari on an iPhone, with a sentence selected and the menu over it, which lists Copy Link with Highlight between Search and Share.">
  <figcaption>
    <p>The menu over a selection in Safari on an iPhone, with "Copy Link with Highlight"</p>
  </figcaption>
</figure>

The `text=` part of the URL is called a *text directive*. When the same
words appear twice on a page, the browser needs a way to tell the two
passages apart. It can include some of the words immediately before the
selection (a *prefix*) or after it (a *suffix*). Together they make up
the context.

```
#:~:text=[prefix-,]textStart[,textEnd][,-suffix]

         context  |-------match-----|  context
```

How much of that surrounding text ends up in a link? To see what your
browser includes, select the highlighted name below, copy a link to it
and paste the URL somewhere you can read it.

:::{snippet} One word selected
:label: next-visible

```html
<p>Patient: <mark>Alice</mark> — Next surgery: April 1, 2027</p>
```
:::

Here is one way to link to that name with context:

```text
#:~:text=Patient%3A-,Alice,-%E2%80%94%20Next%20surgery%3A%20April
```

:::{figure} /posts/url-text-fragments-the-hidden-costs-of-convenient-sharing/card.png
:zoom:
:alt: Only Alice is selected in blue. The example link also includes “Patient:” and “— Next surgery: April”, shown in red.
The selected name in blue, with the prefix and suffix in red.
:::

For selections shorter than 20 characters, Chrome and Safari start with
three words of context on either side when available, even if the selection
is unique. Here, `#:~:text=Alice` alone would already find the name.

The specification gives browsers the following advice:

:::{linked-quote} https://wicg.github.io/scroll-to-text-fragment/#:~:text=Use%20context%20only%20if,or%20fewer%20words
Use context only if one of the following is true:

- The UA determines the quoted text is ambiguous
- The quoted text contains 3 or fewer words

-- URL Fragment Text Directives
:::

That context is the risk: content outside the user's intended selection can
leak into the URL.

## A Real-World Example

Consider a health portal where the diagnosis, important and sensitive, has
visual emphasis:

:::{snippet} A record with a diagnosis set apart
:label: hidden-in-a-record

```html
<div class="record">
  Patient Name: John Smith
  <span class="diagnosis">Stage 2 Cancer</span>
  Case ID: #23Y52822FGS
</div>
```

```css
.record {
  padding-right: 9rem;
}

.diagnosis {
  position: absolute;
  top: 1rem;
  right: 1rem;
  color: #dc2626;
}
```
:::

A staff member, doing everything right from their perspective, selects only
the patient's name and uses "Copy Link to Highlight" to share the link with a
colleague. Chrome's link carries the diagnosis as its suffix:

```text
#:~:text=Patient%20Name%3A-,John%20Smith,-Stage%202%20Cancer

         Patient   Name:   John   Smith  Stage   2   Cancer
         [    prefix-   ] |-selection-| [     -suffix     ]
```

This isn't user error. The staff member selected only what they meant to
share, and the diagnosis was drawn far from it. Chrome added it as context,
across visual and DOM boundaries.

## The Technical Root Cause

Two rules of the specification govern how a text directive is matched.
They also influence how browsers generate one.

### What counts as visible

All three browsers generate the directive from the document's text, not from
what is seen. Neither the specification nor the browsers consider whether the
text is fully visible. For all of them, text is visible once it is rendered
and its `visibility` is `visible`. Its opacity, its position, how it is
clipped or whether it can be selected do not necessarily prevent it from
ending up in a link.

### How far context reaches

The specification only matches a context that touches the selection, and it
adds:

:::{linked-quote} https://wicg.github.io/scroll-to-text-fragment/#:~:text=While%20the%20matching%20text,within%20a%20single%20block.
While the matching text and its prefix/suffix can span across
block-boundaries, the individual parameters to these steps cannot. That is,
each of prefix, start, end, and suffix will only match text within a single
block.

-- URL Fragment Text Directives
:::

So context comes from the block of the selection, or from the one right next
to it, and never from further. That bound is real, and it is the
specification's. The leak is what the first rule lets through inside it: text
hidden by its style, in the same block or in the next.

Here are three ways of hiding the words that follow a name. The second takes
them out of the flow, which makes them a block of their own, right next to the
selection; the others leave them in its block. Select the highlighted word in
each and copy a link to it:

:::{snippet} Hidden with `opacity: 0`
:label: next-opacity

```html
<p>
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

:::{snippet} For screen readers only, clipped to a pixel
:label: next-sr-only

```html
<p>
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

:::{snippet} Not selectable: `user-select: none`
:label: next-unselectable

```html
<p>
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

:::{table} What follows the selected word in the link
:label: tbl-browsers

| The words are | Chrome 158 | Safari 27.2 | Firefox 160 |
| --- | --- | --- | --- |
| at `opacity: 0` | the hidden words | the hidden words | nothing |
| clipped to a pixel | the hidden words | nothing | nothing |
| not selectable | the hidden words | nothing | nothing |
:::

The second is the common one: text written for screen readers, a status or a
label, sits next to what people select on a great many pages.

Only what a browser itself knows to be hidden is left out: text that is not
rendered, text whose `visibility` is `hidden`, the content of a closed
disclosure.

## When the Same Text Is There Twice

When the selected text also occurs earlier on the page, all three browsers
may need context to tell the occurrences apart. Below, the same phrase is
there twice, after the same word. Select the highlighted one:

:::{snippet} The same phrase twice
:label: next-ambiguous

```html
<p>Invoice Acme Corporation Limited settled in full.</p>
<p>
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

All three links now carry hidden words. Firefox's ends with
`Acme%20Corporation%20Limited,-fraud`: one word of context, the one that tells
the second occurrence from the first. Safari gives the same word, Chrome all
three.

So Firefox's careful rule is not a fix: what it adds, it takes from the same
text.

## Leaks Through the Selection Itself

There is a simpler risk: a selection can itself hold words the user did not
mean to take. Below, the words in red are `user-select: none`: they cannot be
selected. Select from the first highlighted word to the second, and copy a
link to it:

:::{snippet} Words in between that cannot be selected
:label: inside-unselectable

```html
<p>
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

The link ends with `#:~:text=Camelot%20code%20nine%20one%20six%20to%20Xanadu`,
in Chrome, Safari and Firefox alike: the words that cannot be selected still
go into the text directive. The percent-encoding, and a fragment that sits at
the far end of the URL, make them harder to notice.

## What a Developer Can Do

Use that bound. A sensitive value in a block of its own, with its label in
another, stays out of the links made from the values around it. Here is the
record again, laid out that way. Select each highlighted value on its own:

:::{snippet} The same record, one block per label and per value
:label: record-in-blocks

```html
<dl>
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

In Chrome and Safari each link takes the word on either side of the value; in
Firefox it takes nothing. The diagnosis is in none of them. The first record
fails because the diagnosis, though visually distant, immediately follows
the patient's name in the document.

Structure protects nothing that sits on the same line as what people select,
which is where text for screen readers lives, and nothing inside a selection.
Nor does it protect the block right next to a selection: Chrome takes its
suffix there
[even when the whole block is `user-select: none`](/posts/text-fragments-what-a-copied-link-carries#next-unselectable-block).

Beyond structure, there is no switch: no attribute, no header, nothing a page
can declare to keep sensitive content out of these links.

Chrome can do what a page cannot, and turn the command off. It does not offer
it on a short list of sites, Gmail, Outlook and WhatsApp Web among them, and
the list is written in its code. In 2023, a Mozilla engineer
[asked](https://github.com/WICG/scroll-to-text-fragment/issues/147#:~:text=It%27s%20impossible%20to,page%20author%27s%20decision)
that a page be able to decide for itself, no such list being exhaustive. The
answer came from Chrome:

:::{linked-quote} https://github.com/WICG/scroll-to-text-fragment/issues/147#:~:text=The%20reason%20the%20option,web%20platform%20issue.
The reason the option is hidden is that these are popular pages that change
frequently or are personalized so link-to-highlight is unlikely to work well
on these pages, it's likely to cause end-user confusion. I agree an explicit
block list isn't a great solution, but this is a browser UI product decision
rather than a web platform issue.

-- A Chrome engineer
:::

Nothing came of it.

## What Has Been Discussed, and What Has Not

The attack that has been discussed is another one: a page learning what
another site's page says, by navigating to it with a text directive and
detecting whether the text was found. The specification
[covers it](https://wicg.github.io/scroll-to-text-fragment/#security-and-privacy:~:text=Care%20must%20be,on%20the%20page.),
and its mitigations are mostly sufficient.

For a portal with sensitive content, I currently recommend the header
`Document-Policy: force-load-at-top`, which prevents every kind of scrolling
when a document loads [^force-load-at-top]. Chrome and Firefox honour it;
Safari does not. It does nothing about the links users create.

I found no trace of this being raised where the feature is specified. The
first draft dates from 2019, written by members of the Chromium team, and the
feature is still in incubation in the Web Incubator Community Group (WICG)
[^wicg-google]. Its security section deals with the page that receives a link,
and says nothing of what a created link carries.

The moment matters. A [draft proposal](https://github.com/whatwg/html/pull/11895)
to integrate Text Fragments into the HTML Standard includes the current
advice on context. And an API that turns a selection into such a link
[has been asked for](https://github.com/WICG/scroll-to-text-fragment/issues/274):
what is a browser command today would be within reach of any page.

## Conclusion

I strongly believe URL Text Fragments can become an important part of
hyperlinks. I used them throughout this post and will keep doing so: a link
that highlights a specific passage for its recipient is simply too valuable.
But what a created link carries is for the browsers and the specification to
fix.

I have ideas for that, and I'll share them in a future post.

Every case I ran, and a decoder for the links, are
[on a page of their own](/posts/text-fragments-what-a-copied-link-carries).

[^uri-fragment]: Older pages may use a named anchor such as `<a name="references">`.
    See [URI fragment on MDN](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment).

[^wicg-google]: Draft spec of the "Text Fragments" by Googlers:
    https://github.com/WICG/scroll-to-text-fragment

[^force-load-at-top]: Section introducing the `force-load-at-top` header to
    restrict scrolling on load
    https://wicg.github.io/scroll-to-text-fragment/#restricting-scroll-on-load:~:text=force%2Dload%2Dat%2Dtop%20policy%20is%20used%20to%20prevent%20all%20types%20of%20scrolling%20when%20loading%20a%20new%20document%2C%20including%20but%20not%20limited%20to%20text%20directives.
