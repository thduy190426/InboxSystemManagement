---
trigger: always_on
description: Always refresh the Graphify knowledge graph after completing any feature, fix, or update in this project.
---

## Graphify Post-Task Auto-Update Policy

- Whenever any new feature, bug fix, refactor, schema migration, or configuration/code update is completed in `InboxSystemManagement`, **after all tests, lints, and builds pass**, run:
  ```powershell
  graphify update .
  ```
- If architectural docs or non-code files (such as `README.md`) were significantly updated and a semantic key (`GEMINI_API_KEY` / `GOOGLE_API_KEY`) or `/graphify --update` workflow is active, include them or run `graphify update .` as the final step before concluding the response.
- Do not skip `graphify update .` on code-modifying tasks unless the user explicitly instructs to skip it.
