/**
 * Upload a guide: an editor uploads a .docx, answers the guide's details and
 * converts it, then waits for search to find the new version.
 *
 * Uploads go live at once and the UI can't delete a guide, so each upload
 * adds a version to one dedicated PERF TEST guide rather than making a new
 * guide. The guide is created only if it doesn't exist yet. Each version's
 * title carries a unique token, which is how search shows the new version
 * has been indexed.
 *
 * @module upload-guide
 */
import { check, group, sleep } from 'k6'
import exec from 'k6/execution'
import http from 'k6/http'

import { TEST_GUIDE_TITLE_PREFIX, uploaderUrl } from '../lib/config.js'
import {
  uploadCompleted,
  uploadConvertTime,
  uploadScanTime,
  uploadStarted,
  uploadTimeToSearchable
} from '../lib/metrics.js'
import { searchResults } from '../lib/pages.js'
import {
  htmlOf,
  normaliseText,
  pathOf,
  randomItem,
  tagged,
  textOf,
  thinkTime,
  uiUrl
} from '../lib/requests.js'
import { ensureSignedIn, getPage } from '../lib/session.js'
import {
  UPLOAD_POLL_INTERVAL_S,
  UPLOAD_POLL_TIMEOUT_S,
  UPLOAD_SEARCH_POLL_INTERVAL_S,
  UPLOAD_SEARCHABLE_TIMEOUT_S
} from '../lib/settings.js'

const DOCX_NAME = 'mock-guide.docx'

const DOCX_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const UPLOAD_GUIDE_TITLE = `${TEST_GUIDE_TITLE_PREFIX} k6 upload guide`

// What the new-or-update page shows, with a 200 and no guides, when its
// search fails.
const SEARCH_UNAVAILABLE = 'Search is not available at the moment'

const UPLOAD = '/create-guidance/upload-guide'

const PAGES = {
  form: UPLOAD,
  processing: `${UPLOAD}/processing`,
  processingStatus: `${UPLOAD}/processing/status`,
  newOrUpdate: `${UPLOAD}/new-or-update`,
  metadata: `${UPLOAD}/metadata`,
  purpose: `${UPLOAD}/metadata/purpose`,
  checkAnswers: `${UPLOAD}/metadata/check-answers`,
  converting: `${UPLOAD}/converting`,
  convertingStatus: `${UPLOAD}/converting/status`,
  converted: `${UPLOAD}/converted`
}

// open() works only at init and throws for a missing file.
const docx = (() => {
  try {
    return open(`../data/${DOCX_NAME}`, 'b')
  } catch {
    return null
  }
})()

/**
 * Stops the run at init when the mock .docx isn't in the repo.
 *
 * @throws {Error} If tests/data/mock-guide.docx is missing.
 */
function assertUploadReady () {
  if (!docx) {
    throw new Error(
      'The upload journey needs a made-up mock document: add ' +
      `tests/data/${DOCX_NAME}, then rebuild the image.`
    )
  }
}

/**
 * Request parameters for an upload step, not following redirects.
 *
 * @param {string} name - Step name, added to `upload_`.
 * @returns {object} Request parameters.
 */
function step (name) {
  return tagged(`upload_${name}`, 'upload', { redirects: 0 })
}

/**
 * Checks a form post answered with a redirect to the expected page.
 *
 * @param {import('k6/http').RefinedResponse} res - The response.
 * @param {string} checkName - The check's name.
 * @param {string} next - The path it should redirect to.
 * @returns {boolean} Whether it did.
 */
function redirectsTo (res, checkName, next) {
  return check(res, {
    [checkName]: (r) => r.status === 302 && pathOf(r.headers.Location) === next
  })
}

/**
 * Whether a progress page has already redirected to the next step, which it
 * does once its step is complete.
 *
 * @param {import('k6/http').RefinedResponse} res - The progress page.
 * @param {string} next - The next step's path.
 * @returns {boolean} True if the step was already complete.
 */
function movedOn (res, next) {
  return res.status === 302 && pathOf(res.headers.Location) === next
}

/**
 * Posts a form to the UI.
 *
 * @param {string} path - The form's action.
 * @param {object} fields - Form fields.
 * @param {string} name - Step name.
 * @returns {import('k6/http').RefinedResponse} The response.
 */
function postForm (path, fields, name) {
  return http.post(uiUrl(path), fields, step(name))
}

/**
 * The values offered by a form's checkboxes or radios of one name.
 *
 * @param {import('k6/html').Selection | null} doc - The form page.
 * @param {string} name - The inputs' name.
 * @returns {string[]} Their values, leaving out disabled ones.
 */
function optionsOf (doc, name) {
  if (!doc) {
    return []
  }

  return doc.find(`input[name="${name}"]`).toArray()
    .filter((input) => input.attr('disabled') === undefined)
    .map((input) => input.attr('value'))
    .filter(Boolean)
}

