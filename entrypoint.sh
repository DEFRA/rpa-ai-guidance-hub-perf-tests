#!/bin/sh
# Runs the k6 suite and publishes its report where the CDP Portal reads it:
# everything goes in one results directory with index.html at its root, which
# is copied to RESULTS_OUTPUT_S3_PATH. The exit code is k6's, so failed
# thresholds fail the run.
#
# Arguments are passed to `k6 run`.

if [ -z "${ENVIRONMENT:-}" ]; then
  echo "Error: ENVIRONMENT is not set" >&2
  exit 1
fi

# The CDP Portal passes the chosen profile as PROFILE. The dev orchestrator
# (rpa-ai-guidance-hub-dev) passes PERF_PROFILE.
PROFILE=${PERF_PROFILE:-${PROFILE:-smoke}}

echo "run_id: ${RUN_ID:-<none>} in $ENVIRONMENT"
echo "profile: $PROFILE"

if [ -n "${HTTP_PROXY:-}" ]; then
  echo "Using HTTP_PROXY=$HTTP_PROXY"
  export HTTP_PROXY
  export HTTPS_PROXY="${HTTPS_PROXY:-$HTTP_PROXY}"
fi

REPO_LOCATION=$(cd "$(dirname "$0")" && pwd)

# REPORTS_DIR is set by the dev orchestrator to its mounted reports folder.
RESULTS_DIR=${REPORTS_DIR:-${REPO_LOCATION}/results}
LOG_DIR="${RESULTS_DIR}/logs"
LOG_FILE="${LOG_DIR}/k6.log"

mkdir -p "$RESULTS_DIR" "$LOG_DIR"

# A reused results directory (compose.yml's ./results) would otherwise
# publish an earlier run's report when this run writes none.
rm -f "${RESULTS_DIR}/index.html" "${RESULTS_DIR}/dashboard.html" \
  "${RESULTS_DIR}/summary.json" "${RESULTS_DIR}/junit.xml" "$LOG_FILE"

# index.html comes from handleSummary. k6's web dashboard adds a time-series
# report as dashboard.html, but skips it on short runs such as smoke.
export K6_WEB_DASHBOARD="${K6_WEB_DASHBOARD:-true}"
export K6_WEB_DASHBOARD_EXPORT="${K6_WEB_DASHBOARD_EXPORT:-${RESULTS_DIR}/dashboard.html}"

cat >"${RESULTS_DIR}/run-info.json" <<JSON
{
  "runId": "${RUN_ID:-}",
  "environment": "${ENVIRONMENT}",
  "profile": "${PROFILE}",
  "k6Version": "$(k6 version | head -n 1)",
  "startedAt": "$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
}
JSON

echo "Results: $RESULTS_DIR"

# Run k6 in the background, with its output copied to the log through a FIFO,
# so this script knows k6's PID. When CDP stops the task, the trap passes
# SIGTERM to k6 alone: k6 stops gracefully and writes its report, and this
# script carries on to publish it. A pipe into tee would hide k6's PID and its
# exit code.
LOG_FIFO=$(mktemp -u)
mkfifo "$LOG_FIFO"

tee "$LOG_FILE" <"$LOG_FIFO" &
tee_pid=$!

k6 run \
  -e PROFILE="$PROFILE" \
  -e RESULTS_DIR="$RESULTS_DIR" \
  "$@" \
  "${REPO_LOCATION}/main.js" >"$LOG_FIFO" 2>&1 &
k6_pid=$!

trap 'echo "Stop requested; asking k6 to finish"; kill -TERM "$k6_pid" 2>/dev/null' TERM INT

# Wait once even if k6 has already exited, so its exit code is kept. wait
# returns early when a trapped signal arrives, so wait again until k6 has
# really exited.
wait "$k6_pid"
test_exit_code=$?

while kill -0 "$k6_pid" 2>/dev/null; do
  wait "$k6_pid"
  test_exit_code=$?
done

trap - TERM INT

wait "$tee_pid"
rm -f "$LOG_FIFO"

if [ "$test_exit_code" -ne 0 ]; then
  echo "k6 exited with $test_exit_code"
fi

if [ ! -f "${RESULTS_DIR}/index.html" ]; then
  echo "Error: ${RESULTS_DIR}/index.html was not written; the CDP Portal will have no report" >&2
  [ "$test_exit_code" -eq 0 ] && test_exit_code=1
fi

# Publish to S3 for the CDP Portal. Empty RESULTS_OUTPUT_S3_PATH skips this,
# which the dev orchestrator uses to switch publishing off.
if [ -n "${RESULTS_OUTPUT_S3_PATH:-}" ]; then
  if aws ${S3_ENDPOINT:+--endpoint-url=$S3_ENDPOINT} \
    s3 cp "$RESULTS_DIR" "$RESULTS_OUTPUT_S3_PATH" --recursive; then
    echo "Results published to $RESULTS_OUTPUT_S3_PATH"
  else
    echo "Error: publishing results to $RESULTS_OUTPUT_S3_PATH failed" >&2
    [ "$test_exit_code" -eq 0 ] && test_exit_code=1
  fi
else
  echo "RESULTS_OUTPUT_S3_PATH is not set; skipping publish"
fi

exit "$test_exit_code"
