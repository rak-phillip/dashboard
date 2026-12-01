#!/bin/bash
# Put a fresh Vertex AI access token (valid about an hour) into rancher-ai-agent and restart it.
# Usage: refresh-vertex-token.sh <kubeconfig> <rancher-ai-agent chart dir>
set -euo pipefail

if [ $# -ne 2 ]; then
  echo "Usage: $0 <kubeconfig> <rancher-ai-agent chart dir>" >&2
  exit 2
fi

export KUBECONFIG=$1
CHART=$2
TOKEN=$(gcloud auth application-default print-access-token)

helm upgrade ai-agent "$CHART" -n cattle-ai-agent-system --reuse-values \
  --set-string genericOpenaiApiKey="$TOKEN" --wait --timeout 3m >/dev/null
# The Deployment has no checksum annotation, so a changed Secret alone doesn't restart the pod.
kubectl -n cattle-ai-agent-system rollout restart deploy/rancher-ai-agent
kubectl -n cattle-ai-agent-system rollout status deploy/rancher-ai-agent --timeout=3m
echo "Token refreshed at $(date '+%H:%M'); it expires in about an hour."
