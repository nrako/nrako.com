import assert from 'node:assert/strict'
import { before, test } from 'node:test'

import type { Messages } from '../../src/lib/processor.ts'
import { renderSample } from '../renderSample.ts'

// samples/posts/what-a-post-can-set/index.md shows every piece of markup the site
// renders. These tests hold it to that: each piece it uses comes out as the
// element it should, and nothing in it is left unrendered.

let html = ''
let messages: Messages = {}

before(async () => {
  const rendered = await renderSample('what-a-post-can-set')
  html = rendered.html
  messages = rendered.messages
})

test('nothing in the sample is left unrendered', () => {
  // The only warnings of the quotes are those that show what becomes of a
  // quote whose page has other words, or no longer has it
  const quoted = (fragment: string) =>
    `https://example.com/#:~:text=${fragment}`
  assert.deepEqual(messages, {
    warnings: [
      {
        property: 'quote',
        message: `The page of "${quoted('without%20needing%20permission')}" has other words than the post: "without needing permission", where the post quotes "without asking for permission"`,
      },
      {
        property: 'quote',
        message: `The page of "${quoted('documentation%20examples&text=This%20is%20not%20a%20service')}" has other words than the post: "documentation examples This is not a service", where the post quotes "documentation samples … This is not a service"`,
      },
      {
        property: 'quote',
        message: `The page of "${quoted('a%20passage%20that%20was%20taken%20out')}" no longer has what the address names`,
      },
      {
        property: 'quote',
        message: `The page of "${quoted('another%20passage,taken%20out')}" no longer has what the address names`,
      },
      // And those of the posts that show what becomes of a post its network
      // no longer has, with a copy and without
      {
        property: 'x-post',
        message:
          'X no longer has the post at "https://x.com/acme/status/9000000000000000001": it is shown from its copy of November 20, 2026',
      },
      {
        property: 'bsky-post',
        message:
          'Bluesky no longer has the post at "https://bsky.app/profile/did:plc:vtkhwe3kf5awbwey2ryipjoy/post/3k2aaaaaaaa2a"',
      },
    ],
  })
  // A role or a directive the site has no rendering for
  assert.ok(!html.includes('unhandled'))
  // A link without a text, an element without content
  assert.deepEqual(html.match(/<a [^>]*><\/a>/g), null)
  // (but the banner of a Bluesky account, which the page reads as its card
  // opens)
  assert.deepEqual(
    html
      .match(/<div[^>]*><\/div>/g)
      ?.filter((div) => div !== '<div class="rich-link-card-banner"></div>') ??
      [],
    [],
  )
  assert.ok(!html.includes('<p></p>'))
})

