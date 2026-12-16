/**
 * Signing in with the UI's mock users, getting signed-in pages and posting
 * the UI's forms.
 *
 * Locally the UI's `local` provider signs in its dev user. On CDP (dev,
 * test and perf-test) the UI uses Entra, and signs in its perf test user
 * instead when `/login` carries `PERF_TEST_SIGN_IN_SECRET` in the
 * `x-perf-test-sign-in-secret` header and the UI has perf test sign-in
 * enabled. Either way `GET /login` answers at once with a 302 to /hub and a
 * session cookie, which k6's per-VU cookie jar then sends on every request.
 * A missing or wrong secret, or the sign-in not being enabled on the UI, is
 * a 302 to Entra instead, so sign-in is checked by the redirect, the cookie
 * and then the /hub heading. A page that redirects to `/` means the session
 * has gone, and the user signs in again.
 *
 * @module session
 */
import { check } from 'k6'
import http from 'k6/http'

import * as config from './config.js'
import * as metrics from './metrics.js'
import * as requests from './requests.js'
import { fetchStaticAssets } from './static-assets.js'

const HUB_HEADING = 'RPA Guidance hub'

const SIGN_IN_PAGE = '/'

/** Cookie names, as the UI sets them in auth.js and constants/csrf.js. */
const SESSION_COOKIE = 'userSessionCookie'
const CSRF_COOKIE = 'csrfToken'

const SETUP_TYPE = 'setup'

const READER_NAMES = { signIn: 'sign_in', hub: 'hub', hubType: 'hub' }

const SETUP_NAMES = {
  signIn: 'setup_sign_in',
  hub: 'setup_hub',
  hubType: SETUP_TYPE
}

const SIGN_IN_HEADERS = config.PERF_TEST_SIGN_IN_SECRET
  ? { 'x-perf-test-sign-in-secret': config.PERF_TEST_SIGN_IN_SECRET }
  : {}

let signedIn = false

/**
 * Signs in with the mock, then loads /hub as the redirect would, with its
 * static files the first time this virtual user sees them.
 *
 * @param {object} [options] - Options.
 * @param {boolean} [options.setup] - Tag the requests as setup's and skip
 *   static files, to keep them out of the journeys' metrics.
 * @returns {{ ok: boolean, hub: import('k6/http').RefinedResponse | null,
 *   doc: import('k6/html').Selection | null }} The outcome and the hub page.
 */
function signIn ({ setup = false } = {}) {
  const names = setup ? SETUP_NAMES : READER_NAMES
  const checkTags = setup ? requests.SETUP_TAGS : undefined
  const login = http.get(
    requests.uiUrl('/login'),
    requests.tagged(names.signIn, 'sign-in', {
      redirects: 0,
      headers: SIGN_IN_HEADERS
    })
  )

  const redirected = check(login, {
    'sign-in redirects to the hub': (r) =>
      r.status === 302 && requests.pathOf(r.headers.Location) === '/hub',
    'sign-in sets the session cookie': (r) =>
      Boolean(r.cookies[SESSION_COOKIE]?.length)
  }, checkTags)

  if (!redirected) {
    signedIn = false
    return { ok: false, hub: null, doc: null }
  }

  const hub = http.get(
    requests.uiUrl('/hub'),
    requests.tagged(names.hub, names.hubType, { redirects: 0 })
  )
  const doc = requests.htmlOf(hub)

  signedIn = check(hub, {
    'hub shows the hub heading after sign-in': (r) =>
      r.status === 200 && requests.textOf(doc, 'h1') === HUB_HEADING
  }, checkTags)

  if (config.DEBUG && !signedIn) {
    console.log(`Sign-in failed: /hub returned ${hub.status}`)
  }

  if (signedIn && !setup) {
    fetchStaticAssets(doc)
  }

  return { ok: signedIn, hub, doc }
}

/**
 * Whether this virtual user has a session.
 *
 * @returns {boolean} True once signed in, until the session is lost.
 */
function isSignedIn () {
  return signedIn
}

/**
 * Signs in on this virtual user's first iteration, or after a lost session.
 * Otherwise relies on the cookie jar.
 *
 * @returns {boolean} Whether the virtual user has a session.
 */
function ensureSignedIn () {
  if (signedIn) {
    return true
  }

  return signIn().ok
}

/**
 * Empties the cookie jar, so the next sign-in starts a new session, as a
 * caseworker starting their day in a fresh browser does.
 */
function clearSession () {
  http.cookieJar().clear(config.baseUrl('ui'))
  signedIn = false
}

/**
 * Whether a response sends the user to the sign-in page.
 *
 * @param {import('k6/http').RefinedResponse} res - The response.
 * @returns {boolean} True for a redirect to `/`.
 */
function sentToSignIn (res) {
  return res.status === 302 &&
    requests.pathOf(res.headers.Location) === SIGN_IN_PAGE
}

/**
 * GETs a signed-in UI page without following redirects. If the page sends
 * the user to sign in, signs in again and retries once. A setup request
 * (type `setup`) signs in again as setup does, so the retry stays out of
 * the journeys' metrics.
 *
 * @param {string} path - Path or absolute UI URL.
 * @param {object} params - Request parameters from `tagged()`.
 * @returns {import('k6/http').RefinedResponse} The response.
 */
function getPage (path, params) {
  const url = requests.uiUrl(path)
  const res = http.get(url, { ...params, redirects: 0 })

  if (!sentToSignIn(res)) {
    return res
  }

  const setup = params.tags?.type === SETUP_TYPE

  metrics.signInAgain.add(1, setup ? requests.SETUP_TAGS : undefined)

  if (!signIn({ setup }).ok) {
    return res
  }

  return http.get(url, { ...params, redirects: 0 })
}

/**
 * Posts a form to the UI with its CSRF token, which the UI refuses a post
 * without (403). The token is the same in the form and in the cookie, so it
 * is read from the cookie jar.
 *
 * @param {string} path - The form's action.
 * @param {object} fields - Form fields, without the token.
 * @param {object} params - Request parameters from `tagged()`.
 * @returns {import('k6/http').RefinedResponse} The response.
 */
function postPage (path, fields, params) {
  const url = requests.uiUrl(path)
  const [token = ''] = http.cookieJar().cookiesForURL(url)[CSRF_COOKIE] || []

  return http.post(url, { ...fields, [CSRF_COOKIE]: token }, params)
}

export {
  clearSession,
  ensureSignedIn,
  getPage,
  HUB_HEADING,
  isSignedIn,
  postPage,
  sentToSignIn,
  signIn
}
