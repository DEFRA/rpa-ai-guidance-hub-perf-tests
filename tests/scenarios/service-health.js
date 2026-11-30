// Service health: calls /health on the UI, API and search services. It is not
// a user journey. It proves the suite can reach, check and report on every
// service before a real profile runs, and is the smoke profile's only
// scenario until journeys are written.
import { check } from 'k6'
import http from 'k6/http'

import { baseUrl, httpParams } from '../lib/config.js'

/**
 * Calls a service's /health endpoint, tagged so it gets its own metrics.
 *
 * @param {'ui' | 'api' | 'search'} service - Which service.
 * @returns {import('k6/http').RefinedResponse} The response.
 */
function getHealth (service) {
  return http.get(`${baseUrl(service)}/health`, {
    ...httpParams,
    tags: { name: `${service}_health` }
  })
}

/**
 * Reads a field from a JSON response body without throwing, so a non-JSON
 * body (such as an HTML error page) fails the check instead of aborting the
 * iteration.
 *
 * @param {import('k6/http').RefinedResponse} res - The response.
 * @param {string} field - Field to read.
 * @returns {unknown} The field's value, or undefined.
 */
function jsonField (res, field) {
  try {
    return res.json(field)
  } catch {
    return undefined
  }
}

function serviceHealth () {
  const ui = getHealth('ui')

  check(ui, {
    'ui health returns 200': (r) => r.status === 200,
    'ui health reports success': (r) => jsonField(r, 'message') === 'success'
  })

  for (const service of ['api', 'search']) {
    const res = getHealth(service)

    check(res, {
      [`${service} health returns 200`]: (r) => r.status === 200,
      [`${service} health reports ok`]: (r) => jsonField(r, 'status') === 'ok'
    })
  }
}

export { serviceHealth }
