# @fleqi/llm — A2.1 spike record (TD-1-15)

Checked on 2026-11-27 by W-core (LN-04) against the Claude docs and the installed `@anthropic-ai/sdk@1.14.0` type definitions and source. **No live API call was made.** Every fact below comes from documentation or SDK source. The TD-1-13 preflight must confirm the served behaviour.

## Sources

| Topic | URL |
|---|---|
| Pricing | https://platform.claude.com/docs/en/about-claude/pricing |
| Structured outputs | https://platform.claude.com/docs/en/build-with-claude/structured-outputs |
| Effort | https://platform.claude.com/docs/en/build-with-claude/effort |
| Stop reasons | https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons |
| Refusals | https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback |
| Tool choice | https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools |
| Token counting | https://platform.claude.com/docs/en/build-with-claude/token-counting |
| Batch | https://platform.claude.com/docs/en/build-with-claude/batch-processing |
| Prompt caching | https://platform.claude.com/docs/en/build-with-claude/prompt-caching |
| Errors and retries | https://platform.claude.com/docs/en/api/errors |

## Verified API shapes

- **Structured output:** `output_config.format = { type: "json_schema", schema }`. The JSON arrives in a text block. The API returns 400 if Citations is used with it. Prefill is incompatible. Per-request limits: 20 strict tools, 24 optional parameters and 16 union-typed parameters across all strict schemas. Above that the API returns "Schema is too complex". Enum and const casing is **not guaranteed**.
- **Effort:** `output_config.effort` takes `low | medium | high | xhigh | max`, and all five work on Opus, Sonnet and Haiku 5.5. **API defaults:** Opus 5.5 = medium, Haiku 5.5 = medium, Sonnet 5.5 = high. Changing the top-level effort between requests can invalidate the cache. Opus 5.5 thinking is always on. `thinking: {type: "disabled"}` returns 400 on Opus 5.5. The adapter never sends `thinking`, and it always sends `effort`.
- **Prompt caching:** a block-level `cache_control: { type: "ephemeral", ttl?: "5m" | "1h" }` sets a cache breakpoint. A request can have at most 4 breakpoints, or the API returns 400. The minimum cacheable prefix is **512 tokens** on Opus, Sonnet and Haiku 5.5. A shorter prefix is silently not cached, so both cache usage fields read 0. Changing `tool_choice` invalidates cached message blocks.
- **Usage:** `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, `cache_creation.{ephemeral_5m_input_tokens, ephemeral_1h_input_tokens}` and `output_tokens_details.thinking_tokens`. Thinking tokens are part of `output_tokens`, which is the billed figure. The adapter maps `thinking_tokens` to the domain `LlmUsage.thinking_tokens`.
- **count_tokens:** `POST /v1/messages/count_tokens` accepts model, system, messages, tools, tool_choice and output_config, and returns `{ input_tokens }`. It is free and has its own rate limit. The count is an estimate, and caching is not applied.
- **stop_reason values:** `end_turn`, `max_tokens`, `stop_sequence`, `tool_use`, `pause_turn`, `refusal` and `model_context_window_exceeded`. The adapter maps them as follows: `end_turn` and `stop_sequence` become complete; `tool_use` becomes tool_use; `max_tokens` and `model_context_window_exceeded` become **cut_off**; `refusal` becomes **E_REFUSAL**; anything else becomes E_SCHEMA_VIOLATION.
- **Refusal:** the API returns HTTP 200 with `stop_reason: "refusal"` and `stop_details: { type, category, explanation }`. The category is one of `cyber | bio | frontier_llm | reasoning_extraction | general_harms | null`. Tokens are billed for most categories, so the adapter writes a ledger line before it returns E_REFUSAL. The server-side `fallbacks` beta can switch models, so it is **never** sent.
- **Forced tool_choice:** `any` and `tool` return **400 on Opus 5.5 and Sonnet 5.5** (also Fable/Mythos 5.1–5.2). Haiku 5.5 *accepts* forced tool use but then skips thinking. LLMPort cannot express it on any alias. The adapter sends `tool_choice: {type: "auto"}` only when tools are present, and always sets `strict: true` on tools.
- **Batch:** `custom_id` must match `^[a-zA-Z0-9_-]{1,64}$`. `processing_status` is `in_progress | canceling | ended`. Result types are `succeeded | errored | canceled | expired`, and only `succeeded` is billed. Results come back in any order. Data is kept for 29 days. `DELETE` works only after processing, so cancel first. The batch price is 50% off and stacks with caching.
- **Errors:** 429 `rate_limit_error`, 500 `api_error` and 529 `overloaded_error`; a 503 overloaded response counts as 5xx. Honour `retry-after` and `x-should-retry: false`. A **spend-cap 429 has no `retry-after` and keeps failing.** The request ID is in the `request-id` header.

## SDK 1.14.0 facts that shaped the adapter

1. **The SDK retries by default** (`maxRetries` 2, 0.5–8 s backoff). The adapter sets `maxRetries: 0` so the plan's own policy is the only one: 2 s → 4 s → 8 s, capped at 30 s, 3 retries, same model. Without this, one call could make up to 12 attempts.
2. The SDK reads `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_LOG` from the environment. The adapter pins `baseURL`, passes the key explicitly (so the environment and profiles are not read) and sets `logLevel: "off"`.
3. The SDK sends the key as `Authorization: Bearer <key>`, not `x-api-key`. It sends the header `anthropic-version: 2026-10-21`.
4. **SDK `APIError.message` contains the response body verbatim.** A test showed that a body echoing the key leaks it through `message`. The adapter builds error text only from status, `type`, `error_code` and the request ID, each limited to `[A-Za-z0-9_.:-]`, and then redacts the key as well.
5. For a non-streaming request with no explicit timeout, the SDK throws locally when `max_tokens` is above about 21,333. The adapter always passes a timeout (10 min by default). Long outputs at high effort may need streaming. That is open for A6.

## Findings that change the plan or the brief

- **Cache read is 0.05×, not 0.1×,** on Opus 5.5 and Sonnet 5.5. Haiku 5.5 uses 0.1×. The brief said 0.1×. TT §5.1 rule 3 and §19 already say 0.05×. The registry stores the multiplier per model.
- **Haiku 5.5 has a second price tier.** When the prompt is over 100k tokens, cache reads and writes included, the whole request is billed at $0.50/$2.50. The registry caps `small` at 100k prompt tokens and fails closed with E_BUDGET_EXCEEDED.
- **Opus 5.5's API default effort is medium.** Every request therefore sends effort explicitly, as TT rule 9 already requires.
- **`reasoning_extraction` refusals:** an output schema with a field that asks for step-by-step reasoning can be refused. This is a prompt-authoring rule for `packages/prompts` and the Critic (C): use short "explanation" or "grounds" fields, never "reasoning".
- **Enum casing:** domain validators should not use enum values that differ only in case.
- **Cache minimum:** a stable prefix shorter than 512 tokens is never cached. The A6 cache check should assert non-zero cache usage on the second call.
- **Generating JSON Schema from zod:** the SDK ships `@anthropic-ai/sdk/helpers/zod` (`zodOutputFormat`), with peer `zod ^3.25 || ^4`. It may make a separate zod-to-JSON-schema dependency unnecessary. Not tested here; that decision belongs to the prompts lane and LN-01.
