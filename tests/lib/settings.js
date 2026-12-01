/**
 * The load model's figures and the journeys' shape, each a named setting
 * that `__ENV` can override. The README's configuration table gives each
 * one's source: the performance test plan, or our choice.
 *
 * @module settings
 */
import {
  booleanSetting,
  IS_SMOKE,
  numberSetting,
  shareSetting
} from './config.js'

const PERF_TEST_GUIDE_COUNT = 19

const LAUNCH_USERS = numberSetting('LAUNCH_USERS', 100, { min: 1 })

const UAT_USERS = numberSetting('UAT_USERS', 20, { min: 1 })
const UAT_ACTIVE_SHARE = shareSetting('UAT_ACTIVE_SHARE', 1)

const MORNING_SIGN_IN_SHARE = shareSetting('MORNING_SIGN_IN_SHARE', 0.8)
const MORNING_WINDOW_S = numberSetting('MORNING_WINDOW_S', 900, { min: 60 })

const WORKING_DAY_S = numberSetting('WORKING_DAY_S', 27000, { min: 3600 })

const SWITCH_INTERVAL_S = numberSetting('SWITCH_INTERVAL_S', 240, { min: 10 })

const SOAK_ACTIVE_SHARE = shareSetting('SOAK_ACTIVE_SHARE', 0.5)
const LUNCH_BUMP = numberSetting('LUNCH_BUMP', 1.5, { min: 1 })

const SOAK_DURATION_S = numberSetting(
  'SOAK_DURATION_S', 1800, { min: 1800, max: 7200, integer: true }
)

const SEARCHES_PER_SWITCH_MIN = numberSetting(
  'SEARCHES_PER_SWITCH_MIN', 1, { min: 1, max: 10, integer: true }
)
const SEARCHES_PER_SWITCH_MAX = numberSetting(
  'SEARCHES_PER_SWITCH_MAX', 2,
  { min: SEARCHES_PER_SWITCH_MIN, max: 10, integer: true }
)

const PINNED_GUIDES_ON_ARRIVAL = numberSetting(
  'PINNED_GUIDES_ON_ARRIVAL', 3, { min: 1, max: 20, integer: true }
)

const THINK_TIME_MIN_S = numberSetting(
  'THINK_TIME_MIN_S', IS_SMOKE ? 1 : 5, { max: 600 }
)
const THINK_TIME_MAX_S = numberSetting(
  'THINK_TIME_MAX_S', IS_SMOKE ? 2 : 30, { min: THINK_TIME_MIN_S, max: 600 }
)

const SWITCHER_WEIGHT = shareSetting('SWITCHER_WEIGHT', 1)
const SINGLE_GUIDE_WEIGHT = shareSetting('SINGLE_GUIDE_WEIGHT', 0)

if (Math.abs(SWITCHER_WEIGHT + SINGLE_GUIDE_WEIGHT - 1) > 1e-9) {
  throw new Error(
    'SWITCHER_WEIGHT and SINGLE_GUIDE_WEIGHT must add up to 1, got ' +
    `${SWITCHER_WEIGHT} and ${SINGLE_GUIDE_WEIGHT}`
  )
}

const MIN_GUIDES = numberSetting(
  'MIN_GUIDES',
  __ENV.ENVIRONMENT === 'perf-test'
    ? PERF_TEST_GUIDE_COUNT
    : PINNED_GUIDES_ON_ARRIVAL,
  { min: PINNED_GUIDES_ON_ARRIVAL, integer: true }
)

const MIN_SEARCHABLE_SHARE = shareSetting('MIN_SEARCHABLE_SHARE', 1)

const NO_RESULT_TERM_SHARE = shareSetting('NO_RESULT_TERM_SHARE', 0.1)
const GENERIC_TERM_SHARE = shareSetting('GENERIC_TERM_SHARE', 0.2)
const GUIDE_SEARCH_SHARE = shareSetting('GUIDE_SEARCH_SHARE', 0.5)
const SECTION_OPEN_SHARE = shareSetting('SECTION_OPEN_SHARE', 0.5)
const RECENTLY_OPENED_SHARE = shareSetting('RECENTLY_OPENED_SHARE', 0.1)

if (NO_RESULT_TERM_SHARE + GENERIC_TERM_SHARE > 1) {
  throw new Error(
    'NO_RESULT_TERM_SHARE and GENERIC_TERM_SHARE must add up to 1 or less'
  )
}

const SMOKE_UPLOAD = booleanSetting('SMOKE_UPLOAD', false)
const UPLOAD_INTERVAL_S = numberSetting(
  'UPLOAD_INTERVAL_S', 300, { min: 60, integer: true }
)
const UPLOAD_POLL_INTERVAL_S = numberSetting(
  'UPLOAD_POLL_INTERVAL_S', 5, { min: 1 }
)
const UPLOAD_POLL_TIMEOUT_S = numberSetting(
  'UPLOAD_POLL_TIMEOUT_S', 120, { min: 10 }
)
const UPLOAD_SEARCH_POLL_INTERVAL_S = numberSetting(
  'UPLOAD_SEARCH_POLL_INTERVAL_S', 10, { min: 1 }
)
const UPLOAD_SEARCHABLE_TIMEOUT_S = numberSetting(
  'UPLOAD_SEARCHABLE_TIMEOUT_S', 300, { min: 10 }
)

const STEP_ALLOWANCE_S = numberSetting('STEP_ALLOWANCE_S', 2, { min: 0 })
const VU_HEADROOM = numberSetting('VU_HEADROOM', 1.5, { min: 1 })
const UPLOAD_WAIT_ALLOWANCE_S = numberSetting(
  'UPLOAD_WAIT_ALLOWANCE_S', 120, { min: 0 }
)

export {
  GENERIC_TERM_SHARE,
  GUIDE_SEARCH_SHARE,
  LAUNCH_USERS,
  LUNCH_BUMP,
  MIN_GUIDES,
  MIN_SEARCHABLE_SHARE,
  MORNING_SIGN_IN_SHARE,
  MORNING_WINDOW_S,
  NO_RESULT_TERM_SHARE,
  PINNED_GUIDES_ON_ARRIVAL,
  RECENTLY_OPENED_SHARE,
  SEARCHES_PER_SWITCH_MAX,
  SEARCHES_PER_SWITCH_MIN,
  SECTION_OPEN_SHARE,
  SINGLE_GUIDE_WEIGHT,
  SMOKE_UPLOAD,
  SOAK_ACTIVE_SHARE,
  SOAK_DURATION_S,
  STEP_ALLOWANCE_S,
  SWITCH_INTERVAL_S,
  SWITCHER_WEIGHT,
  THINK_TIME_MAX_S,
  THINK_TIME_MIN_S,
  UAT_ACTIVE_SHARE,
  UAT_USERS,
  UPLOAD_INTERVAL_S,
  UPLOAD_POLL_INTERVAL_S,
  UPLOAD_POLL_TIMEOUT_S,
  UPLOAD_SEARCH_POLL_INTERVAL_S,
  UPLOAD_SEARCHABLE_TIMEOUT_S,
  UPLOAD_WAIT_ALLOWANCE_S,
  VU_HEADROOM,
  WORKING_DAY_S
}
