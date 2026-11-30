/**
 * Switcher: the plan's worst-case caseworker, moving to a new guide every
 * few minutes through the day. One iteration is one guide switch: 1–2
 * searches, then opening a result. The virtual user signs in once and keeps
 * its session. Pinned guides aren't reopened here; morning-arrival does
 * that.
 *
 * @module switcher
 */
import { check, group } from 'k6'

import { openGuide } from '../lib/guide.js'
import { headingCount, listedGuides } from '../lib/pages.js'
import {
  htmlOf,
  randomInt,
  randomItem,
  tagged,
  thinkTime
} from '../lib/requests.js'
import { pickTerm, searchGuide, searchGuides } from '../lib/search.js'
import { ensureSignedIn, getPage } from '../lib/session.js'
import {
  GUIDE_SEARCH_SHARE,
  RECENTLY_OPENED_SHARE,
  SEARCHES_PER_SWITCH_MAX,
  SEARCHES_PER_SWITCH_MIN,
  SECTION_OPEN_SHARE
} from '../lib/settings.js'

/**
 * Opens the Recently opened page from the side navigation.
 */
function openRecentlyOpened () {
  const res = getPage(
    '/hub/recently-opened',
    tagged('hub_recently_opened', 'hub')
  )
  const doc = htmlOf(res)

  check(res, {
    'recently opened page returns 200': (r) => r.status === 200,
    'recently opened page counts the guides it lists': () =>
      headingCount(doc) === listedGuides(doc).length
  })
}

/**
 * The result links worth opening: reader guides only, as guide links
 * (`?q=`) and section links (`?section=…&q=`).
 *
 * @param {ReturnType<typeof searchGuides>} found - A search's results.
 * @param {Map<string, object>} guidesById - Reader guides.
 * @returns {{ guideLinks: object[], sectionLinks: object[] }} The links.
 */
function openableLinks (found, guidesById) {
  const links = found.links.filter((link) => guidesById.has(link.guideId))

  return {
    guideLinks: links.filter((link) => !link.href.includes('section=')),
    sectionLinks: links.filter((link) => link.href.includes('section='))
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
 * guide the first one found, as "See all matches in this guide" does.
 *
 * @param {object[]} terms - Terms from setup().
 * @param {Map<string, object>} guidesById - Reader guides.
 * @returns {ReturnType<typeof searchGuides> | null} The last results that
 *   had guides to open, if any.
 */
function runSearches (terms, guidesById) {
  const searches = randomInt(SEARCHES_PER_SWITCH_MIN, SEARCHES_PER_SWITCH_MAX)
  let last = null

  for (let index = 0; index < searches; index++) {
    if (index > 0) {
      thinkTime()
    }

    const sectionLinks = last
      ? openableLinks(last.found, guidesById).sectionLinks
      : []

    if (sectionLinks.length > 0 && Math.random() < GUIDE_SEARCH_SHARE) {
      const guideId = randomItem(sectionLinks).guideId
      group('Search in a guide', () => searchGuide(last.entry, guideId))
      continue
    }

    const entry = pickTerm(terms)
    const found = group('Search all guides', () => searchGuides(entry))
    const { guideLinks, sectionLinks: sections } =
      openableLinks(found, guidesById)

    if (guideLinks.length + sections.length > 0) {
      last = { entry, found }
    }
  }

  return last && last.found
}

/**
 * Opens a search result: a section link or a guide link in the shares the
 * settings give, or a random guide when nothing was found.
 *
 * @param {ReturnType<typeof searchGuides> | null} found - Results.
 * @param {Map<string, object>} guidesById - Reader guides.
 */
function openResult (found, guidesById) {
  const { guideLinks, sectionLinks } = found
    ? openableLinks(found, guidesById)
    : { guideLinks: [], sectionLinks: [] }

  const preferSection = Math.random() < SECTION_OPEN_SHARE
  const pool = (preferSection && sectionLinks.length) || !guideLinks.length
    ? sectionLinks
    : guideLinks
  const link = randomItem(pool)

  if (!link) {
    group('Open a guide', () =>
      openGuide(randomItem([...guidesById.values()]))
    )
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
  if (!ensureSignedIn()) {
    return
  }

  const guidesById = new Map(data.guides.map((guide) => [guide.id, guide]))

  if (Math.random() < RECENTLY_OPENED_SHARE) {
    group('Check recently opened guides', openRecentlyOpened)
    thinkTime()
  }

  const found = runSearches(data.terms, guidesById)

  thinkTime()

  openResult(found, guidesById)
}

export { switcher }
