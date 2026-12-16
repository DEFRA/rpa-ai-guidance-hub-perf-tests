/**
 * Finds the guides at run time, for setup(). Real titles can't be committed
 * to this public repo, so every guide, heading and image comes from the
 * pages themselves.
 *
 * @module guide-discovery
 */
import { check } from 'k6'
import http from 'k6/http'

import * as config from './config.js'
import * as guideSizes from './guide-sizes.js'
import * as pages from './pages.js'
import * as requests from './requests.js'
import * as session from './session.js'
import * as settings from './settings.js'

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
    ? requests.htmlOf(
      session.getPage(clearHref, requests.tagged('setup_hub', 'setup'))
    )
    : hubDoc

  const guides = pages.listedGuides(doc)
  const count = pages.headingCount(doc)

  if (count !== guides.length) {
    throw new Error(
      `/hub says ${count} guides but links to ${guides.length}; ` +
      'guide discovery would miss some'
    )
  }

  return guides
}

/**
 * The size of a guide's images, from their headers, so setup() doesn't
 * download them. An image that gives no size counts as nothing and is logged.
 *
 * @param {string[]} images - Image paths from the guide page.
 * @returns {number} Bytes.
 */
function imageBytes (images) {
  if (images.length === 0) {
    return 0
  }

  const sizes = http.batch(images.map((path) => [
    'HEAD',
    requests.uiUrl(path),
    null,
    requests.tagged('setup_guide_image', 'setup', { redirects: 0 })
  ])).map((res) =>
    res.status === 200 ? Number(res.headers['Content-Length']) || 0 : 0
  )

  const unknown = sizes.filter((size) => size === 0).length

  if (unknown > 0) {
    console.warn(`setup: ${unknown} of a guide's ${images.length} images ` +
      'gave no size, so its size is understated')
  }

  return sizes.reduce((sum, size) => sum + size, 0)
}

/**
 * Opens a guide once to read its sections and measure its page and images.
 *
 * @param {{ id: string, title: string }} guide - A guide from the hub.
 * @returns {{ id: string, title: string,
 *   sections: { section: string, title: string }[],
 *   pageBytes: number, imageCount: number, imageBytes: number }} The guide.
 */
function readGuide (guide) {
  const res = session.getPage(`/guides/${encodeURIComponent(guide.id)}`,
    requests.tagged('setup_guide_page', 'setup'))
  const page = pages.guidePage(requests.htmlOf(res), guide.id)

  check(page, {
    'setup: guide page shows the title its hub link had': (p) =>
      p.title === guide.title
  }, requests.SETUP_TAGS)

  return {
    id: guide.id,
    title: guide.title,
    sections: page.sections,
    pageBytes: (res.body || '').length,
    imageCount: page.images.length,
    imageBytes: imageBytes(page.images)
  }
}

/**
 * Signs in, lists every guide on /hub and opens each once. Leaves out test
 * guides (titles starting PERF TEST).
 *
 * @returns {(ReturnType<typeof readGuide> & { size: string })[]} The guides
 *   readers will use, smallest first.
 * @throws {Error} If sign-in fails or fewer than MIN_GUIDES are found.
 */
function discoverGuides () {
  const signedIn = session.signIn({ setup: true })

  if (!signedIn.ok) {
    throw new Error('setup could not sign in with the mock; is ' +
      'AUTH_PROVIDER=local on the UI?')
  }

  const guides = everyListedGuide(signedIn.doc)
    .filter((guide) => !guide.title.startsWith(config.TEST_GUIDE_TITLE_PREFIX))

  if (guides.length < settings.MIN_GUIDES) {
    throw new Error(
      `Found ${guides.length} guides on /hub (not counting test guides); ` +
      `MIN_GUIDES is ${settings.MIN_GUIDES}`
    )
  }

  return guideSizes.withSizes(guides.map(readGuide))
}

export { discoverGuides }
