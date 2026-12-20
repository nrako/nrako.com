# nrako.com

Personal website for [@nrako.com](https://tangled.org/nrako.com).

The repository lives on Tangled, at
[tangled.org/nrako.com/nrako.com](https://tangled.org/nrako.com/nrako.com):
issues, pull requests and CI are there.
[github.com/nrako/nrako.com](https://github.com/nrako/nrako.com) is a mirror.

Built with [Astro](https://astro.build) v7 + Preact + TailwindCSS v4.
Runs on [Node.js](https://nodejs.org) with [pnpm](https://pnpm.io) and deploys
to [Cloudflare Workers](https://workers.cloudflare.com) via
[@astrojs/cloudflare](https://docs.astro.build/en/guides/integrations-guide/cloudflare/).

## Prerequisites

Node.js and pnpm, at the versions pinned in [`mise.toml`](./mise.toml). With
[mise](https://mise.jdx.dev):

```bash
mise install
```

## Setup

```bash
pnpm install
```

Dependency install scripts do not run; see the security notes in
[`AGENTS.md`](./AGENTS.md).

## Common tasks

```bash
pnpm run dev             # Astro dev server on localhost:4321
pnpm run build           # Production build (dist/client + dist/server)
pnpm run build:fresh     # Refresh the 24-hour link card and publication discovery cache
pnpm run preview         # Preview the built Worker locally in workerd
pnpm run check           # Astro type check
pnpm run lint            # Oxlint + ESLint
pnpm run format          # Oxfmt
pnpm run test:unit       # Unit tests of the post markup (node:test)
pnpm run test:e2e        # Playwright e2e (chromium/firefox/webkit/mobile-chrome)
pnpm run test:e2e:fixtures  # Same, with the site built from fixture posts
pnpm run deploy:site     # Build and deploy the site alone for post updates
pnpm run deploy          # Deploy the site and both standalone Workers
```

See [`AGENTS.md`](./AGENTS.md) for architecture notes, runtime caveats and
deployment details.

## License

See [LICENSE.md](./LICENSE.md).
