# syntax=docker/dockerfile:1.12@sha256:93bfd3b68c109427185cd78b4779fc82b484b0b7618e36d0f104d4d801e66d25 # 1.12: ADD --checksum

# k6 v1: v2 changes the summary data that k6-summary 0.0.2 reads.
FROM grafana/k6:2.4.0@sha256:d41bb79cd8de5a7ad619b53570e3712633e8bff0937010a5c6c57a4747e7a276

# Root: the k6 user can't write to the dev stack's bind-mounted reports folder.
USER root

RUN apk add --no-cache aws-cli curl tini tzdata \
  && k6 version

ENV TZ=Europe/London

# Stops k6 sending its anonymous usage report to Grafana on every run.
ENV K6_NO_USAGE_REPORT=true

WORKDIR /opt/perftest

# CDP's proxy blocks remote imports during a run, so modules are fetched here.
# To upgrade, update the URL, file name, checksum and tests/lib/summary.js.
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

# No -g: the shell would die with k6, before publishing the report.
ENTRYPOINT [ "/sbin/tini", "--", "/opt/perftest/entrypoint.sh" ]
