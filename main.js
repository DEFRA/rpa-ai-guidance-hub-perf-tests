/**
 * Entry point: picks the load profile named by PROFILE, finds and pins the
 * guides the journeys use, and exports the journey functions the profile's
 * scenarios run.
 *
 * @module main
 */
import * as config from './tests/lib/config.js'
import { discoverGuides } from './tests/lib/guide-discovery.js'
import * as guideSizes from './tests/lib/guide-sizes.js'
import * as pins from './tests/lib/pins.js'
import * as search from './tests/lib/search.js'
import * as session from './tests/lib/session.js'
import * as settings from './tests/lib/settings.js'
import { buildHandleSummary } from './tests/lib/summary.js'
import { profileOptions } from './tests/profiles/index.js'
import * as thresholds from './tests/profiles/thresholds.js'
import { morningArrival } from './tests/scenarios/morning-arrival.js'
import { singleGuide } from './tests/scenarios/single-guide.js'
import { switcher } from './tests/scenarios/switcher.js'
import {
  assertUploadReady,
  uploadGuide
} from './tests/scenarios/upload-guide.js'

const options = profileOptions(config.PROFILE)

const isUploadRun = Boolean(options.scenarios[thresholds.UPLOAD_SCENARIO])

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
  const searchable = search.searchableGuides(guides)

  const pinnedIds = guideSizes
    .mixtureOf(guides, settings.PINNED_GUIDES_ON_ARRIVAL)
    .map((guide) => guide.id)
  const pinnedByRun = pins.pinGuides(pinnedIds)

  return {
    guides,
    terms: search.termsFromGuides(searchable),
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

  if (session.signIn({ setup: true }).ok) {
    pins.unpinGuides(data.pinnedByRun)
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
