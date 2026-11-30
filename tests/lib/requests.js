/**
 * Helpers shared by every journey: tagged request parameters, URLs, HTML
 * text, randomness and think time.
 *
 * @module requests
 */
import { sleep } from 'k6'
import { parseHTML } from 'k6/html'

import { baseUrl, httpParams } from './config.js'
import { THINK_TIME_MAX_S, THINK_TIME_MIN_S } from './settings.js'

// A `phase` tag keeps setup's work out of the journeys' thresholds. Every
// scenario carries the load tag; checks that setup() and teardown() run
// carry the setup tag, as k6 gives them no scenario tags.
const LOAD_TAGS = { phase: 'load' }
const SETUP_TAGS = { phase: 'setup' }

/**
 * Request parameters with the shared timeout, a `name` tag (one per URL
 * pattern) and a `type` tag (the plan's request types).
 *
 * @param {string} name - The request's name tag.
 * @param {string} type - The request's type tag.
 * @param {object} [extra] - Further request parameters.
 * @returns {object} Parameters for a k6 http call.
 */
function tagged (name, type, extra = {}) {
  return {
    ...httpParams,
    ...extra,
    tags: { name, type, ...(extra.tags || {}) }
  }
}

/**
 * Absolute UI URL for a path the UI gave, such as a link's href.
 *
 * @param {string} path - Path starting with `/`, or an absolute URL.
 * @returns {string} Absolute URL.
 */
function uiUrl (path) {
  if (/^https?:\/\//.test(path)) {
    return path
  }

  return `${baseUrl('ui')}${path}`
}

/**
 * The path and query of a URL, without its origin or fragment. Redirects
 * name the browser's host, which a runner on another network may not reach.
 *
 * @param {string} url - Absolute or relative URL.
 * @returns {string} Path and query.
 */
function pathOf (url) {
  return (url || '').replace(/^https?:\/\/[^/]+/, '').split('#')[0]
}

/**
 * Parses an HTML response.
 *
 * @param {import('k6/http').RefinedResponse} res - The response.
 * @returns {import('k6/html').Selection | null} The document, or null when
 *   there is no body.
 */
function htmlOf (res) {
  if (!res || typeof res.body !== 'string' || res.body === '') {
    return null
  }

  return parseHTML(res.body)
}

/**
 * Collapses runs of whitespace and trims, so text from different templates
 * compares equal.
 *
 * @param {string} text - Text to tidy.
 * @returns {string} The tidied text.
 */
function normaliseText (text) {
  return (text || '').replace(/\s+/g, ' ').trim()
}

/**
 * Text of the first element matching a selector.
 *
 * @param {import('k6/html').Selection | null} doc - Parsed page.
 * @param {string} selector - CSS selector.
 * @returns {string} Its text, whitespace collapsed, or '' if not found.
 */
function textOf (doc, selector) {
  if (!doc) {
    return ''
  }

  return normaliseText(doc.find(selector).first().text())
}

/**
 * A random number from min to max.
 *
 * @param {number} min - Lowest value.
 * @param {number} max - Highest value.
 * @returns {number} The number.
 */
function randomBetween (min, max) {
  return min + Math.random() * (max - min)
}

/**
 * A random whole number from min to max, both included.
 *
 * @param {number} min - Lowest value.
 * @param {number} max - Highest value.
 * @returns {number} The number.
 */
function randomInt (min, max) {
  return Math.floor(randomBetween(min, max + 1))
}

/**
 * A random item from a list.
 *
 * @template T
 * @param {T[]} items - The list.
 * @returns {T | undefined} One item, or undefined for an empty list.
 */
function randomItem (items) {
  return items[Math.floor(Math.random() * items.length)]
}

/**
 * Pauses as a user would between two steps. Never call it at the end of an
 * iteration: arrival-rate executors set the pacing.
 */
function thinkTime () {
  sleep(randomBetween(THINK_TIME_MIN_S, THINK_TIME_MAX_S))
}

export {
  htmlOf,
  LOAD_TAGS,
  normaliseText,
  pathOf,
  randomBetween,
  randomInt,
  randomItem,
  SETUP_TAGS,
  tagged,
  textOf,
  thinkTime,
  uiUrl
}