/**
 * The action of the form holding a field, or the page's own path when it
 * has none. The side navigation has forms of its own, so the field picks
 * the right one.
 *
 * @param {import('k6/html').Selection | null} doc - The form page.
 * @param {string} field - Name of a field in the form.
 * @param {string} fallback - The page's path.
 * @returns {string} Where the form posts to.
 */
function formAction (doc, field, fallback) {
  const action = doc &&
    doc.find(`[name="${field}"]`).closest('form').attr('action')

  return action || fallback
}

/**
 * Polls a progress endpoint as the UI's status-poll.js does, until the step
 * completes, fails or times out.
 *
 * @param {string} path - The status endpoint.
 * @param {string} name - Step name.
 * @returns {boolean} Whether the step completed.
 */
function pollUntilComplete (path, name) {
  const deadline = Date.now() + UPLOAD_POLL_TIMEOUT_S * 1000
  let state = {}

  while (Date.now() < deadline) {
    sleep(UPLOAD_POLL_INTERVAL_S)

    const res = getPage(path, step(name))

    try {
      state = res.json()
    } catch {
      state = {}
    }

    if (state.isComplete || state.isError) {
      break
    }
  }

  return check(state, {
    [`${name.replace(/_/g, ' ')} reports complete`]: (s) =>
      s.isComplete === true && s.isError !== true
  })
}

/**
 * Opens the upload form and posts the .docx to cdp-uploader, as the
 * browser does.
 *
 * @returns {number | null} When the file was posted, or null on failure.
 */
function uploadFile () {
  const form = getPage(PAGES.form, step('form'))
  const action = htmlOf(form)?.find('form.app-upload-panel').attr('action')

  const ready = check(form, {
    'upload form posts to cdp-uploader': () =>
      Boolean(action && action.includes('/upload-and-scan/'))
  })

  if (!ready) {
    return null
  }

  thinkTime()

  const postedAt = Date.now()
  const res = http.post(
    uploaderUrl(action),
    { guidanceDocument: http.file(docx, DOCX_NAME, DOCX_TYPE) },
    step('file')
  )

  if (!redirectsTo(res, 'uploader accepts the file and returns to the ' +
    'processing page', PAGES.processing)) {
    return null
  }

  return postedAt
}

/**
 * Waits for the scan and parse, recording upload_scan_time.
 *
 * @param {number} postedAt - When the file was posted.
 * @returns {boolean} Whether the upload is ready for its details.
 */
function waitForScan (postedAt) {
  const page = getPage(PAGES.processing, step('processing'))
  const done = movedOn(page, PAGES.newOrUpdate) ||
    pollUntilComplete(PAGES.processingStatus, 'processing_status')

  if (!done) {
    return false
  }

  uploadScanTime.add(Date.now() - postedAt)

  return true
}

/**
 * Chooses to update the dedicated PERF TEST guide, found with the page's
 * own title search, or to make it when there is none yet. Gives up when the
 * search fails, rather than making a duplicate guide the UI can't delete.
 * A guide made so recently that search hasn't indexed it can still be
 * duplicated: the page's search can't tell that apart from no guide.
 *
 * @returns {string | null} The guide id being updated, or null for a new
 *   guide. Undefined when the choice failed.
 */
function chooseGuide () {
  getPage(PAGES.newOrUpdate, step('new_or_update'))

  thinkTime()

  const query = `kind=update&q=${encodeURIComponent(UPLOAD_GUIDE_TITLE)}`
  const res = getPage(`${PAGES.newOrUpdate}?${query}`, step('find_guide'))
  const doc = htmlOf(res)

  const searched = check(res, {
    'guide search on the new-or-update page returns 200': (r) =>
      r.status === 200,
    'guide search on the new-or-update page is available': () =>
      Boolean(doc) && !normaliseText(doc.find('form').text())
        .includes(SEARCH_UNAVAILABLE)
  })

  if (!searched) {
    return undefined
  }

  const radios = doc ? doc.find('input[name="guideId"]').toArray() : []
  const existing = radios.find((radio) => {
    const label = doc.find(`label[for="${radio.attr('id')}"]`).text()
    return normaliseText(label).startsWith(UPLOAD_GUIDE_TITLE)
  })
  const guideId = existing ? existing.attr('value') : null

  const fields = guideId
    ? { kind: 'update', guideId, q: UPLOAD_GUIDE_TITLE }
    : { kind: 'new', q: UPLOAD_GUIDE_TITLE }
  const chosen = postForm(PAGES.newOrUpdate, fields, 'choose_kind')

  if (!redirectsTo(chosen, 'new-or-update choice goes on to the details',
    PAGES.metadata)) {
    return undefined
  }

  return guideId
}

/**
 * Answers the details and purpose pages with values the forms offer, as
 * reference data differs between environments.
 *
 * @param {string} title - The version's title.
 * @returns {boolean} Whether both pages took the answers.
 */
