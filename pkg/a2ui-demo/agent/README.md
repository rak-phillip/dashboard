# Run the A2UI agent in the Rancher AI Assistant (how-to)

How to make Liz, the Rancher AI Assistant, answer with A2UI surfaces from a real model, and check those answers from a script. It assumes a Rancher you can install charts on (the hack week used `prak-2.17-a2ui`, with the `a2ui-demo` namespace from `../demo-cluster`), and rancher-ai-ui running from the `task/a2ui-output-channel` branch. Why this design: SUSE vault, *2026-12-01 A2UI as the Next Version of ui-tools — Design Note*. Findings: `../docs/gap-log.md` (A22–A39).

| File | What it does |
|---|---|
| `prompt.md` | The agent's instructions: answer format, A2UI rules, buttons, layouts |
| `apply-agent.mjs` | Creates or updates the `a2ui` `AIAgentConfig` ("Rancher (A2UI)") from `prompt.md` plus the client capabilities |
| `e2e.mjs` | Sends prompts to the agent and validates each answer's `<a2ui>` block with web_core |
| `refresh-vertex-token.sh` | Puts a fresh Vertex AI token into the agent and restarts it |
| `push-mock-answer.mjs` | Queues a scripted answer in llm-mock, for testing without a model |
| `lib.mjs` | Shared helpers; loads `ws` and `@a2ui/web_core` from the dashboard's root `node_modules` |

All commands run from this folder. Download a kubeconfig for the `local` cluster from the Rancher UI and keep it outside the repository; `$KUBECONFIG_FILE` below stands for its path.

## 1. Install the agent and llm-mock

Clone both charts somewhere outside the repository, then install them the way rancher-ai-ui's CI does (`.github/scripts/deploy-rancher-ai.sh`, without its namespace delete):

```sh
➤ git clone --depth 1 https://github.com/rancher/rancher-ai-agent.git /tmp/a2ui/rancher-ai-agent
➤ git clone --depth 1 https://github.com/rancher-sandbox/rancher-ai-llm-mock.git /tmp/a2ui/rancher-ai-llm-mock
➤ export KUBECONFIG=$KUBECONFIG_FILE
➤ helm upgrade --install llm-mock /tmp/a2ui/rancher-ai-llm-mock/chart/llm-mock \
    -n cattle-ai-agent-system --create-namespace --wait
➤ helm upgrade --install ai-agent /tmp/a2ui/rancher-ai-agent/chart/agent -n cattle-ai-agent-system \
    --set global.cattle.systemDefaultRegistry=stgregistry.suse.com --set googleApiKey=empty \
    --set ollamaUrl=http://localhost:11434 --set ollamaLlmModel=ollama --set activeLlm=ollama \
    --set llmMock.enabled=true --set llmMock.url=http://llm-mock --set insecureSkipTls=true \
    --set log.level=debug --set plan.enabled=false --set planApproval.enabled=false --wait
```

## 2. Point the agent at a real model

The hack week used Gemini 2.5 Pro through Vertex AI's OpenAI-compatible endpoint, with a short-lived access token so no long-lived credential is stored in the cluster:

```sh
➤ helm upgrade ai-agent /tmp/a2ui/rancher-ai-agent/chart/agent -n cattle-ai-agent-system --reuse-values \
    --set activeLlm=generic-openai --set llmMock.enabled=false \
    --set genericOpenaiUrl=https://aiplatform.googleapis.com/v1/projects/<project>/locations/global/endpoints/openapi \
    --set genericOpenaiLlmModel=google/gemini-2.5-pro \
    --set-string genericOpenaiApiKey="$(gcloud auth application-default print-access-token)" --wait
```

> [!warning]
> The token expires after about an hour. Answers then fail; run `./refresh-vertex-token.sh $KUBECONFIG_FILE /tmp/a2ui/rancher-ai-agent/chart/agent`.

`google/gemini-4-neon` returned 403 (billing) for the hack week project after two calls (A30). Some runs end in `No generations found in stream.` before the model writes anything (A35); send the prompt again.

## 3. Create the A2UI agent

```sh
➤ node apply-agent.mjs $KUBECONFIG_FILE --dry-run   # check
➤ node apply-agent.mjs $KUBECONFIG_FILE
```

Run it again after editing `prompt.md` or `../rancher-catalog/dashboard-catalog.json`; the agent picks up the change without a restart. `--print` shows the manifest instead.

## 4. Check answers from a script

```sh
➤ node e2e.mjs $KUBECONFIG_FILE --runs 5
➤ node e2e.mjs $KUBECONFIG_FILE --show "Why isn't checkout ready?"
➤ node e2e.mjs $KUBECONFIG_FILE --runs 5 --repair         # send a rejected answer back once, as Liz does
➤ node e2e.mjs $KUBECONFIG_FILE --runs 3 --force-repair   # also after a valid answer, to test the repair turn
```

Each run opens a new chat with the `a2ui` agent in the `a2ui-demo` namespace and fails on an agent error, a missing block, invalid JSON, or any web_core validation error, printing the offending component. With `--repair`, a run passes if the answer to the repair request is valid; the request text must match `repairPrompt` in rancher-ai-ui's `components/a2ui/repair.ts`.

## 5. Use it in Liz

1. Start rancher-ai-ui: `PORT=8006 API=https://<rancher> yarn dev` in its worktree, and open `https://localhost:8006`.
2. Open Liz, pick **Rancher (A2UI)** in the agent menu under the input, and ask "What's unhealthy in this namespace?".
3. Buttons send your choice back to the agent. A fix goes through the agent's patch tool, and Liz asks you to confirm it before anything changes.
4. If a finished answer's surface fails validation, Liz sends the errors back to the agent once, shown in the chat as "Fix the generated view", and the agent answers with a corrected surface. A second failure in a row is shown as is.

To test the rendering without a model, switch back to llm-mock (`--set llmMock.enabled=true` with `--reuse-values`) and queue an answer with `node push-mock-answer.mjs $KUBECONFIG_FILE` before each prompt.

## 6. Reset or remove

```sh
# Put checkout back to its broken state after a demo fix
➤ kubectl -n a2ui-demo delete deployment/checkout service/checkout && kubectl apply -f ../demo-cluster/checkout.yaml
# The second demo namespace (cross-namespace views)
➤ kubectl -n a2ui-shop delete deployment/payments && kubectl apply -f ../demo-cluster/shop.yaml
# Remove the agent and llm-mock
➤ kubectl -n cattle-ai-agent-system delete aiagentconfig a2ui
➤ helm uninstall ai-agent llm-mock -n cattle-ai-agent-system
```
