/**
 * Searching all guides (`/hub?q=`) and one guide (`/hub?q=&guide=`).
 *
 * Terms come from the guides setup() found search can find (titles and
 * headings as phrases, heading words on their own), plus committed generic
 * and no-result terms. They give search a realistic mix of costs. Terms from
 * the guides are known positives: a title must find its own guide, and a
 * heading or word at least one guide. Each request is tagged with its
 * term's kind, so search speed can be read per kind.
 *
 * @module search
 */
import { check } from 'k6'
import { SharedArray } from 'k6/data'

import * as pages from './pages.js'
import * as requests from './requests.js'
import * as session from './session.js'
import * as settings from './settings.js'

const TERM_KINDS = ['title', 'heading', 'word', 'generic', 'noResult']

const COMMITTED_KINDS = new Set(['generic', 'noResult'])

const committedTerms = new SharedArray('search terms', () =>
  JSON.parse(open('../data/search-terms.json'))
)

const MIN_WORD_LENGTH = 5

const COMMON_WORDS = new Set([
  'about', 'after', 'before', 'their', 'there', 'these', 'those', 'where',
  'which', 'while', 'would', 'should', 'could', 'other', 'under'
])

/** Heading numbers such as "7.", "7.2" or "2 1". */
const SECTION_NUMBER = /^(?:\d+(?:\.\d+)*\.?\s+)+/

/**
 * Search terms from guides search can find: each title and heading as a
 * phrase, and the longer heading words on their own. Words that appear only
 * in a title are left out: search doesn't match them alone. A title keeps
 * its guide's id, so a search for it can check it finds that guide. Every
 * term keeps the ids of all guides it came from, so a journey can search for
 * a chosen guide.
 *
 * @param {{ id: string, title: string, sections: { title: string }[] }[]}
 *   guides - Searchable guides found by setup().
 * @returns {{ term: string, kind: string, guideId?: string,
 *   guideIds: string[] }[]} Terms, without repeats.
 */
function termsFromGuides (guides) {
  const terms = new Map()
  function add (term, kind, id, extra = {}) {
    const key = term.toLowerCase()

    if (!terms.has(key)) {
      terms.set(key, { term, kind, guideIds: [], ...extra })
    }

    const { guideIds } = terms.get(key)

    if (!guideIds.includes(id)) {
      guideIds.push(id)
    }
  }

  guides.forEach((guide) => {
    const headings = guide.sections
      .map((section) => section.title.replace(SECTION_NUMBER, ''))
      .map(requests.normaliseText)
      .filter(Boolean)

    add(guide.title, 'title', guide.id, { guideId: guide.id })
    headings.forEach((heading) => add(heading, 'heading', guide.id))

    headings
      .flatMap((heading) => heading.toLowerCase().match(/\p{L}+/gu) || [])
      .filter((word) => word.length >= MIN_WORD_LENGTH &&
        !COMMON_WORDS.has(word))
      .forEach((word) => add(word, 'word', guide.id))
  })

  return [...terms.values()]
}

/**
 * Picks a search term: a no-result term, a generic one, or one from the
 * guides, in the shares the settings give, or of the kind asked for. One from
 * the guides is the given guide's own, if it has any.
 *
 * @param {{ term: string, kind: string, guideIds: string[] }[]} discovered -
 *   Terms from setup().
 * @param {string} guideId - The guide the search is meant to lead to.
 * @param {string} [kind] - One of TERM_KINDS, to pick that kind only.
 * @returns {{ term: string, kind: string }} The term.
 */
function pickTerm (discovered, guideId, kind) {
  function pickFrom (entries) {
    const own = entries.filter((entry) => entry.guideIds.includes(guideId))
    return requests.randomItem(own.length > 0 ? own : entries)
  }

  const roll = Math.random()
  const { GENERIC_TERM_SHARE, NO_RESULT_TERM_SHARE } = settings
  const wanted = kind || (roll < NO_RESULT_TERM_SHARE
    ? 'noResult'
    : roll < NO_RESULT_TERM_SHARE + GENERIC_TERM_SHARE ? 'generic' : null)

  if (!wanted) {
    return pickFrom(discovered)
  }

  if (!COMMITTED_KINDS.has(wanted)) {
    return pickFrom(discovered.filter((entry) => entry.kind === wanted))
  }

  const committed = []
  for (const entry of committedTerms) {
    if (entry.kind === wanted) {
      committed.push(entry)
    }
  }

  return requests.randomItem(committed)
}

