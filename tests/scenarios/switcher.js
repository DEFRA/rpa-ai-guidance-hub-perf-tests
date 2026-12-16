/**
 * Switcher: the plan's worst-case caseworker, moving to a new guide every few
 * minutes through the day. One iteration is one guide switch: 1–2 searches,
 * then opening a result. Each switch is after the next guide in turn: it
 * searches for that guide's words and opens it from the results when they list
 * it. The virtual user signs in once and keeps its session. Pinned guides
 * aren't reopened here; morning-arrival does that.
 *
 * Smoke follows a fixed plan instead of chance, so one run always covers a
 * known-positive search, a no-result search, a search in a guide, and
 * opening both a section result and a guide result.
 *
 * @module switcher
 */
import { check, group } from 'k6'
import exec from 'k6/execution'

import * as config from '../lib/config.js'
import { openGuide } from '../lib/guide.js'
import * as guideSizes from '../lib/guide-sizes.js'
import * as pages from '../lib/pages.js'
import * as requests from '../lib/requests.js'
import * as search from '../lib/search.js'
import * as session from '../lib/session.js'
import * as settings from '../lib/settings.js'

/** Smoke's switches. `inGuide` reuses the previous search's term and guide. */
const SMOKE_PLANS = [
  {
    recentlyOpened: true,
    searches: [{ kind: 'heading' }, { inGuide: true }],
    open: 'section'
  },
  { searches: [{ kind: 'noResult' }, { kind: 'title' }], open: 'guide' }
]

/**
 * Opens the Recently opened page from the side navigation.
 */
function openRecentlyOpened () {
  const res = session.getPage(
    '/hub/recently-opened',
    requests.tagged('hub_recently_opened', 'hub')
  )
  const doc = requests.htmlOf(res)

  check(res, {
    'recently opened page returns 200': (r) => r.status === 200,
    'recently opened page counts the guides it lists': () =>
      pages.headingCount(doc) === pages.listedGuides(doc).length
  })
}

/**
 * The result links worth opening: reader guides only, as guide links
 * (`?q=`) and section links (`?section=…&q=`). Of each kind, only the wanted
 * guide's links if it has any.
 *
 * @param {ReturnType<typeof search.searchGuides>} found - A search's results.
 * @param {Map<string, object>} guidesById - Reader guides.
 * @param {string} wantedId - The guide this switch is after.
 * @returns {{ guideLinks: object[], sectionLinks: object[] }} The links.
 */
function openableLinks (found, guidesById, wantedId) {
  const links = found.links.filter((link) => guidesById.has(link.guideId))

  function wanted (pool) {
    const own = pool.filter((link) => link.guideId === wantedId)
    return own.length > 0 ? own : pool
  }

  return {
    guideLinks: wanted(links.filter((link) =>
      !link.href.includes('section='))),
    sectionLinks: wanted(links.filter((link) =>
      link.href.includes('section=')))
  }
}

/**
 * The query parameters a result link carries.
 *
 * @param {string} href - The link.
 * @returns {{ q?: string, section?: string }} Its `q` and `section`.
 */
function linkParams (href) {
  const query = (href.split('?')[1] || '').split('#')[0]

  return Object.fromEntries(query
    .split('&')
    .filter(Boolean)
    .map((pair) => pair.split('=').map((part) =>
      decodeURIComponent(part.replace(/\+/g, ' '))
    ))
    .filter(([key]) => key === 'q' || key === 'section'))
}

/**
 * Runs the iteration's searches. A later search sometimes looks inside a
 * guide an earlier search of all guides found, as "See all matches in this
 * guide" does.
 *
 * @param {object[]} terms - Terms from setup().
 * @param {Map<string, object>} guidesById - Reader guides.
 * @param {string} wantedId - The guide this switch is after.
 * @param {{ kind?: string, inGuide?: boolean }[]} [planned] - Smoke's fixed
 *   searches. Without it, the number and kind of searches are random.
 * @returns {ReturnType<typeof search.searchGuides> | null} The last results, of
 *   either kind, that had guides to open, if any.
 */
function runSearches (terms, guidesById, wantedId, planned) {
  const searches = planned
    ? planned.length
    : requests.randomInt(
      settings.SEARCHES_PER_SWITCH_MIN,
      settings.SEARCHES_PER_SWITCH_MAX
    )

  function hasOpenable (found) {
    const { guideLinks, sectionLinks } =
      openableLinks(found, guidesById, wantedId)
    return guideLinks.length + sectionLinks.length > 0
  }

  let lastAll = null
  let shown = null

  for (let index = 0; index < searches; index++) {
    if (index > 0) {
      requests.thinkTime()
    }

    const plan = planned ? planned[index] : {}
    const sectionLinks = lastAll
      ? openableLinks(lastAll.found, guidesById, wantedId).sectionLinks
      : []
    const inGuide = planned
      ? plan.inGuide === true
      : Math.random() < settings.GUIDE_SEARCH_SHARE

    if (sectionLinks.length > 0 && inGuide) {
      const guideId = requests.randomItem(sectionLinks).guideId
      const scoped = group('Search in a guide', () =>
        search.searchGuide(lastAll.entry, guideId)
      )

      if (hasOpenable(scoped)) {
        shown = scoped
      }

      continue
    }

    const entry = search.pickTerm(terms, wantedId, plan.kind)
    const found = group('Search all guides', () => search.searchGuides(entry))

    if (hasOpenable(found)) {
      lastAll = { entry, found }
      shown = found
    }
  }

  return shown
}

/**
 * Opens a search result: a section link or a guide link in the shares the
 * settings give, or the wanted guide directly when nothing was found.
 *
 * @param {ReturnType<typeof search.searchGuides> | null} found - Results.
 * @param {Map<string, object>} guidesById - Reader guides.
 * @param {string} wantedId - The guide this switch is after.
 * @param {'section' | 'guide'} [planned] - Smoke's fixed choice.
 */
function openResult (found, guidesById, wantedId, planned) {
  const { guideLinks, sectionLinks } = found
    ? openableLinks(found, guidesById, wantedId)
    : { guideLinks: [], sectionLinks: [] }

  const preferSection = planned
    ? planned === 'section'
    : Math.random() < settings.SECTION_OPEN_SHARE
  const pool = (preferSection && sectionLinks.length) || !guideLinks.length
    ? sectionLinks
    : guideLinks
  const link = requests.randomItem(pool)

  if (!link) {
    group('Open a guide', () => openGuide(guidesById.get(wantedId)))
    return
  }

  group('Open a search result', () =>
    openGuide(guidesById.get(link.guideId), linkParams(link.href))
  )
}

/**
 * One guide switch.
 *
 * @param {{ guides: object[], terms: object[] }} data - From setup().
 */
function switcher (data) {
  if (!session.ensureSignedIn()) {
    return
  }

  const guidesById = new Map(data.guides.map((guide) => [guide.id, guide]))
  const [wanted] = guideSizes.guidesForTurn(
    data.guides,
    exec.scenario.iterationInTest
  )
  const plan = config.IS_SMOKE
    ? SMOKE_PLANS[exec.vu.iterationInScenario % SMOKE_PLANS.length]
    : null

  const recentlyOpened = plan
    ? plan.recentlyOpened === true
    : Math.random() < settings.RECENTLY_OPENED_SHARE

  if (recentlyOpened) {
    group('Check recently opened guides', openRecentlyOpened)
    requests.thinkTime()
  }

  const found = runSearches(
    data.terms, guidesById, wanted.id, plan && plan.searches
  )

  requests.thinkTime()

  openResult(found, guidesById, wanted.id, plan && plan.open)
}

export { switcher }
