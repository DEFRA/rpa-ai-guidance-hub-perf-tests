/**
 * Single guide: the plan's lighter caseworker, who opens one guide and stays
 * in it. An open guide makes no further requests (single-guide.har's 30 s
 * dwell made none), so an iteration ends once the guide has loaded. The
 * virtual user signs in once and keeps its session.
 *
 * @module single-guide
 */
import { check, group } from 'k6'
import exec from 'k6/execution'

import { openGuide } from '../lib/guide.js'
import * as guideSizes from '../lib/guide-sizes.js'
import * as requests from '../lib/requests.js'
import * as session from '../lib/session.js'

/**
 * Lands on the hub: by signing in the first time, then with the session.
 *
 * @returns {boolean} Whether the hub loaded signed in.
 */
function landOnHub () {
  if (!session.isSignedIn()) {
    return session.signIn().ok
  }

  const res = session.getPage('/hub', requests.tagged('hub', 'hub'))

  return check(res, {
    'hub shows the hub heading': (r) =>
      r.status === 200 &&
      requests.textOf(requests.htmlOf(r), 'h1') === session.HUB_HEADING
  })
}

/**
 * One caseworker settling on a guide.
 *
 * @param {{ guides: object[] }} data - From setup().
 */
function singleGuide (data) {
  if (!group('Land on the hub', landOnHub)) {
    return
  }

  requests.thinkTime()

  const [guide] = guideSizes.guidesForTurn(
    data.guides,
    exec.scenario.iterationInTest
  )

  group('Open a guide', () => openGuide(guide))
}

export { singleGuide }
