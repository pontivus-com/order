#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")" && pwd)"
real="$(cat "${root}/real-path")"

# This branch belongs exclusively to the controlled external protocol
# scenario. Refuse to use its private trust root outside the namespace.
if [[ -f "${root}/console-protocol-root" ]]; then
  scratch="$(cat "${root}/console-protocol-root")"
  test "$(ip -o link show | cut -d: -f2 | tr -d ' ' | cut -d@ -f1)" = lo
  test -z "$(ip -4 route show default)"
  test -z "$(ip -6 route show default)"
  cmp -s /etc/hosts "${scratch}/hosts"
  unset OPENCODE_SIMULATE OPENCODE_DRIVE DRIVE_REGISTRY_DIR
  unset HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY http_proxy https_proxy all_proxy no_proxy
  export SSL_CERT_FILE="${scratch}/ca.pem"
  export NODE_EXTRA_CA_CERTS="${scratch}/ca.pem"
  export OPENCODE_CONFIG_CONTENT="$(bun -e '
    const base=JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? "{}");
    const provider=JSON.parse(await Bun.file(process.argv[1]).text());
    process.stdout.write(JSON.stringify({...base,update:"disable",providers:{...(base.providers??{}),"certification-local":provider}}));
  ' "${scratch}/protocol-provider.json")"
  if [[ "${1:-}" == "serve" && -z "${OPENCODE_CONFIG_DIR:-}" ]] || [[ "${1:-}" == "--standalone" && "${2:-}" == "auth" && "${3:-}" == "login" ]]; then
    printf '%s\n' "$PWD" >> "${root}/account-control-workspaces"
  fi
  if [[ "${1:-}" == "--standalone" && "${2:-}" == "auth" && "${3:-}" == "login" ]]; then
    bun -e 'process.stdout.write(JSON.stringify(process.argv.slice(1))+"\n")' -- "$@" >> "${root}/login-argv.jsonl"
  fi
  if [[ "${1:-}" == "serve" && -n "${OPENCODE_CONFIG_DIR:-}" ]]; then
    printf '%s\n' "$PWD" >> "${root}/productive-workspaces"
  fi
  if [[ "${1:-}" == "serve" && -n "${OPENCODE_CONFIG_DIR:-}" && -f "${scratch}/schedule-source" ]]; then
    exec bun "$(cat "${scratch}/schedule-source")" --schedule "${scratch}" "${real}" "$@"
  fi
  exec "${real}" "$@"
fi

