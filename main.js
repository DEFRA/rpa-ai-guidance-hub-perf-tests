/**
 * Entry point: picks the load profile named by PROFILE, finds and pins the
 * guides the journeys use, and exports the journey functions the profile's
 * scenarios run.
 *
 * @module main
 */
import { PROFILE } from './tests/lib/config.js'
import { discoverGuides } from './tests/lib/guide-discovery.js'
import { mixtureOf } from './tests/lib/guide-sizes.js'
import { pinGuides, unpinGuides } from './tests/lib/pins.js'
import { searchableGuides, termsFromGuides } from './tests/lib/search.js'
import { signIn } from './tests/lib/session.js'
import { PINNED_GUIDES_ON_ARRIVAL } from './tests/lib/settings.js'
import { buildHandleSummary } from './tests/lib/summary.js'
import { profileOptions } from './tests/profiles/index.js'
import { UPLOAD_SCENARIO } from './tests/profiles/thresholds.js'
import { morningArrival } from './tests/scenarios/morning-arrival.js'
import { singleGuide } from './tests/scenarios/single-guide.js'
import { switcher } from './tests/scenarios/switcher.js'
import {
  assertUploadReady,
  uploadGuide
} from './tests/scenarios/upload-guide.js'

const options = profileOptions(PROFILE)

const isUploadRun = Boolean(options.scenarios[UPLOAD_SCENARIO])

if (isUploadRun) {
  assertUploadReady()
}

/**
 * Finds the guides, checks search finds enough of them, builds search
 * terms from those it finds and pins the guides morning-arrival opens, a
 * mixture of sizes.
 * Returns no session: each virtual user signs in for itself. The upload
 * profile uses none of this, so it skips it.
 *
 * @returns {{ guides: object[], terms: object[], pinnedIds: string[],
 *   pinnedByRun: string[] }} Data for the journeys and teardown().
 */
function setup () {
  if (isUploadRun) {
    return { guides: [], terms: [], pinnedIds: [], pinnedByRun: [] }
  }

  const guides = discoverGuides()
  const searchable = searchableGuides(guides)

  const pinnedIds = mixtureOf(guides, PINNED_GUIDES_ON_ARRIVAL)
    .map((guide) => guide.id)
  const pinnedByRun = pinGuides(pinnedIds)

  return {
    guides,
    terms: termsFromGuides(searchable),
    pinnedIds,
    pinnedByRun
  }
}

/**
 * Unpins the guides setup() pinned, leaving any pins that were already
 * there.
 *
 * @param {{ pinnedByRun: string[] }} data - From setup().
 */
function teardown (data) {
  if (data.pinnedByRun.length === 0) {
    return
  }

  if (signIn({ setup: true }).ok) {
    unpinGuides(data.pinnedByRun)
  }
}

const handleSummary = buildHandleSummary(options.scenarios)

export {
  handleSummary,
  morningArrival,
  options,
  setup,
  singleGuide,
  switcher,
  teardown,
  uploadGuide
}
