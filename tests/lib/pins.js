/**
 * Pins for the morning-arrival journey. Every virtual user is the one mock
 * user, so pinning during the load would make them fight over one user
 * record. setup() pins once; teardown() unpins only what the run pinned.
 *
 * @module pins
 */
import { check } from 'k6'

import * as pages from './pages.js'
import * as requests from './requests.js'
import * as session from './session.js'

/**
 * The guides pinned now, from the forms on /hub/pinned.
 *
 * @returns {{ guideId: string, position: string }[]} Whole-guide pins.
 * @throws {Error} If /hub/pinned doesn't load.
 */
function currentPins () {
  const res = session.getPage(
    '/hub/pinned',
    requests.tagged('setup_hub_pinned', 'setup')
  )

  if (res.status !== 200) {
    throw new Error(`/hub/pinned returned ${res.status}`)
  }

  return pages.pinForms(requests.htmlOf(res))
}

/**
 * Posts the pin form, as a guide row's star does.
 *
 * @param {object} fields - Form fields.
 * @returns {boolean} Whether the UI took it.
 */
function postPinToggle (fields) {
  const res = session.postPage(
    '/pin-toggle',
    { returnTo: '/hub/pinned', ...fields },
    requests.tagged('setup_pin_toggle', 'setup', { redirects: 0 })
  )

  return check(res, {
    'setup: pin toggle returns to the pinned page': (r) =>
      r.status === 302 && requests.pathOf(r.headers.Location) === '/hub/pinned'
  }, requests.SETUP_TAGS)
}

/**
 * Unpins guides. Positions shift as pins go, so the page is read again
 * before each one. Guides no longer pinned are skipped.
 *
 * @param {string[]} guideIds - Guides this run pinned.
 */
function unpinGuides (guideIds) {
  guideIds.forEach((guideId) => {
    const pin = currentPins().find((each) => each.guideId === guideId)

    if (pin) {
      postPinToggle({ guideId, pin: 'false', position: pin.position })
    }
  })
}

/**
 * Makes sure the given guides are pinned, pinning those that aren't, then
 * checks /hub/pinned lists them all. If anything fails, unpins what it
 * pinned before throwing, because k6 skips teardown() when setup() throws.
 *
 * @param {string[]} guideIds - Guides to have pinned.
 * @returns {string[]} The guides this run pinned, for teardown() to unpin.
 * @throws {Error} If a pin fails or /hub/pinned doesn't list them all.
 */
function pinGuides (guideIds) {
  const pinnedByRun = []

  try {
    const already = new Set(currentPins().map((pin) => pin.guideId))

    guideIds.filter((guideId) => !already.has(guideId)).forEach((guideId) => {
      if (!postPinToggle({ guideId, pin: 'true' })) {
        throw new Error(`Could not pin guide ${guideId}`)
      }

      pinnedByRun.push(guideId)
    })

    const pinned = new Set(currentPins().map((pin) => pin.guideId))
    const missing = guideIds.filter((guideId) => !pinned.has(guideId))

    if (missing.length > 0) {
      throw new Error(`/hub/pinned doesn't list ${missing.join(', ')}`)
    }
  } catch (err) {
    unpinGuides(pinnedByRun)
    throw err
  }

  return pinnedByRun
}

export { pinGuides, unpinGuides }
