// Load profiles. Each maps a PROFILE name to k6 scenarios and thresholds.
// Names and targets come from the performance test plan. Each scenario runs at
// two levels, launch and rollout, and each combination is one PROFILE value
// because the CDP Portal passes only PROFILE.

const SMOKE_MAX_DURATION = '1m'

// The plan's overall targets: p95 under 1 s, p99 under 2 s.
const OVERALL_P95_MS = 1000
const OVERALL_P99_MS = 2000

const smoke = {
  scenarios: {
    service_health: {
      executor: 'per-vu-iterations',
      exec: 'serviceHealth',
      vus: 1,
      iterations: 1,
      maxDuration: SMOKE_MAX_DURATION
    }
  },
  thresholds: {
    checks: ['rate==1.0'],
    http_req_failed: ['rate==0'],
    http_req_duration: [`p(95)<${OVERALL_P95_MS}`, `p(99)<${OVERALL_P99_MS}`]
  }
}

const PROFILES = { smoke }

const PLAN_SCENARIOS = ['spike', 'soak', 'stress', 'search']
const PLAN_LEVELS = ['launch', 'rollout']

// Profiles the plan defines but the suite can't run yet: they need the
// journeys from the plan's discovery and build steps.
const AWAITING_JOURNEYS = PLAN_SCENARIOS.flatMap((scenario) =>
  PLAN_LEVELS.map((level) => `${scenario}-${level}`)
)

/**
 * k6 options for the named profile.
 *
 * @param {string} name - Profile name, from PROFILE.
 * @returns {object} k6 options with scenarios and thresholds.
 * @throws {Error} If the profile is unknown or can't run yet.
 */
function profileOptions (name) {
  if (PROFILES[name]) {
    return PROFILES[name]
  }

  if (AWAITING_JOURNEYS.includes(name)) {
    throw new Error(
      `Profile '${name}' is in the test plan but has no journeys yet. ` +
      'Build them from the Playwright HARs, then add the profile to ' +
      'tests/profiles/index.js.'
    )
  }

  const known = [...Object.keys(PROFILES), ...AWAITING_JOURNEYS].join(', ')
  throw new Error(`Unknown profile '${name}'. Expected one of: ${known}`)
}

export { profileOptions }
