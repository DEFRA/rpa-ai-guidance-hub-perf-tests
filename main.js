// Entry point: picks the load profile named by PROFILE and wires its
// scenarios to the journey functions exported below.
import { PROFILE } from './tests/lib/config.js'
import { buildHandleSummary } from './tests/lib/summary.js'
import { profileOptions } from './tests/profiles/index.js'
import { serviceHealth } from './tests/scenarios/service-health.js'

const options = profileOptions(PROFILE)

const handleSummary = buildHandleSummary()

export { handleSummary, options, serviceHealth }
