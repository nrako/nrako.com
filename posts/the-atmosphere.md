---
title: A better ATmosphere, protocols and standards
subtitle: The AT Protocol goes beyond Bluesky
description: 'What the AT Protocol became beyond Bluesky, and what this site now does with it.'
date: 2026-12-17
tags:
  - AT Protocol
  - Bluesky
  - Tangled
  - Open Web
thumbnail: /posts/the-atmosphere/card.png
site:
  thumbnailAlt: 'A page whose lines are grey bars, two passages tinted red and marked in its margin, under a popover of two annotations, a highlight and a reply, each with its counts and actions. Clapping hands and hearts in the background.'
  bskyUri: at://did:plc:vtkhwe3kf5awbwey2ryipjoy/app.bsky.feed.post/3n4va6gytus2r
  documentUri: at://did:plc:vtkhwe3kf5awbwey2ryipjoy/site.standard.document/3n4v5yx3fwkoi
---

While preparing the [previous post](https://nrako.com/posts/hello-again-open-web) and the machinery that makes this site work the way it does, I refreshed my knowledge of the [AT Protocol](https://atproto.com/). I'm glad I did, things are changing, fast...

:::{margin-note} https://margin.at/nrako.com/note/3n3nf5aqppr2k
:::

In 2024, I started {del}`using` browsing Bluesky. It looked like a very promising alternative
to X (formerly Twitter). It was, and it still is – [Bluesky](https://bsky.app) and the other entry points into the AT Protocol (e.g. [Blacksky](https://blacksky.community), [Eurosky](https://eurosky.tech), mu.social) – more relevant today than ever.

Two years later, Bluesky is going strong, and the AT Protocol is well on its
way to the stratosphere.

It goes well beyond Bluesky and microblogging.
It is not just an alternative to centralised social platforms, but a protocol for a truly social internet, with real digital sovereignty. A protocol that lets users own their
[identity](https://atproto.com/guides/identity), their
[data](https://atproto.com/guides/data-repos) and their
[hosting](https://atproto.com/guides/self-hosting) – while enabling absolute interoperability.

:::{linked-quote} https://atproto.com/guides/glossary#at-protocol:~:text=Protocol-,The,server
:::

atproto now carries [publishing](https://leaflet.pub),
[reading](https://read.skyreader.app), [annotating](https://margin.at),
[bookmarking](https://semble.so),
[tracking books](https://bookhive.buzz), [hosting code and running CI](https://tangled.org),
[registering domains](https://marque.at),
and soon [email](https://comail.at) and [payments](https://atmosphere.money),
each by a different app, on the same foundations for identity and data.
And [many more](https://atstore.fyi). Together, they make what the community
calls [the Atmosphere](https://atproto.com/guides/glossary#atmosphere): the ecosystem
around the protocol.

The next important extension of atproto is [spaces](https://atproto.com/blog/the-spaces-public-beta-is-now-live): private and
shared data, on a protocol where everything was public.

Anyone who builds for the web, developers first, should start paying attention to it.

Anyone who has been concerned about the state of the "Web" in the last decade(s) should really start getting invested in it.

## Understanding the problem

I really started to look into the AT Protocol as I was searching for a [comment/reaction solution for my posts on my website](https://nrako.com/posts/hello-again-open-web#reactions-on-bluesky). I wanted neither [Disqus](https://en.wikipedia.org/wiki/Disqus) nor Facebook's comments, or any similar solution. Nor did I want a comment system of my own to host, which would have implied identity management with sign-in/sign-up, social reactions (likes), content moderation, data persistence, data residency, etc.

Nobody would bother to sign up just to like or comment in a tiny silo like my site, and I did not want to build and maintain such a system, let alone push readers into it. And the easy way out, dropping a few embeds on my website – spyware in disguise – for the short-sighted convenience and reach of a centralised, locked-in audience, was an absolute no-go!

:::{image} /posts/the-atmosphere/embeds.png
:zoom:
:alt: The symbol of an overseeing digital eye, controlling a centralised private database with many users locked in, in its reach and under its control; a foreign comment box embedded in some website, spreading its control over the host page, leaving cookie crumbs and traces, topped by a consent dialog, "Your Data, Our Spoils!", with two options, "I Yield Everything" or "Play Whac-A-Mole to Refuse".
:::

Additionally, as I was eager to leverage some web standards capabilities which I felt were under-appreciated, I wanted to retain some level of control over the user experience to run my own experiments.

The AT Protocol turned out to be the perfect fit: readers reply to my posts from their own AT Protocol identity (a DID), their data stays theirs, hosted where they chose and yet directly readable, and sensible moderation exists while leaving me free to choose what I display and how.

## A record in the graph

This post is not only a page on this site. It is also a record in my own
repository on the AT Protocol. In short, my site is
also a standard.site.

[standard.site](https://standard.site) is a set of lexicons, the record types
of the protocol, for long-form publishing. No company owns it: it is maintained
by the developers who build on it, [Leaflet](https://leaflet.pub), [pckt](https://pckt.blog) and [Offprint](https://offprint.app) first, many more
since. A post published through any of those platforms is the same kind of record.
The sources of my posts are in [MyST](https://nrako.com/posts/hello-again-open-web#myst), in a [git repository](https://tangled.org/nrako.com/nrako.com) which stays their source of truth:
then my site publishes each of them as a [`site.standard.document`](https://lexicon.garden/lexicon/did:plc:re3ebnp5v7ffagz6rb6xfei4/site.standard.document), its text
included, as plain text and as Markdown, which any reader of the protocol can
read.

Because all my posts have an atproto address, other records can point at them. Subscribing to
the publication, recommending the post, commenting on it,
highlighting some of its words: each is a record in the reader's own
repository, which points at mine. Together, these links make a graph across the
whole Atmosphere, with no platform in the middle, no gatekeepers: any app can
read it, and add to it. The data outlives the app that wrote it: a record
written in one app can be read by apps that did not even exist yet.

:::{figure} /posts/the-atmosphere/graph.svg
:label: fig-atmosphere-graph
:alt: Five records in five readers' repositories, written by Standard Reader, Skyreader, Leaflet, margin.at and Bluesky, each point at this post's records in nrako.com's repository: the subscription at the publication, the others at the post's document.
:align: center

Different apps, different repositories, the same target.
:::

RSS and Atom did part of this for blogs, and still do: this site keeps its
[feeds](/feed). But a feed is a file on one site, and what links to it stays
scattered across the web. Any graph and social aspect had to be wrapped around the feed by an app, generally within a walled garden.

Now apps like [Skyreader](https://read.skyreader.app) or [Standard Reader](https://standard-reader.app/) show a post with the
discussion and activity around it, read from the Atmosphere and written back
onto it.

This site reads that graph too.

## Social and standards

:::{image} /posts/the-atmosphere/card.png
:zoom:
:alt: A page whose lines are grey bars, two passages tinted red and marked in its margin, under a popover of two annotations, a highlight and a reply, each with its counts and actions. Clapping hands and hearts in the background.
:::

Under this post,
the reactions say what points at it from anywhere on the AT Protocol, not only
from Bluesky. A post on Bluesky that links to it, a note on
[margin.at](https://margin.at), a card in [Semble](https://semble.so), a
comment in [Leaflet](https://leaflet.pub): each is a record in its author's own
repository, written by an app I never had to integrate. The likes add up the
recommendations of the post, made in a reader such as
[Standard Reader](https://standard-reader.app), and the likes of its
announcement on Bluesky.

:::{figure} /posts/the-atmosphere/reactions.png
:zoom:
:label: fig-reactions
:alt: The reactions under an example post: 3 likes, 7 mentions and 4 annotations, the annotations open. Tia highlighted the words "the margin belongs to the reader" on margin.at, and Amin linked to them from a post on Bluesky; a small avatar of nrako with a heart says the site's account liked both.

The reactions under a post, its annotations open. The post and its readers are made up.
:::

To find them, the site asks two places: Bluesky's search, for the posts that
link to this site, and, for the records of every other app,
[Constellation](https://constellation.microcosm.blue), a community index of
every link found in the network's records, to another record, an account or
any page of the web. No API key and no sign-in on either, and nothing to send:
unlike Webmention or Pingback, the web's backlink standards that never took
off, no site has to notify another, the links are found where they are
written.

:::{figure} /posts/the-atmosphere/mentions.png
:zoom:
:label: fig-mentions
:width: 70%
:align: center
:alt: The page of the mentions of an example post, newest first: notes on margin.at and posts on Bluesky with their passages and counts, a Leaflet comment named by its author only, and the mention of a new account, quarantined, its handle cut to "ama…".

Every mention of a post, on a page of its own. The post and its readers are made up.
:::

Some of these records point at words, not only at the page. A highlight on
margin.at names the passage it picks out, and so does a Bluesky post whose
link carries a text fragment (`#:~:text=`).

:::{linked-quote} https://nrako.com/posts/hello-again-open-web#:~:text=select%20some%20text,the%20selection
:::

My site finds them, and can show them as annotations if I decide to.

Who decides what shows? Not a list kept in a database of mine, but my own
records on the protocol: the accounts I follow, the records I like, the
accounts I block, the replies I hide on Bluesky. A highlight shows under the post if I follow its author, and
its words are marked in the text once I like it; taking the like back undoes
it. The moderation of this page lives in the same
network as the reactions.

:::{figure} /posts/the-atmosphere/marked.png
:zoom:
:label: fig-marked
:alt: A paragraph of an example post with the words "the margin belongs to the reader" tinted, and under them a popover listing the two records that picked them out: Tia's highlight on margin.at, with Annotate and Share, and Amin's post on Bluesky, with Reply and Share.

Words I liked a highlight of are marked in the text; a press shows who picked them out. The post and its readers are made up.
:::

So try it: highlight a passage of this post with margin.at, or share a link to
some of its words on Bluesky: it is counted here within minutes.
Curious how it works? The source code of this site is now on
[Tangled](https://tangled.org/nrako.com/nrako.com), a git forge on the
Atmosphere too. Moved out from GitHub, I needed a change of atmosphere...
