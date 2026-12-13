# Remaining live checks

- Run the hosted chat, Plan, Act and fleet checks for OpenAI, Anthropic and OpenRouter with authorized credentials.
- Retry the Gemini catalog and generation checks when quota is available. The endpoint returned HTTP 429.
- Check streamed text and reasoning where supported, one native tool request in each task mode and a completed fleet turn. Observe any real Retry-After response and key rotation without deliberately exhausting quota.

Set `ORBIT_VERIFY` to one of `openai`, `anthropic`, `openrouter` or `google` for each run of `npx vitest run test/live-provider.test.ts`. The credential variable names are listed in that file. Set `ORBIT_TEST_MODEL` if the account requires a different model. Check that the selected provider ran instead of being skipped. Record outcomes only.
