/**
 * Morning arrival: one caseworker starting their day, the plan's 9am rush.
 * They sign in, land on the hub, go to their pinned guides and open 3. The
 * virtual users share one user's pins, so each opens the next guides in turn
 * instead of those pinned: real caseworkers pin different guides, and
 * opening a guide costs the same either way. Every iteration starts with an
 * empty cookie jar, so every iteration really signs in and the arrival rate
 * drives how many sessions are made.
 *
 * @module morning-arrival
 */
import { check, group } from 'k6'
import exec from 'k6/execution'

import { openGuide } from '../lib/guide.js'
import { guidesForTurn } from '../lib/guide-sizes.js'
import { listedGuides } from '../lib/pages.js'
import { htmlOf, tagged, thinkTime } from '../lib/requests.js'
import { clearSession, getPage, signIn } from '../lib/session.js'
import { PINNED_GUIDES_ON_ARRIVAL } from '../lib/settings.js'

/**
 * Opens the Pinned page, as the side navigation's link does.
 *
 * @param {string[]} pinnedIds - Guides setup() pinned.
 */
function openPinnedPage (pinnedIds) {
  const res = getPage('/hub/pinned', tagged('hub_pinned', 'hub'))
  const pinned = listedGuides(htmlOf(res))
  const listed = new Set(pinned.map((guide) => guide.id))

  check(res, {
    'pinned page returns 200': (r) => r.status === 200,
    'pinned page lists every guide pinned for the run': () =>
      pinnedIds.every((id) => listed.has(id))
  })
}

/**
 * One morning arrival.
 *
 * @param {{ guides: { id: string, title: string, size: string }[],
 *   pinnedIds: string[] }} data - From setup().
 */
function morningArrival (data) {
  clearSession()

  const signedIn = group('Sign in and land on the hub', () => signIn().ok)

  if (!signedIn) {
    return
  }

  thinkTime()

  group('Go to the pinned guides', () => openPinnedPage(data.pinnedIds))

  const toOpen = guidesForTurn(
    data.guides,
    exec.scenario.iterationInTest,
    PINNED_GUIDES_ON_ARRIVAL
  )

  toOpen.forEach((guide) => {
    thinkTime()
    group('Open a guide', () => openGuide(guide))
  })
}

export { morningArrival }