function answerDetails (title) {
  thinkTime()

  const metadata = htmlOf(getPage(PAGES.metadata, step('metadata')))
  const schemes = optionsOf(metadata, 'schemes')

  thinkTime()

  const versionNumber =
    `${Math.floor(Date.now() / 1000)}.${exec.vu.idInTest}`
  const details = postForm(formAction(metadata, 'guideTitle', PAGES.metadata), {
    guideTitle: title,
    versionNumber,
    schemes: randomItem(schemes)
  }, 'metadata_submit')

  if (!redirectsTo(details, 'details page takes the title, version and ' +
    'scheme', PAGES.purpose)) {
    return false
  }

  thinkTime()

  const purpose = htmlOf(getPage(PAGES.purpose, step('purpose')))

  thinkTime()

  const answers = postForm(formAction(purpose, 'owner', PAGES.purpose), {
    owner: 'perf-test@example.com',
    goal: 'Test record made by the k6 performance tests. Ignore it.',
    requirements: 'None',
    systems: randomItem(optionsOf(purpose, 'systems')),
    audience: randomItem(optionsOf(purpose, 'audience'))
  }, 'purpose_submit')

  return redirectsTo(answers, 'purpose page takes the owner, goal, ' +
    'systems and audience', PAGES.checkAnswers)
}

/**
 * Converts the document and waits for the conversion, recording
 * upload_convert_time.
 *
 * @returns {number | null} When conversion completed, or null on failure.
 */
function convert () {
  const answers = getPage(PAGES.checkAnswers, step('check_answers'))

  check(answers, {
    'check answers page asks to check the details': (r) =>
      textOf(htmlOf(r), 'h1') === 'Check the details before you convert'
  })

  thinkTime()

  const submittedAt = Date.now()
  const submitted = postForm(PAGES.checkAnswers, {}, 'convert')

  if (!redirectsTo(submitted, 'convert goes on to the converting page',
    PAGES.converting)) {
    return null
  }

  const page = getPage(PAGES.converting, step('converting'))
  const movedToConverted = movedOn(page, PAGES.converted)

  if (!movedToConverted &&
    !pollUntilComplete(PAGES.convertingStatus, 'converting_status')) {
    return null
  }

  const convertedAt = Date.now()
  uploadConvertTime.add(convertedAt - submittedAt)

  if (!movedToConverted) {
    const finished = getPage(PAGES.converting, step('converting'))
    redirectsTo(finished, 'converting page moves on once converted',
      PAGES.converted)
  }

  const converted = getPage(PAGES.converted, step('converted'))
  check(converted, {
    'converted page confirms the guidance was converted': (r) =>
      textOf(htmlOf(r), '.govuk-panel__title') === 'Guidance converted'
  })

  return convertedAt
}

/**
 * Polls search for the guide's fixed title until the result shows this
 * version's title, token and all, recording upload_time_to_searchable.
 * Search doesn't match the made-up token on its own, but it shows the
 * indexed version's whole title in the result.
 *
 * @param {string} token - The token in the version's title.
 * @param {string | null} guideId - The guide updated, if known.
 * @param {number} convertedAt - When conversion completed.
 * @returns {boolean} Whether search showed the new version in time.
 */
function waitUntilSearchable (token, guideId, convertedAt) {
  const query = encodeURIComponent(UPLOAD_GUIDE_TITLE)
  const deadline = Date.now() + UPLOAD_SEARCHABLE_TIMEOUT_S * 1000
  let found = false

  while (!found && Date.now() < deadline) {
    sleep(UPLOAD_SEARCH_POLL_INTERVAL_S)

    const res = getPage(`/hub?q=${query}`, step('search'))

    found = searchResults(htmlOf(res)).links.some((link) =>
      link.text.includes(token) && (!guideId || link.guideId === guideId)
    )
  }

  check(found, {
    'search shows the new version\'s title': (f) => f === true
  })

  if (found) {
    uploadTimeToSearchable.add(Date.now() - convertedAt)
  }

  return found
}

/**
 * The upload's steps, stopping at the first that fails.
 *
 * @returns {boolean} Whether search found the new version.
 */
function runUpload () {
  if (!ensureSignedIn()) {
    return false
  }

  const token = `k6run${Date.now().toString(36)}${exec.vu.idInTest}`

  const postedAt = group('Upload the document', uploadFile)
  if (!postedAt || !group('Wait for the scan', () => waitForScan(postedAt))) {
    return false
  }

  const guideId = group('Choose the guide to update', chooseGuide)
  if (guideId === undefined) {
    return false
  }

  const answered = group('Answer the details', () =>
    answerDetails(`${UPLOAD_GUIDE_TITLE} ${token}`)
  )
  if (!answered) {
    return false
  }

  const convertedAt = group('Convert the document', convert)
  if (!convertedAt) {
    return false
  }

  return group('Wait until search finds it', () =>
    waitUntilSearchable(token, guideId, convertedAt)
  )
}

/**
 * One upload, from the form to search finding the new version. Records
 * every upload started and whether it got that far, so an upload that
 * stops early still counts against upload_completed.
 */
function uploadGuide () {
  uploadStarted.add(1)
  uploadCompleted.add(runUpload())
}

export { assertUploadReady, uploadGuide }