if [[ "${1:-}" == "serve" ]]; then
  merged="$(bun -e '
    const base = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? "{}");
    const simulation = {
      name: "Order SD20 Simulation",
      package: "@opencode/ai/providers/openai/chat",
      // Match the pinned simulation backend\x27s sole OpenAI Chat route.
      settings: { apiKey: "order-sd20-simulation", baseURL: "https://api.openai.com/v1" },
      models: {
        "order-sim-model": {
          modelID: "order-sim-model",
          name: "Order SD20 Simulated Model",
          capabilities: { tools: true, input: ["text"], output: ["text"] },
          cost: { input: 0, output: 0 },
          limit: { context: 4000000, output: 1000000 }
        },
        "order-sim-model-alt": {
          modelID: "order-sim-model-alt",
          name: "Order SD20 Alternate Simulated Model",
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
    # Account control must remain on the isolated simulation catalog while
    # staying detached from the productive Drive exchange.
    unset OPENCODE_DRIVE
    printf '%s\n' "$PWD" >> "${root}/account-control-workspaces"
    if [[ -f "${root}/account-control-failure" ]]; then
      echo "Certification: isolated account-control startup fault" >&2
      exit 94
    fi
    exec "${real}" "$@"
  fi
  if [[ -f "${root}/active-case" ]]; then
    selected="$(cat "${root}/active-case")"
    [[ "${selected}" =~ ^case-[a-f0-9-]+$ ]]
    root="${root}/${selected}"
    test -d "${root}"
  elif [[ -f "${root}/case-queue" && -z "${ORDER_DRIVE_REGISTRY_ROOT:-}" && ! -d "${root}/drive-registry" ]]; then
    echo "Legacy FIFO productive selection is not supported; publish an observed Drive registration" >&2
    exit 92
  elif [[ -n "${ORDER_DRIVE_REGISTRY_ROOT:-}" || -d "${root}/drive-registry" ]]; then
    # Concurrent productive providers are admitted by observed cwd/process
    # claims. Arrival order is not a scenario selector.
    registry="${ORDER_DRIVE_REGISTRY_ROOT:-${root}/drive-registry}"
    claims="${registry}/claims"
    mkdir -p "${claims}"
    pid="${BASHPID:-$$}"
    claim="${claims}/claim-${pid}.json"
    registration="${claim%.json}.registration.json"
    claimed="${claim%.json}.claimed.json"
    claimMoved=0
    observed_at="$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)"
    tmp="${claim}.tmp"
    claim_json="$(DRIVE_CLAIM_PID="${pid}" DRIVE_CLAIM_CWD="${PWD}" DRIVE_REGISTRY="${registry}" DRIVE_CLAIM_PATH="${claim}" DRIVE_CLAIM_AT="${observed_at}" bun -e 'process.stdout.write(JSON.stringify({version:1,processId:Number(process.env.DRIVE_CLAIM_PID),cwd:process.env.DRIVE_CLAIM_CWD,registryRoot:process.env.DRIVE_REGISTRY,claimPath:process.env.DRIVE_CLAIM_PATH,observedAt:process.env.DRIVE_CLAIM_AT}));')"
    printf '%s\n' "${claim_json}" > "${tmp}"
    mv "${tmp}" "${claim}"
    cleanup_claim() {
      if [[ "${claimAccepted:-0}" != "1" ]]; then
        rm -f "${tmp}" "${claim}" "${registration}"
        if [[ "${claimMoved:-0}" == "1" ]]; then rm -f "${claimed}"; fi
      fi
    }
    trap cleanup_claim EXIT
    while [[ ! -f "${registration}" ]]; do sleep 0.01; done
    exec 9>"${registry}/registry.lock"
    flock -x 9
    if [[ -e "${claimed}" ]]; then
      flock -u 9
      exec 9>&-
      echo "Drive registration was claimed more than once" >&2
      exit 92
    fi
    mv "${registration}" "${claimed}"
    claimMoved=1
    flock -u 9
    exec 9>&-
    selected="$(DRIVE_CLAIM_PID="${pid}" DRIVE_CLAIM_PATH="${claim}" DRIVE_CLAIM_CWD="${PWD}" DRIVE_HARNESS_ROOT="${root}" bun -e '
      const [file]=process.argv.slice(1),value=JSON.parse(await Bun.file(file).text());
      if(value.version!==1||value.claim?.claimPath!==process.env.DRIVE_CLAIM_PATH||value.claim?.processId!==Number(process.env.DRIVE_CLAIM_PID)||value.claim?.cwd!==process.env.DRIVE_CLAIM_CWD)
        throw new Error("foreign or conflicting Drive registration");
      if(typeof value.scenarioRoot!=="string"||!value.scenarioRoot.startsWith(process.env.DRIVE_HARNESS_ROOT+"/"))
        throw new Error("Drive registration escaped the harness root");
      process.stdout.write(value.scenarioRoot);
    ' "${claimed}")" || { echo "Invalid Drive registration" >&2; exit 92; }
    [[ -d "${selected}" ]]
    root="${selected}"
    test ! -e "${root}/registration.json"
    cp -- "${claimed}" "${root}/registration.json.tmp"
    mv -- "${root}/registration.json.tmp" "${root}/registration.json"
    claimAccepted=1
    touch "${root}/provider-started"
  fi
  # Test-owned fault, after real binary/version and local productive admission.
  # Account-control processes never reach this marker.
  if [[ -f "${root}/startup-failure" ]]; then
    echo "Certification: productive provider startup fault" >&2
    exit 93
  fi
  # Model-binding fault: the real provider becomes ready, but its configured
  # model catalogue no longer contains the model Order tries to bind. Order
  # must classify this as a provider-origin failure before any model turn.
  if [[ -f "${root}/binding-failure" ]]; then
    exec 2> >(tee "${root}/binding-stderr.log" >&2)
    echo "Certification: productive model binding fault" >&2
    export OPENCODE_CONFIG_CONTENT="$(bun -e '
      const base = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? "{}");
      const simulation = base.providers.simulation;
      const alternate = simulation.models["order-sim-model-alt"];
      if (!alternate) throw new Error("Certification alternate model is missing");
      simulation.models = { "order-sim-model-alt": alternate };
      process.stdout.write(JSON.stringify({ ...base, providers: { ...(base.providers ?? {}), simulation } }));
    ')"
    # This fault must reach real provider readiness and catalogue admission,
    # not start a Drive scenario that has no manifest or model exchange.
    unset OPENCODE_DRIVE DRIVE_REGISTRY_DIR
    exec "${real}" "$@"
  fi
  export OPENCODE_DRIVE=certification
  export DRIVE_REGISTRY_DIR="${root}"

  # Pass the actual provider endpoint through immediately. Only Order may
  # activate the productive location; the controller independently attaches
  # to the published Drive registry as it becomes available.
  exec "${real}" "$@"
fi

exec "${real}" "$@"
