/**
 * Opening a guide: the page, then all of its images in parallel, every time.
 * Images are never treated as cached, so results are a cold-cache worst case.
 *
 * @module guide
 */
import { check } from 'k6'
import http from 'k6/http'

import * as metrics from './metrics.js'
import * as pages from './pages.js'
import * as requests from './requests.js'
import * as session from './session.js'
import { fetchStaticAssets } from './static-assets.js'

/**
 * The address of a guide, with search words and a section if given.
 *
 * @param {string} guideId - The guide.
 * @param {object} [options] - Optional search words and section.
 * @param {string} [options.q] - Words searched for.
 * @param {string} [options.section] - Section to open at.
 * @returns {string} The path.
 */
function guidePath (guideId, { q, section } = {}) {
  const params = [
    section && `section=${encodeURIComponent(section)}`,
    q && `q=${encodeURIComponent(q)}`
  ].filter(Boolean)
  const query = params.length ? `?${params.join('&')}` : ''

  return `/guides/${encodeURIComponent(guideId)}${query}`
}

/**
 * How a guide was opened, for the `guide_open` tag.
 *
 * @param {string} [q] - Words searched for.
 * @param {string} [section] - Section opened at.
 * @returns {'section' | 'with_search' | 'plain'} The kind of open.
 */
function openKind (q, section) {
  if (section) {
    return 'section'
  }

  return q ? 'with_search' : 'plain'
}

/**
 * Fetches all of a guide's images at once, as a browser scrolling the whole
 * guide would.
 *
 * @param {string[]} images - Image paths from the guide page.
 */
function fetchImages (images) {
  if (images.length === 0) {
    return
  }

  const responses = http.batch(images.map((path) => [
    'GET',
    requests.uiUrl(path),
    null,
    requests.tagged('guide_image', 'image', { responseType: 'none' })
  ]))

  responses.forEach((res) => check(res, {
    'guide image loads as an image': (r) => r.status === 200 &&
      /^image\//.test(r.headers['Content-Type'] || '')
  }))
}

/**
 * Opens a guide as a caseworker does: the page, then all of its images.
 * Static files are fetched afterwards, once per virtual user, outside the
 * guide_full_load timing.
 *
 * @param {{ id: string, title: string, size: string }} guide - The guide to
 *   open.
 * @param {object} [options] - Optional search words and section.
 * @param {string} [options.q] - Words searched for, as a search result link
 *   carries them.
 * @param {string} [options.section] - Section to open at.
 * @returns {boolean} Whether the page showed the guide.
 */
function openGuide (guide, { q, section } = {}) {
  const name = q ? 'guide_page_with_search' : 'guide_page'
  const openedAt = {
    guide_open: openKind(q, section),
    guide_size: guide.size
  }
  const started = Date.now()

  const res = session.getPage(
    guidePath(guide.id, { q, section }),
    requests.tagged(name, 'guide', { responseType: 'text', tags: openedAt })
  )
  const doc = requests.htmlOf(res)
  const page = pages.guidePage(doc, guide.id)

  const shown = check(res, {
    'guide page returns 200': (r) => r.status === 200,
    'guide page shows the title its hub link had': () =>
      page.title === guide.title
  })

  if (q) {
    check(doc, {
      'guide page searched for the words shows its search status': (d) =>
        d !== null &&
        d.find('.app-guide-keyword-search__status').size() > 0 &&
        d.find('form.app-guide-keyword-search input[name="q"]')
          .attr('value') === q
    })
  }

  fetchImages(page.images)

  metrics.guideFullLoad.add(Date.now() - started, openedAt)

  fetchStaticAssets(doc)

  return shown
}

export { openGuide }
