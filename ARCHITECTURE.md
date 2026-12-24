# Architecture

One Node service (Express) serves the chat page, the REST endpoints and `/mcp`.

    Browser -> /api/chat -> Genie harness -> MCP client (in memory) -> MCP tools -> domain
    External MCP client -> /mcp ----------------------------------> MCP tools -> domain

- `packages/domain`: guardrails, search, cart, confirmation, order lifecycle, dataset loader.
- `apps/server`: HTTP, auth, MCP tools, Genie harness, web page.
- `evals`: intent runner and attack cases.

## Safety lives in code
The model can be wrong or manipulated, so rules are checked in the domain layer on every add, preview and place. Chat and external MCP clients get the same checks.

- Allergens and diet fail closed: missing or unknown data makes a dish ineligible.
- A cart can only get stricter on diet and allergens.
- Budget, opening hours and the above ₹2,000 acknowledgement are checked server side.
- A confirmation ID is random, stored hashed, tied to user, cart, version and total, single use and valid for 5 minutes.
- Restaurant descriptions are dropped at load time, so injected text in them never reaches the model.

## Approval harness
The server cannot know whether an external MCP client really asked its user. In Genie, `place_order` is also blocked until the user presses Confirm or sends a clear yes in a later message. A yes with an edit does not count.

One soft spot: `acknowledge_high_value` and `budget` are tool arguments. Genie restricts both, but an external client is trusted to send what its user said.

## Trade-offs
- Page served by the same service instead of a separate Next.js app: one deployment, faster to build.
- In-memory storage instead of Postgres: simpler, but data is lost on restart and only one instance can run. `placeOrder` is synchronous, so two calls cannot both use one confirmation. With Postgres it needs a transaction and row lock.
- Order status is computed from timestamps, so no background job is needed.
- ETA is prep time plus straight-line distance x 1.3 at 20 km/h.
- Open model on Groq: free to use, but rate limited and less reliable with multi-step tools.

## Next
Postgres, password login and profile page, cart REST endpoints, more attack tests, token streaming.
