#!/bin/sh
# Runs the k6 suite, publishes the results directory to RESULTS_OUTPUT_S3_PATH
# for the CDP Portal, and exits with k6's code. Arguments go to `k6 run`.

if [ -z "${ENVIRONMENT:-}" ]; then
  echo "Error: ENVIRONMENT is not set" >&2
  exit 1
fi

PROFILE=$(echo "${PERF_PROFILE:-${PROFILE:-smoke}}" | tr '[:upper:]' '[:lower:]')

echo "run_id: ${RUN_ID:-<none>} in $ENVIRONMENT"
echo "profile: $PROFILE"

if [ -n "${HTTP_PROXY:-}" ]; then
  echo "Using HTTP_PROXY=$HTTP_PROXY"
  export HTTP_PROXY
  export HTTPS_PROXY="${HTTPS_PROXY:-$HTTP_PROXY}"
fi

REPO_LOCATION=$(cd "$(dirname "$0")" && pwd)

RESULTS_DIR=${REPORTS_DIR:-${REPO_LOCATION}/results}
LOG_DIR="${RESULTS_DIR}/logs"
LOG_FILE="${LOG_DIR}/k6.log"

mkdir -p "$RESULTS_DIR" "$LOG_DIR"

# Stops a reused results directory publishing an earlier run's report.
rm -f "${RESULTS_DIR}/index.html" "${RESULTS_DIR}/dashboard.html" \
  "${RESULTS_DIR}/summary.json" "${RESULTS_DIR}/junit.xml" "$LOG_FILE"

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

# k6 runs in the background, logging through a FIFO rather than a pipe, so
# the trap can pass SIGTERM to k6 alone and the report is still published.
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

# Wait once even if k6 has exited, to keep its code; a trapped signal ends
# wait early, so loop until k6 has really exited.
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

# k6 skips the dashboard on short runs, so the report links to it only here.
if [ -f "${RESULTS_DIR}/index.html" ] && [ -f "${RESULTS_DIR}/dashboard.html" ]; then
  sed -i 's|<!-- Dashboard link -->|<p><a href="dashboard.html">Charts of this run over time</a></p>|' \
    "${RESULTS_DIR}/index.html"
fi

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
