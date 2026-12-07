#!/usr/bin/env bash
# Brings the A2UI hack week demo up from nothing: servers, a clean-slate cluster,
# a fresh Vertex token for Liz, and a check that everything is where the demo
# script expects it. Each step can also run on its own.
#
# Usage: pkg/a2ui-demo/scripts/demo-setup.sh [command]
#   up       (default) preflight, servers, reset, token, status
#   preflight  tools, credentials, kubeconfigs and bundles present
#   servers  start the relay (8787), the bundle server (9000) and yarn dev (8005)
#   reset    put prak back at the demo baseline (about 5 minutes) and check the clean instance
#   token    give rancher-ai-agent a fresh Vertex token and restart it
#   status   check servers, cluster state and token age against the demo script
#   stop     stop the servers this script started
#
# Environment:
#   A2UI_PRAK_KUBECONFIG   kubeconfig for prak-2.17-a2ui's local cluster (required for reset, token, status)
#   A2UI_CLEAN_KUBECONFIG  kubeconfig for prak-2.17-a2ui-extension's local cluster (optional; skipped if unset)
#   A2UI_API               Rancher URL for yarn dev (default https://prak-2.17-a2ui.ui.rancher.space)
#   A2UI_TIMELINE_PAUSE    seconds between orders revisions (default 60)
#   A2UI_INGRESS_DOMAIN    DNS suffix for navidrome's Ingress host (default <A2UI_API's public IPv4>.nip.io)
#
# Logs, saved-view backups and the token timestamp go in
# ${XDG_STATE_HOME:-~/.local/state}/a2ui-demo.
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
pkg="$(dirname "$here")"
repo="$(cd "$pkg/../.." && pwd)"
cluster_dir="$pkg/demo-cluster"
state="${XDG_STATE_HOME:-$HOME/.local/state}/a2ui-demo"
api="${A2UI_API:-https://prak-2.17-a2ui.ui.rancher.space}"
liz_bundle="rancher-ai-ui-1.2.0-dev.6"
mkdir -p "$state"

if [[ -t 1 ]]; then red=$'\e[31m' green=$'\e[32m' yellow=$'\e[33m' bold=$'\e[1m' off=$'\e[0m'; else red='' green='' yellow='' bold='' off=''; fi
failures=0
step() { printf '\n%s%s  %s%s\n' "$bold" "$(date +%T)" "$*" "$off"; }
ok()   { printf '  %s✓%s %s\n' "$green" "$off" "$*"; }
warn() { printf '  %s!%s %s\n' "$yellow" "$off" "$*"; }
bad()  { printf '  %s✗%s %s\n' "$red" "$off" "$*"; failures=$((failures + 1)); }
die()  { bad "$*"; exit 1; }

port_up() { ss -ltnH "sport = :$1" 2>/dev/null | grep -q .; }

prak() {
  [[ -n "${A2UI_PRAK_KUBECONFIG:-}" ]] || die "set A2UI_PRAK_KUBECONFIG to prak-2.17-a2ui's local cluster kubeconfig"
  KUBECONFIG="$A2UI_PRAK_KUBECONFIG" kubectl "$@"
}
clean() { KUBECONFIG="$A2UI_CLEAN_KUBECONFIG" kubectl "$@"; }

# Starts a command in the background unless its port already answers.
start_server() { # name port dir command...
  local name="$1" port="$2" dir="$3"; shift 3
  if port_up "$port"; then ok "$name already listening on $port"; return; fi
  # setsid gives each server its own process group, so stop can end its children too.
  (cd "$dir" && setsid --fork "$@" >"$state/$name.log" 2>&1 </dev/null)
  ok "$name starting on $port (log: $state/$name.log)"
}

wait_port() { # name port seconds
  local i
  for ((i = 0; i < $3; i += 2)); do port_up "$2" && { ok "$1 is up on $2"; return 0; }; sleep 2; done
  bad "$1 did not come up on $2 within $3 s; see $state/$1.log"
  return 1
}

