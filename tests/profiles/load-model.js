/**
 * Turns the plan's user counts into arrival rates, and sizes
 * preAllocatedVUs for each journey's iteration length.
 *
 * Rates are iterations an hour (`timeUnit: '1h'`), so launch-level rates
 * below one a second keep their precision as whole numbers.
 *
 * @module load-model
 */
import * as settings from '../lib/settings.js'

const RATE_UNIT = '1h'

const HOUR_S = 3600

const MEAN_THINK_S =
  (settings.THINK_TIME_MIN_S + settings.THINK_TIME_MAX_S) / 2

const MEAN_SEARCHES =
  (settings.SEARCHES_PER_SWITCH_MIN + settings.SEARCHES_PER_SWITCH_MAX) / 2

/**
 * Morning sign-ins an hour while the morning window is at its peak.
 * At 1,000 users: 1,000 × 0.8 ÷ 900 s ≈ 0.89 a second, 3,200 an hour.
 * At 100 users: ≈ 0.09 a second, 320 an hour.
 *
 * @param {number} users - Users who work that day.
 * @returns {number} Sign-ins an hour.
 */
function morningArrivalsPerHour (users) {
  const signIns = users * settings.MORNING_SIGN_IN_SHARE

  return signIns / settings.MORNING_WINDOW_S * HOUR_S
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
  const signIns = users * (1 - settings.MORNING_SIGN_IN_SHARE)

  return signIns / settings.WORKING_DAY_S * HOUR_S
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
  return activeUsers / settings.SWITCH_INTERVAL_S * HOUR_S
}

/**
 * Expected iteration length from its think times and steps.
 *
 * @param {number} thinks - Think times in the iteration.
 * @param {number} steps - Page steps in the iteration.
 * @returns {number} Seconds.
 */
function iterationSeconds (thinks, steps) {
  return thinks * MEAN_THINK_S + steps * settings.STEP_ALLOWANCE_S
}

/** Sign-in, the Pinned page and each pinned guide, thinking after sign-in. */
const MORNING_ARRIVAL_S = iterationSeconds(
  1 + settings.PINNED_GUIDES_ON_ARRIVAL, 2 + settings.PINNED_GUIDES_ON_ARRIVAL
)

/** The searches and the result opened, sometimes after Recently opened. */
const SWITCHER_S = iterationSeconds(
  MEAN_SEARCHES + settings.RECENTLY_OPENED_SHARE,
  MEAN_SEARCHES + 1 + settings.RECENTLY_OPENED_SHARE
)

const SINGLE_GUIDE_S = iterationSeconds(1, 2)

/** Form, file, 2 new-or-update pages, 2 posted forms, check and convert. */
const UPLOAD_THINKS = 7
const UPLOAD_STEPS = 12

/** The longest an upload can take, every wait timing out. */
const UPLOAD_MAX_S = Math.ceil(
  UPLOAD_THINKS * settings.THINK_TIME_MAX_S +
  UPLOAD_STEPS * settings.STEP_ALLOWANCE_S +
  2 * (settings.UPLOAD_POLL_TIMEOUT_S + settings.UPLOAD_POLL_INTERVAL_S) +
  settings.UPLOAD_SEARCHABLE_TIMEOUT_S + settings.UPLOAD_SEARCH_POLL_INTERVAL_S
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
  return Math.ceil(perHour / HOUR_S * iterationS * settings.VU_HEADROOM) + 1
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
  vusFor
}
