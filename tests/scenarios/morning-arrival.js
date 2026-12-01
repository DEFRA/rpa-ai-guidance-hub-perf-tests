/**
 * Morning arrival: one caseworker starting their day, the plan's 9am rush.
 * They sign in, land on the hub, go to their pinned guides and open each
 * one. Every iteration starts with an empty cookie jar, so every iteration
 * really signs in and the arrival rate drives how many sessions are made.
 *
 * @module morning-arrival
 */
import { check, group } from 'k6'

import { openGuide } from '../lib/guide.js'
import { listedGuides } from '../lib/pages.js'
import { htmlOf, tagged, thinkTime } from '../lib/requests.js'
import { clearSession, getPage, signIn } from '../lib/session.js'
import { PINNED_GUIDES_ON_ARRIVAL } from '../lib/settings.js'

/**
 * Opens the Pinned page, as the side navigation's link does.
 *
 * @param {string[]} pinnedIds - Guides setup() pinned.
 * @returns {{ id: string, title: string }[]} The pinned guides listed.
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

  return pinned
}

/**
 * One morning arrival.
 *
 * @param {{ guides: { id: string }[], pinnedIds: string[] }} data - From
 *   setup().
 */
function morningArrival (data) {
  clearSession()

  const signedIn = group('Sign in and land on the hub', () => signIn().ok)

  if (!signedIn) {
    return
  }

  thinkTime()

  const readerIds = new Set(data.guides.map((guide) => guide.id))
  const pinned = group('Go to the pinned guides', () =>
    openPinnedPage(data.pinnedIds)
  )
  const toOpen = pinned
    .filter((guide) => readerIds.has(guide.id))
    .slice(0, PINNED_GUIDES_ON_ARRIVAL)

  toOpen.forEach((guide) => {
    thinkTime()
    group('Open a pinned guide', () => openGuide(guide))
  })
}

export { morningArrival }
