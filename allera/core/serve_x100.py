"""Compatibility entrypoint; delegates only to the canonical local service."""
from __future__ import annotations

import os

from gen7_serve import app


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("ALLERA_PORT", "8731"))
    if not 1 <= port <= 65_535:
        raise SystemExit("ALLERA_PORT must be between 1 and 65535")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
