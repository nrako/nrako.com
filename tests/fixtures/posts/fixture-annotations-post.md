---
title: Fixture annotations post
description: A test fixture that shows every way reader annotations are drawn.
date: 2026-01-10
listed: false
---

This post only exists for the e2e tests and for the fixtures' dev server, which
answer its annotations from `tests/fixtures/mentions/fixture-annotations-post.json`.
Each section says what its text is given. It is unlisted so that no other test
meets it.

## One annotation

A single reader picked out this whole sentence, and nothing else around it.

## The same words twice

Two readers picked out exactly these words, one on margin.at and one on Bluesky.

## Depth

Five readers picked out ever fewer words of this sentence, down to the word at
its heart. The marks go a step stronger for two, then for three: four and five
look as three, the strongest step.

## Partial overlaps

A chain of passages overlaps by a few words each, so the depth rises and falls
along the line as one passage ends and the next goes on.

## Touching passages

Two passages that touch end to end are painted side by side, at the same depth,
and the space between them is no passage's.

## Across lines and elements

One annotation runs across _emphasis_, a [link to the first section](#one-annotation)
and `some code`, then on far enough for the line to wrap in any window this
post is read in, so that its marks are on two lines at least.

## Within a link

The words of [this link and only these](#one-annotation) are an annotation: they
are painted, a press on them follows the link, and the list under the post is
the way to the annotation.

## Not marked

A followed reader picked out this sentence, and the site does not like their
note: it is listed under the post, without the heart of a like, and not marked
in the text.

Two more annotations are listed and not marked: one of words since edited out of
the post, and one of words a browser finds first in the title, Fixture
annotations post.
