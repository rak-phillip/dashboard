# Run the A2UI agent in the Rancher AI Assistant (how-to)

Use this guide to make Liz, the Rancher AI Assistant, answer with A2UI surfaces from a real model and validate those answers from a script. Prerequisites: a Rancher instance where you can install charts (the hack week used `prak-2.17-a2ui`, with the `a2ui-demo` namespace from `../demo-cluster`), and rancher-ai-ui running from the `task/a2ui-output-channel` branch. For design rationale, see *2026-12-01 A2UI as the Next Version of ui-tools — Design Note* in the SUSE vault. For findings, see `../docs/gap-log.md` (A22–A39).

| File | What it does |
|---|---|
| `prompt.md` | Defines the agent's instructions: answer format, A2UI rules, buttons, and layouts |
| `apply-agent.mjs` | Creates or updates the `a2ui` `AIAgentConfig` ("Rancher (A2UI)") from `prompt.md` and the client capabilities |
| `e2e.mjs` | Sends prompts to the agent and validates each answer's `<a2ui>` block with web_core |
| `refresh-vertex-token.sh` | Updates the agent with a fresh Vertex AI token and restarts it |
| `push-mock-answer.mjs` | Queues a scripted answer in llm-mock for testing without a model |
| `lib.mjs` | Provides shared helpers and loads `ws` and `@a2ui/web_core` from the dashboard's root `node_modules` |

Run all commands from this directory. Download a kubeconfig for the `local` cluster from the Rancher UI and store it outside the repository. In the commands below, `$KUBECONFIG_FILE` refers to its path.

## 1. Install the agent and llm-mock

Clone both charts outside the repository at the commits the hack week ran, then install them the same way rancher-ai-ui's CI does (`.github/scripts/deploy-rancher-ai.sh`, without deleting the namespace):

```sh
➤ git clone https://github.com/rancher/rancher-ai-agent.git /tmp/a2ui/rancher-ai-agent
➤ git -C /tmp/a2ui/rancher-ai-agent checkout c5bdfe0a0dbcac804e4e95456ad84c2e4e127392
➤ git clone https://github.com/rancher-sandbox/rancher-ai-llm-mock.git /tmp/a2ui/rancher-ai-llm-mock
➤ git -C /tmp/a2ui/rancher-ai-llm-mock checkout afc645c8af4441781c61f9478f19de24e72f216e
➤ export KUBECONFIG=$KUBECONFIG_FILE
➤ helm upgrade --install llm-mock /tmp/a2ui/rancher-ai-llm-mock/chart/llm-mock \
    -n cattle-ai-agent-system --create-namespace --wait
➤ helm upgrade --install ai-agent /tmp/a2ui/rancher-ai-agent/chart/agent -n cattle-ai-agent-system \
    --set global.cattle.systemDefaultRegistry=stgregistry.suse.com --set googleApiKey=empty \
    --set ollamaUrl=http://localhost:11434 --set ollamaLlmModel=ollama --set activeLlm=ollama \
    --set llmMock.enabled=true --set llmMock.url=http://llm-mock --set insecureSkipTls=true \
    --set log.level=debug --set plan.enabled=false --set planApproval.enabled=false --wait
```

What the hack week ran on `prak-2.17-a2ui` (Rancher v2.17.0-head, read back on 2026-12-07 before the instance was torn down):

| Piece | Version |
|---|---|
| `rancher-ai-agent` chart | `rancher-ai-agent-0.1.0` at `c5bdfe0` (2026-11-27), release `ai-agent` |
| Agent image | `stgregistry.suse.com/rancher/rancher-ai-agent:v1.2.0-alpha.12` |
| MCP server image | `stgregistry.suse.com/rancher/rancher-ai-mcp:v1.2.0-alpha.8` |
| `llm-mock` chart | `llm-mock-0.1.0` at `afc645c` (2026-11-17), image `docker.io/rancher/rancher-ai-llm-mock:v1.2.4` |
| Liz UI | rancher-ai-ui `task/a2ui-output-channel`, built as `rancher-ai-ui-1.2.0-dev.6` and Developer Loaded with Persist checked |

After step 2, the release's values were these (keys omitted):