cmd_preflight() {
  step "Preflight"
  local t
  for t in kubectl node yarn python3 gcloud ss curl setsid openssl getent; do command -v "$t" >/dev/null && ok "$t found" || bad "$t not found"; done
  if gcloud auth application-default print-access-token >/dev/null 2>&1; then ok "gcloud application-default credentials are valid"
  else bad "gcloud application-default credentials expired: run gcloud auth application-default login"; fi
  [[ -d "$pkg/server/node_modules" ]] && ok "relay dependencies installed" || bad "relay dependencies missing: (cd $pkg/server && npm ci)"
  [[ -d "$repo/node_modules" ]] && ok "dashboard dependencies installed" || bad "dashboard dependencies missing: yarn install --frozen-lockfile"
  [[ -d "$repo/dist-pkg/right-sizing-0.1.0" ]] && ok "right-sizing bundle built" || bad "right-sizing bundle missing: ./shell/scripts/build-pkg.sh right-sizing"
  [[ -e "$repo/dist-pkg/$liz_bundle/$liz_bundle.umd.min.js" ]] && ok "Liz bundle present" || bad "Liz bundle missing: $repo/dist-pkg/$liz_bundle (a symlink into the rancher-ai-ui worktree)"
  if [[ -n "${A2UI_PRAK_KUBECONFIG:-}" ]]; then
    prak get ns a2ui-demo -o name >/dev/null 2>&1 && ok "prak reachable" || bad "prak not reachable with A2UI_PRAK_KUBECONFIG (token expired?)"
  else bad "A2UI_PRAK_KUBECONFIG not set"; fi
  if [[ -n "${A2UI_CLEAN_KUBECONFIG:-}" ]]; then
    clean get ns -o name >/dev/null 2>&1 && ok "clean instance reachable" || bad "clean instance not reachable with A2UI_CLEAN_KUBECONFIG"
  else warn "A2UI_CLEAN_KUBECONFIG not set: the clean instance is not checked"; fi
}

cmd_servers() {
  step "Servers"
  start_server relay 8787 "$pkg/server" node relay.mjs
  start_server bundles 9000 "$repo/dist-pkg" python3 -m http.server 9000 --bind 127.0.0.1
  start_server dashboard 8005 "$repo" env EXCLUDES_PKG='rancher-components, harvester, right-sizing' API="$api" yarn dev
  wait_port relay 8787 20
  wait_port bundles 9000 20
  wait_port dashboard 8005 300 && {
    local i
    for ((i = 0; i < 300; i += 5)); do
      [[ "$(curl -ks -o /dev/null -w '%{http_code}' https://127.0.0.1:8005/)" == 200 ]] && { ok "dashboard serves https://127.0.0.1:8005"; return; }
      sleep 5
    done
    bad "dashboard listens but does not answer 200 yet; see $state/dashboard.log"
  }
}

cmd_stop() {
  step "Stopping servers"
  local name port pid pgid
  for name in dashboard:8005 bundles:9000 relay:8787; do
    port="${name#*:}"; name="${name%:*}"
    pid="$(ss -ltnpH "sport = :$port" 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)"
    [[ -n "$pid" ]] || { ok "$name not running"; continue; }
    pgid="$(ps -o pgid= -p "$pid" | tr -d ' ')"
    # Servers from this script lead their own session (setsid): end the whole group, so yarn dev's
    # children go too. Anything else listening on the port gets only its own process stopped.
    if [[ "$pgid" == "$(ps -o sid= -p "$pid" | tr -d ' ')" && "$pgid" != "$(ps -o pgid= -p $$ | tr -d ' ')" ]]; then kill -- "-$pgid"
    else kill "$pid"; fi
    ok "stopped $name (pid $pid)"
  done
}

