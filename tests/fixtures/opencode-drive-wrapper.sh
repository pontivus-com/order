#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")" && pwd)"
real="$(cat "${root}/real-path")"

if [[ "${1:-}" == "serve" ]]; then
  merged="$(bun -e '
    const base = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? "{}");
    const simulation = {
      name: "Order SD20 Simulation",
      package: "@opencode/ai/providers/openai/chat",
      settings: { apiKey: "order-sd20-simulation" },
      models: {
        "order-sim-model": {
          name: "Order SD20 Simulated Model",
          capabilities: { tools: true, input: ["text"], output: ["text"] },
          cost: { input: 0, output: 0 },
          limit: { context: 4000000, output: 1000000 }
        }
      }
    };
    process.stdout.write(JSON.stringify({
      ...base,
      update: "disable",
      providers: { ...(base.providers ?? {}), simulation }
    }));
  ')"
  export OPENCODE_CONFIG_CONTENT="${merged}"
  export OPENCODE_SIMULATE=1
  # Account and model-catalog control processes must never attach to the
  # productive scenario or consume its exchanges.
  if [[ -z "${OPENCODE_CONFIG_DIR:-}" ]]; then
    unset OPENCODE_DRIVE
    printf '%s\n' "$PWD" >> "${root}/account-control-workspaces"
    if [[ -f "${root}/account-control-failure" ]]; then
      echo "Certification: isolated account-control startup fault" >&2
      exit 94
    fi
    exec "${real}" "$@"
  fi
  if [[ -f "${root}/case-queue" ]]; then
    exec 9>"${root}/case-queue.lock"
    flock -x 9
    IFS= read -r selected < "${root}/case-queue" || { echo "Unexpected productive provider invocation" >&2; exit 92; }
    tail -n +2 "${root}/case-queue" > "${root}/case-queue.next"
    mv "${root}/case-queue.next" "${root}/case-queue"
    flock -u 9
    exec 9>&-
    [[ "${selected}" =~ ^case-[a-f0-9-]+$ ]]
    root="${root}/${selected}"
    test -d "${root}"
    touch "${root}/provider-started"
  elif [[ -f "${root}/active-case" ]]; then
    selected="$(cat "${root}/active-case")"
    [[ "${selected}" =~ ^case-[a-f0-9-]+$ ]]
    root="${root}/${selected}"
    test -d "${root}"
  fi
  # Test-owned fault, after real binary/version and local productive admission.
  # Account-control processes never reach this marker.
  if [[ -f "${root}/startup-failure" ]]; then
    echo "Certification: productive provider startup fault" >&2
    exit 93
  fi
  export OPENCODE_DRIVE=certification
  export DRIVE_REGISTRY_DIR="${root}"

  primed=0
  "${real}" "$@" | while IFS= read -r line; do
    if [[ "${primed}" -eq 0 && "${line}" =~ (http://127\.0\.0\.1:[0-9]+) ]]; then
      endpoint="${BASH_REMATCH[1]}"
      curl --fail --silent --show-error --max-time 15 -u "opencode:${OPENCODE_PASSWORD}" \
        --get \
        --data-urlencode "location[directory]=${PWD}" \
        "${endpoint}/api/integration/opencode" \
        >/dev/null
      deadline=$((SECONDS + 30))
      until [[ -s "${root}/drive-compatible" ]]; do
        if (( SECONDS >= deadline )); then
          echo "Drive attachment deadline exceeded" >&2
          exit 91
        fi
        sleep 0.1
      done
      test "$(cat "${root}/drive-compatible")" = attached
      primed=1
    fi
    printf '%s\n' "${line}"
  done
  exit "${PIPESTATUS[0]}"
fi

exec "${real}" "$@"