```yaml
activeLlm: generic-openai
genericOpenaiLlmModel: google/gemini-2.5-pro
genericOpenaiUrl: https://aiplatform.googleapis.com/v1/projects/<project>/locations/global/endpoints/openapi
global:
  cattle:
    systemDefaultRegistry: stgregistry.suse.com
insecureSkipTls: true
llmMock:
  enabled: false
  url: http://llm-mock
log:
  level: debug
ollamaLlmModel: ollama
ollamaUrl: http://localhost:11434
plan:
  enabled: false
planApproval:
  enabled: false
```

## 2. Point the agent at a real model

The hack week used Gemini 2.5 Pro through Vertex AI's OpenAI-compatible endpoint with a short-lived access token, avoiding long-lived credentials in the cluster:

```sh
➤ helm upgrade ai-agent /tmp/a2ui/rancher-ai-agent/chart/agent -n cattle-ai-agent-system --reuse-values \
    --set activeLlm=generic-openai --set llmMock.enabled=false \
    --set genericOpenaiUrl=https://aiplatform.googleapis.com/v1/projects/<project>/locations/global/endpoints/openapi \
    --set genericOpenaiLlmModel=google/gemini-2.5-pro \
    --set-string genericOpenaiApiKey="$(gcloud auth application-default print-access-token)" --wait
```

> [!warning]
> The token expires after about an hour, causing answers to fail. To refresh it, run `./refresh-vertex-token.sh $KUBECONFIG_FILE /tmp/a2ui/rancher-ai-agent/chart/agent`.

`google/gemini-4-neon` returned 403 (billing) for the hack week project after two calls (A30). Some runs end with `No generations found in stream.` before the model writes anything (A35). If that happens, send the prompt again.

## 3. Create the A2UI agent

```sh
➤ node apply-agent.mjs $KUBECONFIG_FILE --dry-run   # check
➤ node apply-agent.mjs $KUBECONFIG_FILE
```

Re-run the script after editing `prompt.md` or `../rancher-catalog/dashboard-catalog.json`. The agent picks up the change without a restart. Pass `--print` to show the manifest instead.

## 4. Check answers from a script

```sh
➤ node e2e.mjs $KUBECONFIG_FILE --runs 5
➤ node e2e.mjs $KUBECONFIG_FILE --show "Why isn't checkout ready?"
➤ node e2e.mjs $KUBECONFIG_FILE --runs 5 --repair         # send a rejected answer back once, as Liz does
➤ node e2e.mjs $KUBECONFIG_FILE --runs 3 --force-repair   # also after a valid answer, to test the repair turn
```

Each run opens a new chat with the `a2ui` agent in the `a2ui-demo` namespace. A run fails on an agent error, a missing block, invalid JSON, or any web_core validation error, and prints the offending component. With `--repair`, a run passes if the reply to the repair request is valid. The repair request text must match `repairPrompt` in rancher-ai-ui's `components/a2ui/repair.ts`.

## 5. Use it in Liz

1. Start rancher-ai-ui from its worktree with `PORT=8006 API=https://<rancher> yarn dev`, then open `https://localhost:8006`.
2. Open Liz, select **Rancher (A2UI)** from the agent menu below the input, and ask, "What's unhealthy in this namespace?"
3. Click a button to send your choice back to the agent. Fixes and creates open Dashboard's own review with a Kubernetes dry run, and nothing changes until you confirm.
4. If a finished answer's surface fails validation, Liz sends the errors back to the agent once (shown in the chat as "Fix the generated view"), and the agent responds with a corrected surface. Liz shows a second consecutive failure as is.

To test rendering without a model, switch back to llm-mock (`--set llmMock.enabled=true --set activeLlm=ollama` with `--reuse-values`; the agent ignores the mock while `activeLlm` is `generic-openai`), then run `node push-mock-answer.mjs $KUBECONFIG_FILE` to queue an answer before each prompt.

## 6. Reset or remove

```sh
# Put checkout back to its broken state after a demo fix
➤ export KUBECONFIG=$KUBECONFIG_FILE
➤ kubectl -n a2ui-demo delete deployment/checkout service/checkout && kubectl apply -f ../demo-cluster/checkout.yaml
# The second demo namespace (cross-namespace views)
➤ kubectl -n a2ui-shop delete deployment/payments && kubectl apply -f ../demo-cluster/shop.yaml
# Remove the agent and llm-mock
➤ kubectl -n cattle-ai-agent-system delete aiagentconfig a2ui
➤ helm uninstall ai-agent llm-mock -n cattle-ai-agent-system
```