/**
 * Checks a search for a term from the guides found what that term must
 * find: its own guide for a title, at least one guide otherwise. A
 * no-result term must find nothing; a generic one may find anything.
 *
 * @param {ReturnType<typeof pages.searchResults>} found - What the page showed.
 * @param {{ term: string, kind: string, guideId?: string }} entry - The
 *   term searched for.
 */
function checkFound (found, entry) {
  if (entry.kind === 'title') {
    check(found, {
      'search for a guide\'s title lists that guide': (f) =>
        f.links.some((link) => link.guideId === entry.guideId)
    })
  } else if (entry.kind === 'heading' || entry.kind === 'word') {
    check(found, {
      'search for words from a searchable guide finds at least one guide':
        (f) => f.count > 0 && f.links.length > 0
    })
  } else if (entry.kind === 'noResult') {
    check(found, {
      'search for a no-result term says no guides have it': (f) =>
        f.count === 0 &&
        f.noResultsHeading === `There are no guides with ‘${entry.term}’`
    })
  }
}

/**
 * Searches all guides for a term, as the hub's search box does. Checks the
 * page is search results, not the guide list the UI falls back to when
 * search fails.
 *
 * @param {{ term: string, kind: string }} entry - The term and its kind.
 * @returns {ReturnType<typeof pages.searchResults>} What the page showed.
 */
function searchGuides (entry) {
  const res = session.getPage(
    `/hub?q=${encodeURIComponent(entry.term)}`,
    requests.tagged('hub_search', 'search', { tags: { term_kind: entry.kind } })
  )
  const found = pages.searchResults(requests.htmlOf(res))

  check(res, {
    'search returns 200': (r) => r.status === 200,
    'search shows results, not the fallback list': () => found.isResults,
    'search says how many guides it found': () => found.count !== null
  })

  checkFound(found, entry)

  return found
}

/**
 * Searches inside one guide, as its "See all matches" link does. The guide
 * is one the previous search found the term in, so it must have matches.
 *
 * @param {{ term: string, kind: string }} entry - The term and its kind.
 * @param {string} guideId - The guide to search in.
 * @returns {ReturnType<typeof pages.searchResults>} What the page showed.
 */
function searchGuide (entry, guideId) {
  const q = encodeURIComponent(entry.term)
  const res = session.getPage(
    `/hub?q=${q}&guide=${encodeURIComponent(guideId)}`,
    requests.tagged('guide_search', 'search', {
      tags: { term_kind: entry.kind }
    })
  )
  const found = pages.searchResults(requests.htmlOf(res))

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
 * The guides a search for their own title finds, for setup(). Logs any it
 * doesn't, and fails the run when too few are found: with an empty or
 * partial index the load would skip result pages, guide searches and
 * opening guides from results.
 *
 * @param {{ id: string, title: string }[]} guides - Guides found by setup().
 * @returns {{ id: string, title: string }[]} The guides search finds.
 * @throws {Error} If fewer than MIN_SEARCHABLE_SHARE of them are found.
 */
function searchableGuides (guides) {
  const searchable = guides.filter((guide) => {
    const res = session.getPage(
      `/hub?q=${encodeURIComponent(guide.title)}`,
      requests.tagged('setup_search', 'setup')
    )

    return pages.searchResults(requests.htmlOf(res)).links
      .some((link) => link.guideId === guide.id)
  })

  const missing = guides.filter((guide) => !searchable.includes(guide))

  if (missing.length > 0) {
    console.warn(
      `Search doesn't find ${missing.length} of ${guides.length} guides by ` +
      `title (likely not indexed): ${missing.map((g) => g.id).join(', ')}`
    )
  }

  const covered = check(searchable, {
    'setup: search finds enough guides by title': (found) =>
      found.length > 0 &&
      found.length >= Math.ceil(guides.length * settings.MIN_SEARCHABLE_SHARE)
  }, requests.SETUP_TAGS)

  if (!covered) {
    throw new Error(
      `Search finds ${searchable.length} of ${guides.length} guides by ` +
      `title; MIN_SEARCHABLE_SHARE is ${settings.MIN_SEARCHABLE_SHARE}. ` +
      'Is the search index built?'
    )
  }

  return searchable
}

export {
  pickTerm,
  searchableGuides,
  searchGuide,
  searchGuides,
  TERM_KINDS,
  termsFromGuides
}