cmd_reset() {
  step "Reset prak to the demo baseline"
  local backup="$state/saved-views-$(date +%Y%m%d-%H%M%S).yaml"
  prak get cm -A -l a2ui.rancher.io/view=true -o yaml >"$backup" && ok "saved views backed up to $backup"
  prak delete cm -A -l a2ui.rancher.io/view=true --ignore-not-found >/dev/null && ok "saved and published views deleted"

  prak -n a2ui-demo delete deployment/checkout service/checkout --ignore-not-found >/dev/null
  prak apply -f "$cluster_dir/checkout.yaml" >/dev/null && ok "checkout and inventory reapplied"
  prak -n a2ui-demo delete deployment/notes --ignore-not-found >/dev/null
  prak apply -f "$cluster_dir/storage.yaml" >/dev/null && ok "notes reapplied"
  prak -n a2ui-shop delete deployment/payments --ignore-not-found >/dev/null
  prak apply -f "$cluster_dir/shop.yaml" >/dev/null && ok "payments reapplied"
  prak -n a2ui-shop delete certificate shop-tls payments-tls --ignore-not-found >/dev/null
  prak -n a2ui-shop delete issuer selfsigned payments-ca --ignore-not-found >/dev/null
  prak -n a2ui-shop delete secret shop-tls payments-tls --ignore-not-found >/dev/null
  prak apply -f "$cluster_dir/certs.yaml" >/dev/null && ok "certificates reapplied"

  # navidrome is the healthy workload, so it's created when missing and otherwise left alone.
  if prak -n a2ui-demo get deploy navidrome -o name >/dev/null 2>&1; then ok "navidrome present"
  else
    local domain="${A2UI_INGRESS_DOMAIN:-}" host="${api#*://}"
    host="${host%%[:/]*}"
    [[ -n "$domain" ]] || domain="$(getent ahostsv4 "$host" | awk 'NR==1 { print $1 }').nip.io"
    if [[ "$domain" == .nip.io ]]; then bad "could not resolve $host: set A2UI_INGRESS_DOMAIN"
    else
      prak -n a2ui-demo get secret navidrome-secrets -o name >/dev/null 2>&1 \
        || prak -n a2ui-demo create secret generic navidrome-secrets \
          --from-literal=ND_PASSWORDENCRYPTIONKEY="$(openssl rand -hex 16)" >/dev/null
      prak -n a2ui-demo label secret navidrome-secrets app=navidrome a2ui.rancher.io/created-by=a2ui-demo --overwrite >/dev/null
      sed "s/INGRESS_DOMAIN/$domain/" "$cluster_dir/navidrome.yaml" | prak apply -f - >/dev/null \
        && ok "navidrome created at http://navidrome.a2ui-demo.$domain/" || bad "navidrome could not be created"
    fi
  fi

  step "Rebuild orders' change timeline (about $((4 * ${A2UI_TIMELINE_PAUSE:-60} / 60 + 1)) minutes)"
  "$cluster_dir/timeline-history.sh" "$A2UI_PRAK_KUBECONFIG" "${A2UI_TIMELINE_PAUSE:-60}" | sed -u 's/^/  /' || bad "timeline-history.sh failed"

  if [[ -n "${A2UI_CLEAN_KUBECONFIG:-}" ]]; then
    step "Clean instance"
    if [[ "$(clean -n a2ui-demo get deploy checkout -o jsonpath='{.spec.replicas}' 2>/dev/null)" == 3 ]]; then ok "checkout present"
    else clean apply -f "$cluster_dir/checkout.yaml" >/dev/null && ok "checkout.yaml applied"; fi
    # A Developer Load with Persist checked leaves a UIPlugin behind; the payoff loads right-sizing live.
    local plugin
    for plugin in $(clean -n cattle-ui-plugin-system get uiplugins.catalog.cattle.io -o name 2>/dev/null | grep '/right-sizing'); do
      clean -n cattle-ui-plugin-system delete "$plugin" >/dev/null && ok "removed persisted extension ${plugin#*/}"
    done
  fi

  step "Browser state (not reachable from here)"
  warn "On the Dashboard tab, run in the console, then reload:"
  printf '    %s\n' "Object.keys(localStorage).filter((k) => k.startsWith('a2ui')).forEach((k) => localStorage.removeItem(k))"
}

cmd_token() {
  step "Fresh Vertex token for Liz"
  local token
  token="$(gcloud auth application-default print-access-token 2>/dev/null)" || die "gcloud application-default credentials expired: run gcloud auth application-default login"
  prak -n cattle-ai-agent-system patch secret llm-secret --type=merge \
    -p "{\"stringData\":{\"GENERIC_OPENAI_API_KEY\":\"$token\"}}" >/dev/null && ok "llm-secret patched" || die "could not patch llm-secret"
  prak -n cattle-ai-agent-system rollout restart deploy/rancher-ai-agent >/dev/null
  prak -n cattle-ai-agent-system rollout status deploy/rancher-ai-agent --timeout=180s >/dev/null && ok "rancher-ai-agent restarted" || bad "rancher-ai-agent did not become ready"
  date +%s >"$state/token-refreshed"
}

# Prints "<ready>/<desired>" for a Deployment.
ready_of() { # kube-fn ns name
  "$1" -n "$2" get deploy "$3" -o jsonpath='{.status.readyReplicas}/{.spec.replicas}' 2>/dev/null | sed 's#^/#0/#'
}

# Prints the waiting reasons of a Deployment's pods (by app label).
waiting_of() { # kube-fn ns app
  "$1" -n "$2" get pods -l "app=$3" -o jsonpath='{range .items[*]}{.status.containerStatuses[*].state.waiting.reason}{" "}{end}' 2>/dev/null
}

expect_ready() { # kube-fn ns name want label
  local got; got="$(ready_of "$1" "$2" "$3")"
  [[ "$got" == $4 ]] && ok "$5 ($got)" || bad "$5: expected $4, got ${got:-missing}"
}

expect_waiting() { # kube-fn ns app pattern label
  local got; got="$(waiting_of "$1" "$2" "$3")"
  [[ "$got" =~ $4 ]] && ok "$5 (${got// /})" || bad "$5: expected $4, got '${got// /}'"
}

