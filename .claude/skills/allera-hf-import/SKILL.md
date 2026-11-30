---
name: allera-hf-import
description: "Discover and import Hugging Face models, datasets, Spaces, and tool skills through the Hugging Face hub or its MCP server, with license, model-card, format, and integrity checks and a receipt file. Use for any request involving Hugging Face or downloading a model or dataset. Triggers: Hugging Face، هاجينج فيس، نموذج، model، dataset، space، facehugger."
---

# Hugging Face import

## Naming
"facehugger" means **Hugging Face**. The user confirmed this (D-009). See `allera/registry/decisions.md`.

## When to use
Any request to find, download, or evaluate a model, dataset, Space, or tool skill on Hugging Face.

## Steps
1. **Discover.** Use `mcp__Hugging_Face__hub_repo_search` and `hub_repo_details` when connected. Otherwise use the `hf` CLI or the public hub API over HTTPS.
2. **Check the card.** Read the model card, the license field, the gated status, and the file list.
3. **Check the format.** Prefer `safetensors`. Treat pickle-based formats (`.bin`, `.pt`, `.pkl`) as code-executing on load: review before use.
4. **Prefer the publisher's own organization.** Community uploads need extra review.
5. **Check fit.** Compare the file size with the free disk space and the available RAM.
6. **Download** into `allera/models/`. Add that folder to `.gitignore` the first time it is used. Never commit model weights.
7. **Integrity.** Compare each file's SHA-256 with the hash published by the hub, then write a receipt file `allera/models/<name>.receipt.json` with: repo ID, commit SHA, file list, hashes, license, and date.
8. **Smoke test.** Run one fixed prompt and record latency and output. Label the output "مخرجات غير موثّقة". Do not claim quality without an evaluation set.

## Verify
- Hashes match the receipt.
- The smoke test ran and its output is recorded.

## Anti-patterns
- Loading a pickle file from an unknown uploader.
- Claiming a model is good from its name or its card alone.

## Independence (SO-7)
- The key-free path comes first. Keyed connectors are optional improvements.
- Never ask for a key or token as a condition of a core task. If a keyed connector is missing, fall back to the key-free route and say which route ran.
