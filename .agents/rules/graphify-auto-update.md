---
trigger: always_on
description: Always refresh the Graphify knowledge graph after completing any feature, fix, or update in this project.
---

## Graphify Post-Task Auto-Update Policy

- Whenever any new feature, bug fix, refactor, schema migration, or configuration/code update is completed in `InboxSystemManagement`, **after all tests, lints, and builds pass**, run:
  ```powershell
  graphify update .
  ```
- On Windows environments where WMI (`winmgmt`) hangs inside Python 3.12's `platform._wmi_query()` (causing `graphify update .` to stall indefinitely without writing a `.rebuild.lock` file), run the WMI-safe command with hash-seed pinning and auto-refresh disabled:
  ```powershell
  $env:GRAPHIFY_NO_AUTO_REFRESH = '1'
  $env:PYTHONHASHSEED = '0'
  $env:GRAPHIFY_MAX_WORKERS = '1'
  python -u -c "import platform, sys; platform._wmi_query = lambda *a, **k: (_ for _ in ()).throw(OSError('WMI bypassed')); sys.argv=['graphify','update','.']; import graphify.__main__ as m; m.main()"
  ```
- If `graphify-out/.rebuild.lock` exists and no active `graphify` process owns it, remove the stale lock file before re-running.
- If architectural docs or non-code files (such as `README.md`) were significantly updated and a semantic key (`GEMINI_API_KEY` / `GOOGLE_API_KEY`) or `/graphify --update` workflow is active, include them or run `graphify update .` as the final step before concluding the response.
- Do not skip updating Graphify on code-modifying tasks unless the user explicitly instructs to skip it.
