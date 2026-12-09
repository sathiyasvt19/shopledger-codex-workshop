# Models and tools

## Model

The available session record does not expose an exact model identifier or version. Runtime instructions identify the agent as Codex based on GPT-6, but a more specific model name is **not recorded**. No model name is inferred for this pack.

## Tools used

- **Codex command execution** (`functions.exec` and `exec_command`) for shell commands and local checks.
- **Patch editing** (`apply_patch`) for project-file changes.
- **Git CLI** for inspection, staging, commit creation, history rebuilding, remote configuration, and push verification.
- **GitHub CLI** (`gh`) for authentication checks, repository creation, and remote verification.
- **Node.js test runner** (`node --test`) for the three test suites; Node.js also ran the server smoke check.
- **npm** to install dependencies already declared in `package.json`, without changing the manifest or creating a lockfile.
- **Python standard library** for redacted integrity checks and evidence-file generation.

No delegated agents or screenshot-generation tools were used. No genuine screenshot files were available in the reviewed workspace/session artifacts.
