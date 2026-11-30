/**
 * Custom metrics. k6 needs them created in the init context.
 *
 * @module metrics
 */
import { Counter, Trend } from 'k6/metrics'

// Wall-clock time from requesting a guide page to its last image loading:
// the plan's "opening a guide (including images)".
const guideFullLoad = new Trend('guide_full_load', true)

// Posting the file until the scan is clean.
const uploadScanTime = new Trend('upload_scan_time', true)

// Submitting the answers until conversion is complete.
const uploadConvertTime = new Trend('upload_convert_time', true)

// Conversion complete until search finds the new version.
const uploadTimeToSearchable = new Trend('upload_time_to_searchable', true)

const signInAgain = new Counter('sign_in_again')

export {
  guideFullLoad,
  signInAgain,
  uploadConvertTime,
  uploadScanTime,
  uploadTimeToSearchable
}
