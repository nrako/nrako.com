---
title: Fixture unlisted post
description: A test fixture that stands in for a post that is not listed.
date: 2026-02-01
listed: false
site:
  documentUri: at://did:plc:vtkhwe3kf5awbwey2ryipjoy/site.standard.document/3bbbbbbbbbbbb
---

This post only exists for the e2e tests. It is the newest of the fixture posts
and says `listed: false`: it has its pages, and no listing or feed shows it.

:::{snippet} A fixture snippet of an unlisted post
:label: ex-unlisted

```html
<p>Reached by its address.</p>
```
:::
