/**
 * Searching all guides (`/hub?q=`) and one guide (`/hub?q=&guide=`).
 *
 * Terms come from the guides found at run time (titles and headings as
 * phrases, heading words on their own), plus committed generic and
 * no-result terms. They give search a realistic mix of costs; checks don't
 * depend on which guides an environment has indexed. Each request is tagged
 * with its term's kind, so search speed can be read per kind.
 *
 * @module search
 */
import { check } from 'k6'
import { SharedArray } from 'k6/data'

import { searchResults } from './pages.js'
import { htmlOf, normaliseText, randomItem, tagged } from './requests.js'
import { getPage } from './session.js'
import { GENERIC_TERM_SHARE, NO_RESULT_TERM_SHARE } from './settings.js'

const TERM_KINDS = ['title', 'heading', 'word', 'generic', 'noResult']

const committedTerms = new SharedArray('search terms', () =>
  JSON.parse(open('../data/search-terms.json'))
)

const MIN_WORD_LENGTH = 5

const COMMON_WORDS = new Set([
  'about', 'after', 'before', 'their', 'there', 'these', 'those', 'where',
  'which', 'while', 'would', 'should', 'could', 'other', 'under'
])

// Headings are numbered "7.", "7.2" or "2 1".
const SECTION_NUMBER = /^(?:\d+(?:\.\d+)*\.?\s+)+/

/**
 * Search terms from the guides found on /hub: each title and heading as a
 * phrase, and the longer heading words on their own. Words that appear only
 * in a title are left out: search doesn't match them alone.
 *
 * @param {{ title: string, sections: { title: string }[] }[]} guides -
 *   Guides found by setup().
 * @returns {{ term: string, kind: string }[]} Terms, without repeats.
 */
function termsFromGuides (guides) {
  const terms = new Map()
  const add = (term, kind) => {
    if (!terms.has(term.toLowerCase())) {
      terms.set(term.toLowerCase(), { term, kind })
    }
  }

  guides.forEach((guide) => {
    const headings = guide.sections
      .map((section) => section.title.replace(SECTION_NUMBER, ''))
      .map(normaliseText)
      .filter(Boolean)

    add(guide.title, 'title')
    headings.forEach((heading) => add(heading, 'heading'))

    headings
      .flatMap((heading) => heading.toLowerCase().match(/\p{L}+/gu) || [])
      .filter((word) => word.length >= MIN_WORD_LENGTH &&
        !COMMON_WORDS.has(word))
      .forEach((word) => add(word, 'word'))
  })

  return [...terms.values()]
}

/**
 * Picks a search term: a no-result term, a generic one, or one from the
 * guides, in the shares the settings give.
 *
 * @param {{ term: string, kind: string }[]} discovered - Terms from setup().
 * @returns {{ term: string, kind: string }} The term.
 */
function pickTerm (discovered) {
  const roll = Math.random()
  const wanted = roll < NO_RESULT_TERM_SHARE
    ? 'noResult'
    : roll < NO_RESULT_TERM_SHARE + GENERIC_TERM_SHARE ? 'generic' : null

  if (!wanted) {
    return randomItem(discovered)
  }

  const committed = []
  for (const entry of committedTerms) {
    if (entry.kind === wanted) {
      committed.push(entry)
    }
  }

  return randomItem(committed)
}

/**
 * Searches all guides for a term, as the hub's search box does. Checks the
 * page is search results, not the guide list the UI falls back to when
 * search fails.
 *
 * @param {{ term: string, kind: string }} entry - The term and its kind.
 * @returns {ReturnType<typeof searchResults>} What the page showed.
 */
function searchGuides (entry) {
  const res = getPage(
    `/hub?q=${encodeURIComponent(entry.term)}`,
    tagged('hub_search', 'search', { tags: { term_kind: entry.kind } })
  )
  const found = searchResults(htmlOf(res))

  check(res, {
    'search returns 200': (r) => r.status === 200,
    'search shows results, not the fallback list': () => found.isResults,
    'search says how many guides it found': () => found.count !== null
  })

  if (entry.kind === 'noResult') {
    check(found, {
      'search for a no-result term says no guides have it': (f) =>
        f.count === 0 &&
        f.noResultsHeading === `There are no guides with ‘${entry.term}’`
    })
  }

  return found
}

/**
 * Searches inside one guide, as its "See all matches" link does. The guide
 * is one the previous search found the term in, so it must have matches.
 *
 * @param {{ term: string, kind: string }} entry - The term and its kind.
 * @param {string} guideId - The guide to search in.
 * @returns {ReturnType<typeof searchResults>} What the page showed.
 */
function searchGuide (entry, guideId) {
  const q = encodeURIComponent(entry.term)
  const res = getPage(
    `/hub?q=${q}&guide=${encodeURIComponent(guideId)}`,
    tagged('guide_search', 'search', { tags: { term_kind: entry.kind } })
  )
  const found = searchResults(htmlOf(res))

  check(res, {
    'search in a guide returns 200': (r) => r.status === 200,
    'search in a guide shows results, not the fallback list': () =>
      found.isResults,
    'search in a guide finds the matches the guide search found': () =>
      found.count > 0,
    'search in a guide links only to that guide': () =>
      found.links.every((link) => link.guideId === guideId)
  })

  return found
}

/**
 * Logs, once, any guide that a search for its own title doesn't find. Index
 * coverage differs between environments, so this warns rather than fails.
 *
 * @param {{ id: string, title: string }[]} guides - Guides found by setup().
 */
function warnOfUnsearchableGuides (guides) {
  const missing = guides.filter((guide) => {
    const res = getPage(
      `/hub?q=${encodeURIComponent(guide.title)}`,
      tagged('setup_search', 'setup')
    )

    return !searchResults(htmlOf(res)).links
      .some((link) => link.guideId === guide.id)
  })

  if (missing.length > 0) {
    console.warn(
      `Search doesn't find ${missing.length} of ${guides.length} guides by ` +
      `title (likely not indexed): ${missing.map((g) => g.id).join(', ')}`
    )
  }
}

export {
  pickTerm,
  searchGuide,
  searchGuides,
  TERM_KINDS,
  termsFromGuides,
  warnOfUnsearchableGuides
}
