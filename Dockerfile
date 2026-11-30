# syntax=docker/dockerfile:1.12@sha256:93bfd3b68c109427185cd78b4779fc82b484b0b7618e36d0f104d4d801e66d25 # 1.12: ADD --checksum

# k6's own image (Alpine) is the base, rather than the CDP perf-test image
# (defradigital/cdp-perf-test-docker). That image is alpine/jmeter plus curl,
# aws-cli and TZ=Europe/London; this one adds the same tools without JMeter
# and Java 8, which a k6 suite never uses. Pinned to k6 v1:
# v2 changes the end-of-test summary data that k6-summary 0.0.2 reads.
FROM grafana/k6:1.8.3@sha256:2cd9cd09e4119340a122aaf06f30cf3009c19db23b87954909fba0d3eda58e08

# Runs as root, like the CDP perf-test image. The k6 user can't write to the
# reports folder the dev stack bind-mounts on a native Linux engine.
USER root

# curl, aws-cli (publishes results to S3) and the time zone match the CDP
# perf-test image; TZ needs tzdata on Alpine. tini runs as PID 1 and reaps
# processes; entrypoint.sh traps the SIGTERM it passes on and forwards it to
# k6, so a stopped run still writes and publishes its report.
RUN apk add --no-cache aws-cli curl tini tzdata \
  && k6 version

ENV TZ=Europe/London

WORKDIR /opt/perftest

# Third-party k6 modules, fetched here because CDP's outbound proxy blocks
# remote imports while a test runs. The image is built outside CDP, so the
# download works, and the checksum fails the build if a file ever changes.
# To upgrade: change the version in the URL and file name, then update the
# checksum (curl -fsSL <url> | shasum -a 256) and the imports in
# tests/lib/summary.js.
ADD --chmod=644 \
  --checksum=sha256:fc8c59cf3a7c886cbf1aef33f42c9c57939d0f2c0429fdfcd8759db89c2c4861 \
  https://jslib.k6.io/k6-summary/0.0.2/index.js \
  ./vendor/k6-summary-0.0.2.js
# MIT licence: https://github.com/benc-uk/k6-reporter
ADD --chmod=644 \
  --checksum=sha256:3d981a8f06dc558700e01e3fcbc3ab9214f4d45a4ff43c637c1ddf2e8d22c13c \
  https://raw.githubusercontent.com/benc-uk/k6-reporter/3.0.4/dist/bundle.js \
  ./vendor/k6-reporter-3.0.4.js

COPY --chmod=755 entrypoint.sh ./
COPY main.js ./
COPY tests/ ./tests/

ENV S3_ENDPOINT=https://s3.eu-west-2.amazonaws.com

# No -g: signals go to entrypoint.sh only, which passes them to k6. With -g the
# shell would die too, before publishing.
ENTRYPOINT [ "/sbin/tini", "--", "/opt/perftest/entrypoint.sh" ]
