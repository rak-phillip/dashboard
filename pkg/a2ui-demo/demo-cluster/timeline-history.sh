#!/usr/bin/env bash
# Builds the change timeline demo's history on a throwaway cluster: see timeline.yaml.
# Usage: ./timeline-history.sh <kubeconfig> [pause-seconds]   (default pause: 60)
set -euo pipefail

export KUBECONFIG="${1:?usage: timeline-history.sh <kubeconfig> [pause-seconds]}"
pause="${2:-60}"
here="$(cd "$(dirname "$0")" && pwd)"
ns=a2ui-demo

step() { printf '%s  %s\n' "$(date +%T)" "$*"; }

step "starting over: deleting orders and orders-config"
kubectl -n "$ns" delete deployment/orders configmap/orders-config --ignore-not-found
kubectl apply -f "$here/timeline.yaml"
kubectl -n "$ns" rollout status deploy/orders --timeout=120s
step "revision 1 is healthy"

sleep "$pause"
step "revision 2: ORDERS_BATCH_SIZE 25 -> 50 (a good rollout)"
kubectl -n "$ns" set env deploy/orders ORDERS_BATCH_SIZE=50
kubectl -n "$ns" annotate deploy/orders kubernetes.io/change-cause="raise batch size to 50" --overwrite
kubectl -n "$ns" rollout status deploy/orders --timeout=120s

sleep "$pause"
step "config: orders-config LOG_LEVEL info -> debug (no rollout)"
kubectl -n "$ns" patch configmap/orders-config --type=merge -p '{"data":{"LOG_LEVEL":"debug"}}'

sleep "$pause"
step "revision 3: probes move to 8081 (the bad rollout)"
kubectl -n "$ns" patch deploy/orders --type=json -p '[
  {"op":"replace","path":"/spec/template/spec/containers/0/readinessProbe/httpGet/port","value":8081},
  {"op":"replace","path":"/spec/template/spec/containers/0/livenessProbe/httpGet/port","value":8081}
]'
kubectl -n "$ns" annotate deploy/orders kubernetes.io/change-cause="move health checks to the admin port" --overwrite
step "done: revision 3 never becomes ready; its pod restarts while revision 2 keeps serving"
