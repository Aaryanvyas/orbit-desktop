# Handoff: what is left

Branch `orbit/unified-desktop`, PR #1 (open, not merged). Latest pushed checkpoint: `e063840`. Typecheck, lint, 473 tests (25 live-provider tests skipped without keys) and the production build pass on it.

## Left to do, in order

1. **Live hosted-provider verification.** Gemini returned HTTP 429 and the other three hosted credentials were unavailable. Follow the provider checklist in `docs/ASTRA-TASK.md`, section 1.
2. **PR #1 review for bugs and security.** Pairing, Fleet permissions, MCP launch, key isolation and redaction, hooks, and approvals. Not done. Start with `src/main/bridge/privacy.ts`, `src/main/fleet/service.ts` and `src/main/mcp/registry.ts`.
3. **Polish pass.** Run the app, screenshot every screen, and fix what is off. Scope is in `docs/ASTRA-TASK.md`, section 9.
4. **Windows installer for 0.3.0, release notes and a short README with dark screenshots.** Not started. Confirm with the owner before building anything that will be published.
5. **Merge PR #1 into `main`.** Not done. The owner's earlier instruction was no merge and no release. Needs the owner's confirmation.

## Done in the last checkpoint

- Uncommitted work from the previous session is committed (`e063840`).
- Privacy scan, read only: no personal names, local user paths or keys in tracked or new files. All 25 branch commits use the orcaonmars noreply identity. Two expected hits: a third-party copyright line in a bundled license file, and product names (CLAUDE.md and Claude Code) in the parity docs.
- No history rewrite was needed.

## Other open work

`docs/ASTRA-TASK.md` holds the full list: continuity end-to-end tests, rules toggles, reasoning effort, hooks, fork and export, queued follow-ups, notifications, allow/ask/deny rules, and the Android fleet screen (on a separate feature branch in the Android repo).