# A crash-looping container is Running for a moment between restarts, so also accept "not Ready, restarted".
expect_crashing() { # kube-fn ns app label
  local got
  got="$("$1" -n "$2" get pods -l "app=$3" -o jsonpath='{range .items[*]}{.status.containerStatuses[0].ready},{.status.containerStatuses[0].restartCount},{.status.containerStatuses[0].state.waiting.reason}{" "}{end}' 2>/dev/null)"
  [[ "$got" =~ false,[0-9]+,(CrashLoopBackOff|Error) || "$got" =~ false,[1-9][0-9]*, ]] && ok "$4 ($got)" || bad "$4: expected not Ready and restarting, got '${got:-no pods}'"
}

cmd_status() {
  local name port
  step "Servers"
  for name in relay:8787 bundles:9000 dashboard:8005; do
    port="${name#*:}"; port_up "$port" && ok "${name%:*} on $port" || bad "${name%:*} not listening on $port"
  done
  port_up 9000 && { curl -fs -o /dev/null "http://127.0.0.1:9000/$liz_bundle/$liz_bundle.umd.min.js" && ok "Liz bundle served" || bad "Liz bundle not served on 9000"; }

  step "prak-2.17-a2ui"
  expect_ready prak a2ui-demo checkout '0/3' "checkout never becomes Ready"
  expect_waiting prak a2ui-demo inventory 'ImagePullBackOff|ErrImagePull' "inventory can't pull its image"
  local rev; rev="$(prak -n a2ui-demo get deploy orders -o jsonpath='{.metadata.annotations.deployment\.kubernetes\.io/revision}' 2>/dev/null)"
  [[ "$rev" == 3 ]] && ok "orders is at revision 3" || bad "orders: expected revision 3, got ${rev:-missing} (rerun reset)"
  expect_ready prak a2ui-demo notes '[1-9]*/*' "notes is serving"
  expect_ready prak a2ui-demo navidrome '[1-9]*/*' "navidrome is serving"
  expect_ready prak a2ui-shop catalog '[1-9]*/*' "catalog is serving"
  expect_crashing prak a2ui-shop payments "payments is crash-looping"
  local cert; cert="$(prak -n a2ui-shop get certificate payments-tls -o jsonpath='{.status.conditions[?(@.type=="Ready")].status}' 2>/dev/null)"
  [[ "$cert" != True ]] && ok "payments-tls is not Ready" || bad "payments-tls is Ready; it should not be"
  local views; views="$(prak get cm -A -l a2ui.rancher.io/view=true -o name 2>/dev/null | wc -l)"
  [[ "$views" == 0 ]] && ok "no saved views" || warn "$views saved views exist (fine mid-demo; reset clears them)"
  expect_ready prak cattle-ai-agent-system rancher-ai-agent '[1-9]*/*' "rancher-ai-agent is running"
  prak -n cattle-ui-plugin-system get uiplugins.catalog.cattle.io "$liz_bundle" -o name >/dev/null 2>&1 && ok "Liz is loaded (persisted Developer Load)" || bad "Liz's UIPlugin $liz_bundle is missing: Developer Load it with Persist checked"

  if [[ -f "$state/token-refreshed" ]]; then
    local age=$(( ($(date +%s) - $(cat "$state/token-refreshed")) / 60 ))
    if ((age < 45)); then ok "Liz's Vertex token refreshed $age min ago"; else warn "Liz's Vertex token refreshed $age min ago (lasts about 60): run token"; fi
  else warn "no token refresh recorded by this script: run token"; fi

  if [[ -n "${A2UI_CLEAN_KUBECONFIG:-}" ]]; then
    step "prak-2.17-a2ui-extension"
    expect_ready clean a2ui-demo checkout '0/3' "checkout never becomes Ready"
    expect_waiting clean a2ui-demo inventory 'ImagePullBackOff|ErrImagePull' "inventory can't pull its image"
    local plugins; plugins="$(clean get uiplugins.catalog.cattle.io -A -o name 2>/dev/null | sed 's#.*/##' | paste -sd, -)"
    [[ -z "$plugins" ]] && ok "no extensions installed" || bad "extensions installed: $plugins (reset removes right-sizing)"
  fi
}

case "${1:-up}" in
  up)        cmd_preflight; ((failures)) && die "preflight failed; fix the items above first"
             cmd_servers; cmd_reset; cmd_token; cmd_status ;;
  preflight) cmd_preflight ;;
  servers)   cmd_servers ;;
  reset)     cmd_reset ;;
  token)     cmd_token ;;
  status)    cmd_status ;;
  stop)      cmd_stop ;;
  -h|--help|help) sed -n '2,23p' "$0" | sed 's/^# \{0,1\}//' ;;
  *)         die "unknown command '$1' (try --help)" ;;
esac

step "Done"
((failures)) && { bad "$failures check(s) failed"; exit 1; }
ok "all checks passed"
