/**
 * Cloudflare Web Analytics: a script that reports each view of a page to
 * Cloudflare, without a cookie, storage or a fingerprint of the visitor.
 * https://developers.cloudflare.com/web-analytics/
 */

export interface AnalyticsOptions {
  /** The site's token in Web Analytics. Every page shows it: not a secret */
  token: string
  /** Whether the pages built are those of the deployed site */
  deployed: boolean
}

export const analytics: AnalyticsOptions = {
  // From the Cloudflare dashboard (Web Analytics, the site's JS snippet).
  // Without a token no page reports
  token: 'dbed8bb39dcb4f449662dd38a2448cb7',
  // `pnpm run deploy` builds with `DEPLOY=1`. No other build reports: a dev
  // server, a preview or a run of the tests is no visit
  deployed: process.env.DEPLOY === '1',
}

export const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js'

export interface Beacon {
  src: string
  /** The value of the script's `data-cf-beacon` */
  config: string
}

/** The script a page reports its views with, when it does */
export function beacon(options: AnalyticsOptions = analytics) {
  if (!options.deployed || !options.token) return undefined

  const reports: Beacon = {
    src: BEACON_SRC,
    config: JSON.stringify({ token: options.token }),
  }
  return reports
}
