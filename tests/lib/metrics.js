/**
 * Custom metrics. k6 needs them created in the init context.
 *
 * @module metrics
 */
import { Counter, Rate, Trend } from 'k6/metrics'

// Wall-clock time from requesting a guide page to its last image loading:
// the plan's "opening a guide (including images)".
const guideFullLoad = new Trend('guide_full_load', true)

// Posting the file until the scan is clean.
const uploadScanTime = new Trend('upload_scan_time', true)

// Submitting the answers until conversion is complete.
const uploadConvertTime = new Trend('upload_convert_time', true)

// Conversion complete until search finds the new version.
const uploadTimeToSearchable = new Trend('upload_time_to_searchable', true)

// Every upload started, and whether each one ended with search finding the
// new version. An upload cut off mid-iteration records only the start, so
// the two counts show it.
const uploadStarted = new Counter('upload_started')
const uploadCompleted = new Rate('upload_completed')

const signInAgain = new Counter('sign_in_again')

export {
  guideFullLoad,
  signInAgain,
  uploadCompleted,
  uploadConvertTime,
  uploadScanTime,
  uploadStarted,
  uploadTimeToSearchable
}