const pieces: Record<string, RegExp> = {
  'typographic quotes': /“Straight quotes”/,
  'a bare address as a link':
    /<a href="http:\/\/mystmd\.org"[^>]*>mystmd\.org<\/a>/,
  'an abbreviation': /<abbr title="Markedly Structured Text">MyST<\/abbr>/,
  subscript: /H<sub>2<\/sub>O/,
  superscript: /4<sup>th<\/sup>/,
  'a key': /<kbd>Ctrl<\/kbd>/,
  'a deletion': /<del>left in the text on purpose<\/del>/,
  'inline HTML': /<mark>highlight<\/mark>/,
  'a Wikipedia link':
    /<a href="https:\/\/en\.wikipedia\.org\/wiki\/Hypertext"[^>]*>Hypertext<\/a>/,
  'a DOI link': /<a href="https:\/\/doi\.org\/10\.1093\/comjnl\/27\.2\.97"/,
  'a GitHub link': /mystmd\/pull\/3083"[^>]*>jupyter/,
  'a link to an article of the AT Protocol, with an image of the initials of its publication and its card':
    /<span class="rich-link" data-source="standard-site" data-document="at:\/\/did:plc:ewvi7nxzyoun6zhxrhs64oiz\/site\.standard\.document\/3mik3bpclle25"><a href="https:\/\/atproto\.com\/blog\/kicking-off-the-atp-working-group"[^>]*><span class="rich-link-lead"><img class="rich-link-icon" src="data:image\/svg\+xml,[^"]+%3EAP%3C%2Ftext%3E[^"]*"[^>]*>working<\/span> group at the IETF<\/a><template class="rich-link-card-template"><div class="rich-link-card-title">Kicking off the ATP Working Group at the IETF<\/div><div class="rich-link-card-description">[^<]+<\/div><div class="rich-link-card-source">[^]*?<span>AT Protocol<\/span><time datetime="2026-04-02T04:00:00\.000Z">April 2, 2026<\/time><\/span><\/div><\/template><\/span>/,
  'a link to a publication, with its icon':
    /<a href="https:\/\/bskycheck\.com\/"[^>]*><span class="rich-link-lead"><img class="rich-link-icon" src="https:\/\/cdn\.bsky\.app\/img\/avatar_thumbnail\/plain\/did:plc:o47m2tapdigvkrb6cc46awi6\/[a-z2-7]+@jpeg" alt=""[^>]*>BSkyCheck<\/span><\/a><template class="rich-link-card-template"><div class="rich-link-card-title">BSkyCheck<\/div>/,
  'a link with the card of its Open Graph tags, and no icon':
    /<span class="rich-link" data-source="open-graph"><a href="https:\/\/github\.com\/jupyter-book\/mystmd\/pull\/3083"[^>]*>jupyter[^<]*<\/a><template class="rich-link-card-template"><img class="rich-link-card-image" src="https:\/\/opengraph\.githubassets\.com\/[^"]+" alt="" loading="lazy"/,
  'a link to an account of Bluesky, with its avatar and the card of its profile, which the page completes':
    /<span class="rich-link" data-source="bluesky-profile" data-did="did:plc:yk4dd2qkboz2yv6tpubpc6co"><a href="https:\/\/bsky\.app\/profile\/dholms\.at"[^>]*><span class="rich-link-lead"><img class="rich-link-icon" src="https:\/\/cdn\.bsky\.app\/img\/avatar_thumbnail\/plain\/did:plc:yk4dd2qkboz2yv6tpubpc6co\/[^"]+"[^>]*>an<\/span> account of Bluesky<\/a><template class="rich-link-card-template"><div class="rich-link-card-banner"><\/div><img class="rich-link-card-avatar"[^>]*><div class="rich-link-card-title">daniel holmgren 🫠<\/div><div class="rich-link-card-handle">@dholms\.at<\/div><div class="rich-link-card-source">/,
  'a note called twice': /id="user-content-fnref-short-2"/,
  'a note of two paragraphs':
    /<li id="user-content-fn-long">\s*<p>[^<]*<\/p>\s*<p>/,
  'a citation in the text':
    /<a href="#cite-knuth1984" class="citation">Knuth \(1984\)<\/a>/,
  'a citation with a page':
    /<a href="#cite-lamport1994" class="citation">Lamport \(1994, ch\. 2\)<\/a>/,
  'citations in parentheses':
    /\(<a href="#cite-lamport1994" class="citation">Lamport, 1994<\/a>; <a href="#cite-bringhurst2004" class="citation">see also Bringhurst, 2004<\/a>\)/,
  'a citation of the year alone':
    /\(<a href="#cite-kernighan1988" class="citation">1988, p\. 6<\/a>\)/,
  'a citation of two authors': />Kernighan &#x26; Ritchie \(1988\)<\/a>/,
  'a citation of three authors': />Berners-Lee <em>et al\.<\/em> \(2005\)<\/a>/,
  'a {cite:t} role':
    /<a href="#cite-gruber2004" class="citation">Gruber \(2004\)<\/a> in the text/,
  'a {cite:p} role':
    /\(<a href="#cite-knuth1984" class="citation">Knuth, 1984<\/a>; <a href="#cite-gruber2004" class="citation">Gruber, 2004<\/a>\)/,
  'an escaped @': /as in @someone\./,
  'the references': /<section class="references"><h2 id="references">/,
  'a link to a heading': /<a href="#notes">the section on notes<\/a>/,
  'a labelled heading': /<h2 id="labels">/,
  'a numbered reference to a figure':
    /<a href="#fig-pipeline">Figure\u00a01<\/a>/,
  'a numbered reference to a table': /<a href="#tbl-syntax">Table\u00a01<\/a>/,
  'a numbered reference to an equation': /<a href="#eq-pythagoras">\(1\)<\/a>/,
  'a numbered reference to code': /<a href="#code-greet">Program\u00a01<\/a>/,
  'a numbered reference with its own text':
    /<a href="#fig-pipeline">Fig\. 1<\/a>/,
  'a reference without a text to a section':
    /<a href="#labels">References between parts<\/a> for a/,
  'a reference without a text to a figure':
    /<a href="#fig-pipeline">Figure\u00a01<\/a> for a figure/,
  'a labelled paragraph':
    /<p id="a-labelled-paragraph">[\s\S]*<a href="#a-labelled-paragraph">a link to it<\/a>/,
  'a labelled equation':
    /<div id="eq-pythagoras" class="equation"><span class="katex-display">/,
  'a figure with a caption, marked zoom':
    /<figure id="fig-pipeline" class="numbered"><a href="\/samples\/from-source-to-page\.svg" class="image-zoom" aria-haspopup="dialog"><img src="\/samples\/from-source-to-page\.svg"[^>]*class="align-center" width="90%"><\/a><figcaption><p><span class="caption-number">Figure\u00a01: <\/span>A figure/,
  'an image that is a link':
    /<a href="https:\/\/mystmd\.org\/guide\/figures" rel="noopener"><img src="\/samples\/from-source-to-page\.svg" alt="The same drawing, which leads to MyST&#x27;s guide to figures" class="align-center" width="40%"><\/a>/,
  'a pipe table': /<td><code>\*text\*<\/code><\/td>\s*<td><em>text<\/em><\/td>/,
  'a table with a caption':
    /<figure id="tbl-syntax" class="numbered"><figcaption><p><span class="caption-number">Table\u00a01: <\/span>What each/,
  'a table written as a list':
    /<figcaption><p>A table written as a list<\/p><\/figcaption><table>/,
  'a nested list': /<ol>\s*<li>\s*<p>A numbered item<\/p>\s*<ul>/,
  'a checklist': /<input type="checkbox" checked disabled> Write the post/,
  'a definition list': /<dl><dt>Role<\/dt><dd>/,
  'an attributed quotation':
    /<\/blockquote><figcaption><p>Harold Abelson and Gerald Jay Sussman<\/p>/,
  'a quote of what its address names, with the link to it':
    /<blockquote cite="(https:\/\/example\.com\/#:~:text=This%20domain%20is%20for%20use[^"]*permission\.)">\s*<p>This domain is for use in documentation examples without needing permission\.<\/p>\s*<\/blockquote><figcaption><p>The Example Domain, <a href="\1"[^>]*>example\.com<\/a>/,
  'a quote read from its page':
    /<blockquote cite="https:\/\/example\.com\/#:~:text=This%20is%20not,monitoring%20purposes\.">\s*<p>This is not a service; avoid relying on it for testing and monitoring purposes\.<\/p>/,
  'a quote that keeps the list of its page':
    /<p>Use context only if one of the following is true:<\/p>\s*<ul>\s*<li>The UA determines the quoted text is ambiguous<\/li>\s*<li>The quoted text contains 3 or fewer words<\/li>\s*<\/ul>\s*<\/blockquote><figcaption><p>URL Fragment Text Directives, <a [^>]*>wicg\.github\.io<\/a>/,
  'a quote of several passages':
    /<p>This domain … documentation examples … This is not a service … testing and monitoring purposes<\/p>/,
  'a quote whose page has other words':
    /<p><ins class="quote-changed" title="Quoted in this post as: “without asking for permission”">without needing permission<\/ins><\/p>/,
  'a quote of several passages, one of them written otherwise':
    /<p><ins class="quote-changed" title="Quoted in this post as: “documentation samples”">documentation examples<\/ins> … This is not a service<\/p>/,
  'a quote whose page no longer has it':
    /<p>A passage that was taken out of the page since\.<\/p>\s*<\/blockquote><figcaption><p><a [^>]*>example\.com<\/a><span class="quote-notice"> \(no longer found on the page\)<\/span>/,
  'a quote set from its address':
    /<p>another passage … taken out<\/p>\s*<p class="quote-missing">No longer on the page: these are the words its address holds\.<\/p>/,
  'a post of Bluesky, with who posted it and the link to it':
    /<figure class="network-post" data-network="bluesky"><figcaption><img [^>]*class="network-post-avatar"[^>]*><span class="network-post-who"><a class="network-post-name" href="https:\/\/bsky\.app\/profile\/did:plc:yk4dd2qkboz2yv6tpubpc6co"[^>]*>daniel holmgren[^<]*<\/a><\/span> <span class="network-post-posted">@dholms\.at · <a href="https:\/\/bsky\.app\/profile\/did:plc:yk4dd2qkboz2yv6tpubpc6co\/post\/3n3pp5ecxv227"[^>]*><time datetime="2026-12-02T21:25:02\.684Z">December 2, 2026<\/time> on\u00a0Bluesky<\/a>/,
  'the post a post of Bluesky quotes, with its links':
    /<p>TLS is the most important thing to upgrade rn<\/p><figure class="network-post" data-network="bluesky">.*<blockquote cite="[^"]*3n3plqadppc2k"><p><a href="https:\/\/bsky\.app\/profile\/did:plc:x2nsupeeo52oznrmplwapppl"[^>]*>@filippo\.abyssdomain\.expert<\/a> reads/,
  'the page a post of Bluesky links to':
    /<div class="network-post-card"><img [^>]*><p class="network-post-card-title"><a href="https:\/\/words\.filippo\.io\/nsa-advisory\/"[^>]*>What to Make of the NSA Advisory<\/a><\/p><p class="network-post-card-description">[^<]+<\/p><p class="network-post-card-host">words\.filippo\.io<\/p><\/div>/,
  'what Bluesky counted of a post':
    /<p class="network-post-counts" title="As Bluesky counted when this page was built"><span class="network-post-count" data-count="likes">24<span class="network-post-count-words"> likes · <\/span><\/span>/,
  'the check of an account of X and its affiliation':
    />Elon Musk<\/a><span class="network-post-badge" data-badge="blue" role="img" aria-label="Verified account" title="Verified account"><\/span><a class="network-post-affiliation" title="X" href="https:\/\/x\.com\/X"[^>]*><img src="https:\/\/pbs\.twimg\.com\/profile_images\/1955359038532653056\/OSHY3ewP_bigger\.jpg" alt="X"/,
  'a video of Bluesky played in the page, from its author’s server':
    /<blockquote cite="https:\/\/bsky\.app\/profile\/did:plc:wshs7t2adsemcrrd4snkeqli\/post\/3mmtph3xae22x"><p>gm tanglers! [\s\S]*?<div class="network-post-media"><video class="network-post-player" src="https:\/\/oysterling\.us-west\.host\.bsky\.network\/xrpc\/com\.atproto\.sync\.getBlob\?did=did%3Aplc%3Awshs7t2adsemcrrd4snkeqli&#x26;cid=bafkreigx6hl76ee6v5lbskoqf7udxdtx5qwoemza56kusqwwvtidi3s3gy" poster="https:\/\/video\.bsky\.app\/watch\/[^"]+\/thumbnail\.jpg" width="2800" height="1820" controls playsinline preload="none" aria-label="screen recording of pushing to a tangled knot, [^"]+"><\/video><\/div><\/blockquote>/,
  'a post of X, its video as a still':
    /<figure class="network-post" data-network="x">.*<blockquote cite="https:\/\/x\.com\/elonmusk\/status\/1585341984679469056"><p>Entering Twitter HQ – let that sink in!<\/p><div class="network-post-media"><a class="network-post-video" href="https:\/\/x\.com\/elonmusk\/status\/1585341984679469056" aria-label="Play the video on X"[^>]*><img /,
  'a post shown from its copy, its pictures in their places':
    /<blockquote cite="https:\/\/x\.com\/acme\/status\/9000000000000000001"><p>Our requests over the week[^<]*<\/p><div class="network-post-media"><div class="network-post-missing" style="aspect-ratio: 1200 \/ 800"><span>Image no longer available<\/span> <span class="network-post-missing-alt">“A chart of the requests[^<]*”<\/span><\/div>.*<p class="network-post-copied">No longer on X: shown as it was copied on November 20, 2026\.<\/p><\/figure>/,
  'a post of Bluesky its network no longer has':
    /<figure class="network-post network-post-unread" data-network="bluesky"><figcaption><a [^>]*>A post on Bluesky<\/a><span class="network-post-notice"> \(no longer found there\)<\/span><\/figcaption><blockquote [^>]*><p>A post that its author deleted since\.<\/p><\/blockquote><\/figure>/,
  'a note of margin.at, with the page it is about and the words it picks out':
    /<figure class="network-post" data-network="margin"><figcaption><img [^>]*class="network-post-avatar"[^>]*><span class="network-post-who"><a class="network-post-name" href="https:\/\/margin\.at\/profile\/did:plc:vtkhwe3kf5awbwey2ryipjoy"[^>]*>nrako\.com<\/a><\/span> <span class="network-post-posted">@nrako\.com · <a href="https:\/\/margin\.at\/did:plc:vtkhwe3kf5awbwey2ryipjoy\/note\/3n3nf5aqppr2k"[^>]*><time datetime="2026-12-01T23:20:41Z">December 1, 2026<\/time> on\u00a0margin\.at<\/a><\/span><\/figcaption><blockquote cite="[^"]*"><div class="network-post-target"><p class="network-post-target-page"><a href="https:\/\/nrako\.com\/posts\/hello-again-open-web"[^>]*>nrako\.com\/posts\/hello-again-open-web<\/a><\/p><blockquote class="network-post-passage" cite="https:\/\/nrako\.com\/posts\/hello-again-open-web"><p><a href="https:\/\/nrako\.com\/posts\/hello-again-open-web#:~:text=Bluesky%20and%20the-,AT%20Protocol%20for%20networking,-%2C%20aka%20reactions"[^>]*>AT Protocol for networking<\/a><\/p><\/blockquote><\/div><p>I'm also re-discovering/,
  'a highlight of margin.at, said as the mentions say it':
    /<figure class="network-post" data-network="margin" data-kind="highlight">.*<a href="https:\/\/nrako\.com\/posts\/hello-again-open-web#:~:text=Cool%20URIs%20don&#x27;t%20change"[^>]*>Cool URIs don't change<\/a><\/p><\/blockquote><\/div><p class="record-kind network-post-kind" data-kind="highlight">Highlighted<\/p><\/blockquote><div class="network-post-foot"><a class="network-post-action" data-action="annotate" href="https:\/\/margin\.at\/did:plc:vtkhwe3kf5awbwey2ryipjoy\/note\/3n3nfd3rkfv2v"[^>]*>Annotate<\/a><\/div><\/figure>/,
  'a link to a note of margin.at, with the card of the note':
    /<span class="rich-link" data-source="margin-note"><a href="https:\/\/margin\.at\/nrako\.com\/note\/3n3nf5aqppr2k"/,
  'an epigraph': /<figure class="numbered epigraph"><blockquote>/,
  "a callout with its kind's title, once":
    /<aside class="admonition note"><p class="admonition-title">Note<\/p><p>The body/,
  'a callout of a kind with another title':
    /<aside class="admonition warning"><p class="admonition-title">Mind the order<\/p><p>A label/,
  'a callout without a kind':
    /<aside class="admonition"><p class="admonition-title">A callout with its own title<\/p><p>It is/,
  'inline math': /<span class="katex">/,
  'a block of math': /<span class="katex-display">/,
  'highlighted code':
    /<pre class="shiki [^"]*" [^>]*><code class="language-\w+"><span class="line">/,
  'code with a caption':
    /<\/pre><figcaption><p><span class="caption-number">Program\u00a01: <\/span>A function with a caption<\/p><\/figcaption>/,
  'removed and added lines':
    /<span class="line diff remove">[\s\S]*<span class="line diff add">/,
  'a snippet with its number and caption':
    /<figure class="snippet" id="ex-unseen"><figcaption><p><span class="caption-number">Example.1: <\/span>Words that are there/,
  "a snippet's demo, with its CSS scoped to it":
    /<div class="snippet-demo not-prose"><style>@scope \{\n\.unseen \{\n {2}opacity: 0;\n\}\n\}<\/style><p>A sentence with <span class="unseen">words nobody sees<\/span> in it\.<\/p><\/div>/,
  "a snippet's sources":
    /<div class="snippet-sources"><div class="snippet-source"><p class="snippet-language">HTML<\/p><pre class="shiki [^>]*>[\s\S]*?<\/pre><\/div><div class="snippet-source"><p class="snippet-language">CSS<\/p><pre class="shiki [^>]*>[\s\S]*?<\/pre><\/div><\/div><\/figure>/,
  "a snippet's link to its own page":
    /<p class="snippet-alone"><a href="\/posts\/what-a-post-can-set\/snippets\/ex-unseen\?source" aria-label="Edit its sources"[^>]*><svg [\s\S]*?<\/svg><\/a><a href="\/posts\/what-a-post-can-set\/snippets\/ex-unseen" aria-label="On a page of its own"[^>]*><svg [\s\S]*?<\/svg><\/a><\/p><\/figcaption><div class="snippet-demo/,
  'a reference to a snippet': /<a href="#ex-unseen">Example.1<\/a> hides/,
  "a snippet's script, as a module after its HTML":
    /<button id="ex-shown-button">Show or hide the words<\/button><script type="module">\nconst words = document\.getElementById\('ex-shown-words'\)\n[\s\S]*?\n<\/script><\/div>/,
  'a script alone, run and not shown':
    /<div class="snippet-demo not-prose" hidden><script type="module">\nconsole\.log\('2 \+ 2 =', 2 \+ 2\)\n<\/script><\/div>/,
  "a snippet's console, after its sources":
    /<\/pre><\/div><\/div><div class="snippet-console not-prose"><pre role="log" aria-label="Console">2 \+ 2 = 4<\/pre><\/div><\/figure>/,
  'a block of HTML with Markdown inside':
    /<summary>A disclosure, closed by default<\/summary><p>Its content is <em>Markdown<\/em>\.<\/p><\/details>/,
  'a comment': /<!--This line is only in the source\.-->/,
}

for (const [piece, rendering] of Object.entries(pieces)) {
  test(`the sample sets ${piece}`, () => {
    assert.match(html, rendering)
  })
}

test('the sample lists the works it cites, and no other', () => {
  const entries = [...html.matchAll(/<li id="(cite-[^"]+)">/g)].map(
    (match) => match[1],
  )
  assert.deepEqual(entries, [
    'cite-berners-lee2005',
    'cite-bringhurst2004',
    'cite-gruber2004',
    'cite-kernighan1988',
    'cite-knuth1984',
    'cite-lamport1994',
  ])
})
