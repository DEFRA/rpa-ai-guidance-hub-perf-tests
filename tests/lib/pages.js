/**
 * Reads what the journeys need from the UI's pages. Selectors follow the
 * UI's templates: hub/page.njk, common/guide-list.njk,
 * hub/partials/search-results.njk and guide/page.njk.
 *
 * @module pages
 */
import * as requests from './requests.js'

const GUIDE_HREF = /^\/guides\/([^/?#]+)(?:[?#]|$)/

const GUIDE_LIST = '#guide-results'

const SEARCH_RESULTS = '#search-results'

/**
 * The guide id in a `/guides/{id}` link, or null for any other link.
 *
 * @param {string} href - A link's href.
 * @returns {string | null} The guide id.
 */
function guideIdOf (href) {
  const match = GUIDE_HREF.exec(href || '')

  return match ? decodeURIComponent(match[1]) : null
}

/**
 * Each guide a hub list shows (all guides, pinned or recently opened), from
 * its row's title link. Leaves out the side navigation's own links.
 *
 * @param {import('k6/html').Selection | null} doc - Parsed hub page.
 * @returns {{ id: string, title: string }[]} The guides, in page order.
 */
function listedGuides (doc) {
  if (!doc) {
    return []
  }

  return doc
    .find(`${GUIDE_LIST} .app-search-results__name a`)
    .toArray()
    .map((link) => ({
      id: guideIdOf(link.attr('href')),
      title: requests.normaliseText(link.text())
    }))
    .filter((guide) => guide.id)
}

/**
 * The count in a list's heading, such as "19 guides".
 *
 * @param {import('k6/html').Selection | null} doc - Parsed hub page.
 * @param {string} [scope] - Selector of the list.
 * @returns {number | null} The count, or null if there is no such heading.
 */
function headingCount (doc, scope = GUIDE_LIST) {
  const match = /^(\d+) /.exec(requests.textOf(doc, `${scope} h2`))

  return match ? Number(match[1]) : null
}

/**
 * The pin forms on the Pinned page: each pinned guide and where it is among
 * the user's pins, which unpinning needs.
 *
 * @param {import('k6/html').Selection | null} doc - Parsed /hub/pinned.
 * @returns {{ guideId: string, position: string, sectionId?: string }[]}
 *   Whole-guide pins (section pins are left out).
 */
function pinForms (doc) {
  if (!doc) {
    return []
  }

  return doc
    .find(`${GUIDE_LIST} form.app-pin-toggle`)
    .toArray()
    .map((form) => ({
      guideId: form.find('input[name="guideId"]').attr('value'),
      position: form.find('input[name="position"]').attr('value'),
      sectionId: form.find('input[name="sectionId"]').attr('value')
    }))
    .filter((pin) => pin.guideId && pin.position !== undefined &&
      !pin.sectionId)
}

/**
 * What a search page shows: whether it is a results page at all (search
 * failing falls back to the guide list), the count in its heading, the
 * guide ids it links to, and its no-results heading.
 *
 * @param {import('k6/html').Selection | null} doc - Parsed /hub?q= page.
 * @returns {{ isResults: boolean, count: number | null,
 *   links: { href: string, guideId: string, text: string }[],
 *   noResultsHeading: string }} The results.
 */
function searchResults (doc) {
  if (!doc || doc.find(SEARCH_RESULTS).size() === 0) {
    return { isResults: false, count: null, links: [], noResultsHeading: '' }
  }

  const links = doc
    .find(`${SEARCH_RESULTS} a`)
    .toArray()
    .map((link) => ({
      href: link.attr('href'),
      guideId: guideIdOf(link.attr('href')),
      text: requests.normaliseText(link.text())
    }))
    .filter((link) => link.guideId)

  return {
    isResults: true,
    count: headingCount(doc, SEARCH_RESULTS),
    links,
    noResultsHeading: requests.textOf(
      doc, `${SEARCH_RESULTS} h3.govuk-heading-m`
    )
  }
}

/**
 * A guide page's title, sections and image URLs.
 *
 * @param {import('k6/html').Selection | null} doc - Parsed guide page.
 * @param {string} guideId - The guide's id, to pick out its own images.
 * @returns {{ title: string,
 *   sections: { section: string, title: string }[],
 *   images: string[] }} What the page has.
 */
function guidePage (doc, guideId) {
  if (!doc) {
    return { title: '', sections: [], images: [] }
  }

  const sections = doc
    .find('a.app-guide-contents__section-link')
    .toArray()
    .map((link) => ({
      section: link.attr('data-guide-contents-section'),
      title: requests.normaliseText(link.text())
    }))
    .filter((entry) => entry.section && entry.title)

  const assetPrefix = `/guides/${encodeURIComponent(guideId)}/assets/`
  const images = doc
    .find('img')
    .toArray()
    .map((img) => img.attr('src'))
    .filter((src) => src && src.startsWith(assetPrefix))

  return {
    title: requests.textOf(doc, 'h1.app-guide-title'),
    sections,
    images: [...new Set(images)]
  }
}

/**
 * The static files a page loads: its stylesheet, scripts and the logo.
 *
 * @param {import('k6/html').Selection | null} doc - Parsed page.
 * @returns {string[]} Their paths.
 */
function staticAssets (doc) {
  if (!doc) {
    return []
  }

  const stylesheets = doc.find('link[rel="stylesheet"]').toArray()
    .map((link) => link.attr('href'))
  const scripts = doc.find('script[src]').toArray()
    .map((script) => script.attr('src'))
  const images = doc.find('img').toArray()
    .map((img) => img.attr('src'))

  return [...new Set([...stylesheets, ...scripts, ...images])]
    .filter((path) => path && path.startsWith('/public/'))
}

export {
  guideIdOf,
  guidePage,
  headingCount,
  listedGuides,
  pinForms,
  searchResults,
  staticAssets
}
