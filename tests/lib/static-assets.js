/**
 * Static files (CSS, app JS, logo and the guide JS bundles), fetched once per
 * virtual user, as a browser's cache would hold them: the UI serves them
 * with hashed names and a week's max-age. k6 has no cache.
 *
 * @module static-assets
 */
import { check } from 'k6'
import http from 'k6/http'

import * as pages from './pages.js'
import * as requests from './requests.js'

/** Finds the guide bundles, which tiptap-*.js imports rather than the HTML. */
const MODULE_IMPORT = /(?:from|import)\s*"(\.\/[^"]+\.js)"/g

const MAX_IMPORT_DEPTH = 3

const fetched = new Set()

/**
 * Paths a script imports, resolved against the script's own path.
 *
 * @param {string} scriptPath - Path of the script.
 * @param {string} body - Its source.
 * @returns {string[]} Paths it imports.
 */
function importsOf (scriptPath, body) {
  const folder = scriptPath.slice(0, scriptPath.lastIndexOf('/') + 1)

  return [...(body || '').matchAll(MODULE_IMPORT)]
    .map((match) => `${folder}${match[1].slice(2)}`)
}

/**
 * Fetches, in parallel, the static files in `paths` this virtual user hasn't
 * fetched yet, then any modules those scripts import.
 *
 * @param {string[]} paths - Static file paths.
 * @param {number} depth - How many import levels deep this is.
 */
function fetchNew (paths, depth) {
  const wanted = paths.filter((path) => !fetched.has(path))

  if (wanted.length === 0 || depth > MAX_IMPORT_DEPTH) {
    return
  }

  wanted.forEach((path) => fetched.add(path))

  const responses = http.batch(wanted.map((path) => [
    'GET',
    requests.uiUrl(path),
    null,
    requests.tagged('static_asset', 'static', {
      responseType: path.endsWith('.js') ? 'text' : 'none'
    })
  ]))

  responses.forEach((res) => check(res, {
    'static file loads': (r) => r.status === 200
  }))

  const imported = responses.flatMap((res, index) =>
    wanted[index].endsWith('.js') ? importsOf(wanted[index], res.body) : []
  )

  fetchNew(imported, depth + 1)
}

/**
 * Fetches the static files a page uses that this virtual user hasn't
 * fetched yet.
 *
 * @param {import('k6/html').Selection | null} doc - The parsed page.
 */
function fetchStaticAssets (doc) {
  fetchNew(pages.staticAssets(doc), 0)
}

export { fetchStaticAssets }
