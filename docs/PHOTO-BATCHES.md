# One reviewed photo run

A draft stays on the PC. An ordinary send still allows ten files and 12 MiB of normalized images. A separate photo review can authorize **one exact sequence**, not a larger upload, a provider fallback, or permission for future turns.

- Allow 11–500 normalized images in draft order, at most 200 MiB total. Fill each request up to ten images or 12 MiB, whichever comes first. A single oversized photo blocks the review. The question is limited to 4 KiB of UTF-8 text.
- Bind the one-use, five-minute preview to the chat, ordered file IDs and content digests, question, connection, model, context, effort and request ranges. A connection change also revokes the in-memory generation. No credential is part of the receipt.
- Send the question with each group, never paths, thumbnails, prior turns, personal context or tools. Require a complete stream and one numbered note per photo. Send **one** final text request with that question and those notes. Each request may be billed, even if interrupted.
- Keep one request in flight. Each has a two-minute timeout, no redirects, retries or automatic recovery. Stop, receipt mismatch, unconfirmed output, size limit or revocation ends the run. A partially sent request may have reached the provider. A count is confirmation of returned notes, not proof of their accuracy.
- Use high detail with a conservative 10,000-token reserve per image (longest dimension at most 2048 pixels), plus the question, 4096 tokens of framing headroom and up to 8192 completion tokens per read. Reserve 16,384 completion tokens for the final answer. Use UTF-8 bytes as an upper bound for text tokens and cap effective context at the lower of the configured size and 200,000. Stop rather than truncate notes or add requests.

## Desktop review

In Chat, add a question and a photo-only selection. **Review batches** shows the saved connection, provider, model, host, exact question and a disclosure of every numbered range. **Cancel** revokes the review without sharing anything. **Send all N requests** approves the reads and the text synthesis together. The progress ring counts returned notes; the text shows the group in flight. The ordinary Send button is still unavailable for an oversized draft.

The chat records local-only turns, not a continuation bookmark. Before each dispatch the saved receipt reflects the previous acknowledged count and the next uncertain range. A new opening does not replay an interrupted run. Only a complete final answer can resolve numbered photo links against its own adjacent reviewed set. On Stop, read failure or a declined synthesis, confirmed notes remain in the chat when available.

## If the final answer is declined

The photo review never lets a second service see the images. If you enabled **Provider relay** and the first service explicitly declines the final text request, Orbit may offer a separate review. Check the destination, instructions, question and numbered notes. The notes can contain private details from your photos.

**Share once** sends that text for one more answer, which may cost money. Another service needs a new review. **Cancel** keeps the confirmed notes in chat without sharing them. An interrupted image batch or an uncertain reply never triggers this offer.

## Capability check

Only direct chat completions at `api.openai.com/v1` with the following exact IDs are included. The provider's model pages list image input, streaming, structured output, at least 400,000 tokens of context and 128,000 maximum output tokens:
[gpt-5-mini](https://developers.openai.com/api/docs/models/gpt-5-mini),
[gpt-5.4-mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini),
[gpt-5.4](https://developers.openai.com/api/docs/models/gpt-5.4),
[gpt-5.5](https://developers.openai.com/api/docs/models/gpt-5.5) and
[gpt-6.3-astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra).
See also the [image sizing rules](https://developers.openai.com/api/docs/guides/images-vision?api-mode=chat). Recheck these capabilities and the request limits before adding a provider or alias. A saved model name alone cannot establish support for a different endpoint.

`npm test -- test/photo-batches.test.ts` uses only synthetic inputs and an in-process fake transport. It checks ordering, request counts, budget limits, cancellation, revocation, partial results, and a 200-photo run with 20 reads and one text request. It does not test a live account.
