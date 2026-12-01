/**
 * Custom metrics. k6 needs them created in the init context.
 *
 * - `guide_full_load`: requesting a guide page until its last image loads,
 *   the plan's "opening a guide (including images)".
 * - `upload_scan_time`: posting the file until the scan is clean.
 * - `upload_convert_time`: submitting the answers until conversion ends.
 * - `upload_time_to_searchable`: conversion until search finds the version.
 * - `upload_started`, `upload_completed`: every upload started, and whether
 *   it ended with search finding it. A cut-off upload records only a start.
 *
 * @module metrics
 */
import { Counter, Rate, Trend } from 'k6/metrics'

const guideFullLoad = new Trend('guide_full_load', true)

const uploadScanTime = new Trend('upload_scan_time', true)

const uploadConvertTime = new Trend('upload_convert_time', true)

const uploadTimeToSearchable = new Trend('upload_time_to_searchable', true)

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
