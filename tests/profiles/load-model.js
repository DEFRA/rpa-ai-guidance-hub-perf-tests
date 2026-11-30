/**
 * Turns the plan's user counts into arrival rates, and sizes
 * preAllocatedVUs for each journey's iteration length.
 *
 * Rates are iterations an hour (`timeUnit: '1h'`), so launch-level rates
 * below one a second keep their precision as whole numbers.
 *
 * @module load-model
 */
import {
  MORNING_SIGN_IN_SHARE,
  MORNING_WINDOW_S,
  PINNED_GUIDES_ON_ARRIVAL,
  RECENTLY_OPENED_SHARE,
  SEARCHES_PER_SWITCH_MAX,
  SEARCHES_PER_SWITCH_MIN,
  STEP_ALLOWANCE_S,
  SWITCH_INTERVAL_S,
  THINK_TIME_MAX_S,
  THINK_TIME_MIN_S,
  UPLOAD_POLL_INTERVAL_S,
  UPLOAD_POLL_TIMEOUT_S,
  UPLOAD_SEARCH_POLL_INTERVAL_S,
  UPLOAD_SEARCHABLE_TIMEOUT_S,
  UPLOAD_WAIT_ALLOWANCE_S,
  VU_HEADROOM,
  WORKING_DAY_S
} from '../lib/settings.js'

const RATE_UNIT = '1h'

const HOUR_S = 3600

const MEAN_THINK_S = (THINK_TIME_MIN_S + THINK_TIME_MAX_S) / 2

const MEAN_SEARCHES = (SEARCHES_PER_SWITCH_MIN + SEARCHES_PER_SWITCH_MAX) / 2

/**
 * Morning sign-ins an hour while the morning window is at its peak.
 * At 1,000 users: 1,000 × 0.8 ÷ 900 s ≈ 0.89 a second, 3,200 an hour.
 * At 100 users: ≈ 0.09 a second, 320 an hour.
 *
 * @param {number} users - Users who work that day.
 * @returns {number} Sign-ins an hour.
 */
function morningArrivalsPerHour (users) {
  return users * MORNING_SIGN_IN_SHARE / MORNING_WINDOW_S * HOUR_S
}

/**
 * Sign-ins an hour through the rest of the day: the users who didn't sign
 * in during the morning window, spread across the working day.
 * At 1,000 users: 1,000 × 0.2 ÷ 27,000 s × 3,600 ≈ 27 an hour.
 *
 * @param {number} users - Users who work that day.
 * @returns {number} Sign-ins an hour.
 */
function daytimeArrivalsPerHour (users) {
  return users * (1 - MORNING_SIGN_IN_SHARE) / WORKING_DAY_S * HOUR_S
}

/**
 * Guide switches an hour, each active user switching once per interval.
 * At 1,000 users: 1,000 ÷ 240 s ≈ 4.2 a second, 15,000 an hour.
 * At 100 users: ≈ 0.42 a second, 1,500 an hour.
 *
 * @param {number} activeUsers - Users reading guides at the time.
 * @returns {number} Switches an hour.
 */
function switchesPerHour (activeUsers) {
  return activeUsers / SWITCH_INTERVAL_S * HOUR_S
}

/**
 * Expected iteration length from its think times and steps.
 *
 * @param {number} thinks - Think times in the iteration.
 * @param {number} steps - Page steps in the iteration.
 * @param {number} [waitS] - Further waiting, such as polling.
 * @returns {number} Seconds.
 */
function iterationSeconds (thinks, steps, waitS = 0) {
  return thinks * MEAN_THINK_S + steps * STEP_ALLOWANCE_S + waitS
}

// Sign-in, the Pinned page, then each pinned guide, a think before each
// step after sign-in.
const MORNING_ARRIVAL_S = iterationSeconds(
  1 + PINNED_GUIDES_ON_ARRIVAL, 2 + PINNED_GUIDES_ON_ARRIVAL
)

// Searches with thinks between them, a think before opening a result, and
// sometimes the Recently opened page first.
const SWITCHER_S = iterationSeconds(
  MEAN_SEARCHES + RECENTLY_OPENED_SHARE,
  MEAN_SEARCHES + 1 + RECENTLY_OPENED_SHARE
)

const SINGLE_GUIDE_S = iterationSeconds(1, 2)

// The upload form, file, 2 new-or-update pages, 2 form pages each posted,
// check answers and convert, with a think before each answer.
const UPLOAD_THINKS = 7
const UPLOAD_STEPS = 12

const UPLOAD_S = iterationSeconds(
  UPLOAD_THINKS, UPLOAD_STEPS, UPLOAD_WAIT_ALLOWANCE_S
)

// The longest an upload can take: every think at its longest, and the scan,
// the conversion and search each waited on until they time out, plus the
// poll that crosses each deadline. The upload scenario's gracefulStop, so
// the run doesn't cut off its last upload.
const UPLOAD_MAX_S = Math.ceil(
  UPLOAD_THINKS * THINK_TIME_MAX_S +
  UPLOAD_STEPS * STEP_ALLOWANCE_S +
  2 * (UPLOAD_POLL_TIMEOUT_S + UPLOAD_POLL_INTERVAL_S) +
  UPLOAD_SEARCHABLE_TIMEOUT_S + UPLOAD_SEARCH_POLL_INTERVAL_S
)

/**
 * VUs to hold ready for a rate: Little's law (rate × time in the system),
 * with headroom, plus one.
 *
 * @param {number} perHour - Peak iterations an hour.
 * @param {number} iterationS - Expected iteration length.
 * @returns {number} preAllocatedVUs.
 */
function vusFor (perHour, iterationS) {
  return Math.ceil(perHour / HOUR_S * iterationS * VU_HEADROOM) + 1
}

/**
 * A whole-number rate, at least 1 so a scenario with load always runs.
 *
 * @param {number} perHour - Iterations an hour.
 * @returns {number} The rate for a stage target.
 */
function rate (perHour) {
  return Math.max(1, Math.round(perHour))
}

export {
  daytimeArrivalsPerHour,
  MORNING_ARRIVAL_S,
  morningArrivalsPerHour,
  rate,
  RATE_UNIT,
  SINGLE_GUIDE_S,
  SWITCHER_S,
  switchesPerHour,
  UPLOAD_MAX_S,
  UPLOAD_S,
  vusFor
}
