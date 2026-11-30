#!/usr/bin/env bash
# SO-7: يشغّل نموذجاً محلياً بلا أي مفتاح أو توكن، على الحلقة المحلية فقط (127.0.0.1).
# يحتاج: llama-cpp-python[server] مثبتاً، والنموذج في allera/models/.
set -eu
DIR="$(cd "$(dirname "$0")/.." && pwd)"
MODEL="$DIR/models/qwen2.5-1.5b-instruct-q4_k_m.gguf"
PORT="${ALLERA_LLM_PORT:-8089}"
[ -f "$MODEL" ] || { echo "النموذج غير موجود: $MODEL"; exit 1; }
exec python -m llama_cpp.server --model "$MODEL" --host 127.0.0.1 --port "$PORT" --n_ctx 2048 --n_threads "${ALLERA_LLM_THREADS:-4}"
