/**
 * Finds the guides at run time, for setup(). Real titles can't be committed
 * to this public repo, so every guide, heading and image comes from the
 * pages themselves.
 *
 * @module guide-discovery
 */
import { check } from 'k6'

import { TEST_GUIDE_TITLE_PREFIX } from './config.js'
import { guidePage, headingCount, listedGuides } from './pages.js'
import { htmlOf, SETUP_TAGS, tagged } from './requests.js'
import { getPage, signIn } from './session.js'
import { MIN_GUIDES } from './settings.js'

/**
 * The hub's full guide list. If the hub opens filtered, clears the filters
 * with the page's own link, then checks the list's "N guides" heading
 * matches the guides it links to.
 *
 * @param {import('k6/html').Selection} hubDoc - The hub after sign-in.
 * @returns {{ id: string, title: string }[]} Every guide listed.
 * @throws {Error} If the heading's count and the links disagree.
 */
function everyListedGuide (hubDoc) {
  const clearHref = hubDoc.find('a.app-hub-filters__clear').attr('href')
  const doc = clearHref
    ? htmlOf(getPage(clearHref, tagged('setup_hub', 'setup')))
    : hubDoc

  const guides = listedGuides(doc)
  const count = headingCount(doc)

  if (count !== guides.length) {
    throw new Error(
      `/hub says ${count} guides but links to ${guides.length}; ` +
      'guide discovery would miss some'
    )
  }

  return guides
}

/**
 * Opens a guide once to read its sections and images.
 *
 * @param {{ id: string, title: string }} guide - A guide from the hub.
 * @returns {{ id: string, title: string,
 *   sections: { section: string, title: string }[],
 *   imageCount: number }} The guide.
 */
function readGuide (guide) {
  const res = getPage(`/guides/${encodeURIComponent(guide.id)}`,
    tagged('setup_guide_page', 'setup'))
  const page = guidePage(htmlOf(res), guide.id)

  check(page, {
    'setup: guide page shows the title its hub link had': (p) =>
      p.title === guide.title
  }, SETUP_TAGS)

  return {
    id: guide.id,
    title: guide.title,
    sections: page.sections,
    imageCount: page.images.length
  }
}

/**
 * Signs in, lists every guide on /hub and opens each once. Leaves out test
 * guides (titles starting PERF TEST).
 *
 * @returns {ReturnType<typeof readGuide>[]} The guides readers will use.
 * @throws {Error} If sign-in fails or fewer than MIN_GUIDES are found.
 */
function discoverGuides () {
  const session = signIn({ setup: true })

  if (!session.ok) {
    throw new Error('setup could not sign in with the mock; is ' +
      'AUTH_PROVIDER=local on the UI?')
  }

  const guides = everyListedGuide(session.doc)
    .filter((guide) => !guide.title.startsWith(TEST_GUIDE_TITLE_PREFIX))

  if (guides.length < MIN_GUIDES) {
    throw new Error(
      `Found ${guides.length} guides on /hub (not counting test guides); ` +
      `MIN_GUIDES is ${MIN_GUIDES}`
    )
  }

  return guides.map(readGuide)
}

export { discoverGuides }
