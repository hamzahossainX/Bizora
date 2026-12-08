# Grounded AI assistant (tools, Graph RAG, knowledge retrieval)

The business assistant (`POST /api/businesses/<id>/ai/assistant/query/`) answers only from the business's own
data. The language model never sees the database directly and never writes anything: it calls read-only,
tenant-scoped tools whose results are computed by deterministic queries, and it must cite them (`[S1]`, `[S2]`).

## Flow

```
question ─► ai_assistant.ask_business_assistant
             └─► ai_agent.answer_question
                  ├─ Groq configured ─► tool-calling loop (llm_gateway.chat_with_tools)
                  │                      model picks tools ─► ai_tools.run_tool ─► JSON result (source S<n>)
                  │                      ≤4 rounds, ≤8 tool calls, 60 s deadline, final round forces an answer
                  ├─ tool turn rejected / transport error ─► pre-retrieval: tools chosen by keywords,
                  │                      results passed in one prompt via the normal gateway
                  ├─ rate limited ─► honest "try again in N s" message (short Retry-After is waited, ≤8 s total)
                  └─ no provider ─► fallback text; the retrieved sources are still returned
```

The answer, model, token usage, mode and the list of sources (tool, arguments, as-of time) are stored on the
`AiMessage` (`context_reference.sources`, `response_metadata`) and returned to the UI, which lists them under
the answer in AI Studio.

## Tools (`app/services/ai_tools.py`)

| Tool | Data |
| --- | --- |
| `business_overview` | currency, timezone, record counts, latest KPI snapshots |
| `sales_summary` | orders by status, revenue (excl. cancelled/failed/refunded), AOV, previous period; `period` = `this_month` / `last_month` / `rolling` (`days`) |
| `top_products` | best sellers by units or revenue |
| `product_lookup` | price, stock, variants, sales, buyers (masked), how orders arrived (website source / sales channel) |
| `delivery_summary` | shipments by status and courier, success rate, delivery time, charges |
| `support_summary` | conversations by channel/status/priority, open load, resolution time |
| `marketing_summary` | campaign spend/conversions/ROAS (platform reported), traffic sources, funnel, cart abandonment |
| `customer_lookup` | one customer's orders, value, products, conversations — never contact details |
| `order_lookup` | order items, payments, shipments, status history |
| `facts_and_issues` | verified facts and open business issues |
| `search_knowledge` | policies/memories and document chunks (hybrid vector + keyword when embeddings exist) |
| `explore_relationships` | Graph RAG: bounded traversal of the business graph around a customer, order, product or campaign, returned as triples |

Guarantees: arguments are validated against the schema (unknown arguments, out-of-range windows and bad types
are rejected back to the model); every query is filtered by the business; results are capped at 12 000
characters; failures return `{"ok": false}` without internals. Customers appear as `Customer #<id>` unless
`BIZORA_AI_SHARE_CUSTOMER_NAMES=true`; phone numbers and emails are never returned. Tool output is passed to the
model as untrusted data, and the system prompt forbids following instructions inside it.

## Graph RAG

The persisted graph (`GraphNode`/`GraphEdge`) is refreshed by `manage.py run_intelligence` (skip with
`--skip-graph`) after relationships are reconciled. `explore_relationships` resolves the entity, traverses
both directions to depth ≤ 3 (≤150 nodes), and returns compact triples such as
`ORDER:NOK-000001 (status=DELIVERED) -[CONTAINS_PRODUCT]-> PRODUCT:Jamdani Handloom Saree`. If the entity is
not yet in the graph the tool says so instead of guessing.

## Knowledge embeddings

Groq has no embeddings API, so embeddings use any OpenAI-compatible `/embeddings` endpoint
(`BIZORA_EMBEDDING_URL`, `BIZORA_EMBEDDING_API_KEY`, `BIZORA_EMBEDDING_MODEL`, `BIZORA_EMBEDDING_DIMENSIONS`).
Run `manage.py index_knowledge --all` (idempotent; only missing chunks are embedded). Without a provider,
`search_knowledge` is keyword-only and reports `"retrieval": "keyword"` — no vectors are faked.

## Operations

* Groq free tier has a low tokens-per-minute limit; one answer uses roughly 3–6k tokens. Several keys can be
  set in `GROQ_API_KEYS` for failover, or use a paid tier for production traffic.
* Keep `run_intelligence` scheduled (e.g. hourly) so KPIs and the graph stay fresh.
* Store policies (refund, delivery, exchange) as Business Memory or knowledge documents; the assistant says
  plainly when a policy has not been recorded.
