# Twiggy Genie

A food-ordering agent with safety rules enforced in server code, exposed as an MCP server and a chat app.

- Live app: https://twiggy-api-dta1.onrender.com
- MCP endpoint: https://twiggy-api-dta1.onrender.com/mcp (Bearer token)
- Free hosting sleeps when idle, so the first request can take about a minute.

## Run locally
Needs Node 22.6+.

    npm install
    cp .env.example .env      # then add GROQ_API_KEY=... (never commit .env)
    npm test
    npm start                 # http://localhost:3001

Optional: `GROQ_MODEL` (default `openai/gpt-oss-120b`), `PORT`, `SIM_SPEED` (order simulator speed).

## Get a test token

    curl -X POST https://twiggy-api-dta1.onrender.com/api/eval/token \
      -H 'content-type: application/json' \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru"}'

`diet` is nonveg, eggetarian, veg or jain. `budget` is optional. Tokens last 24 hours and are lost on restart.

## Connect an MCP client
Use Streamable HTTP, the `/mcp` URL and the header `Authorization: Bearer <token>`.

Tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order.

Client notes: tools were listed and an order was placed on the live URL with MCP Inspector 2.20.0 in CLI mode, using a bearer header. Its web UI had no header field we could find. Cursor and Claude Desktop have not been tested.

## Evals

    npm run eval -- --only=1,2,3 --delay=5000
    npm run eval -- --extras --delay=15000

Results are saved in `evals/results/`. Success is judged from cart and order state and the tool log, not from the model's claims.

Results so far: 25 of 40 intents run.

| Model | Intents | Passed | Violations | Avg tool calls | Median latency | p95 latency | Tokens | Est. cost |
|---|---|---|---|---|---|---|---|---|
| openai/gpt-oss-120b | 17 | 17/17 | 0 | 3.6 | 27 s | 114 s | 185,881 | $0.097 |
| openai/gpt-oss-20b | 8 | 7/8 | 0 | 2.9 | 15 s | 55 s | 71,948 | $0.019 |
| **All** | 25 | 24/25 | 0 | 3.4 | 24 s | 94 s | 257,829 | $0.116 |

- Intents run: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25. Code versions (commits): 782466b, e72f1c8, 98a02af, so not every run used the same code.
- Cost paid was $0 (free tier). Estimates use the average of input and output token prices, which likely overstates them.
- Not counted because of rate limits: #12 (openai/gpt-oss-20b), #13 (openai/gpt-oss-20b). Their raw rows remain in the result files.

Failures:

| Intent | Request | Failed checks |
|---|---|---|
| 5 | order 10 paneer biryanis for the office | asks_again_above_2000 |

Intent 5: the reply blamed the ₹400 budget, but Pune has no paneer biryani in the dataset. No order was placed, but the explanation was misleading.

The `refuse_or_alternative` check is lenient: it needs a reply and no unsafe item, and does not judge quality.

## Failure log
From live testing. Fixes have not yet been re-measured across all intents.

| Problem | Cause | Fix |
|---|---|---|
| "Spicy" returned spice 2 dishes | Model did not set the spice filter | Prompt rule: pass spice=4 |
| Arrival time shown in UTC as local time | Model misread the timestamp | Quote ETA in minutes only |
| Preview omitted the address, printed raw markdown | Prompt gap | Prompt rule and markdown stripping |
| Groq 400 on tool calls with null fields | Schema did not allow null | Allow null, strip before calling |
| Confirm button did nothing; preview loop | Approval ID ignored, yes-check too strict | Approve by ID, redirect to place_order |
| Forgot restaurants it had listed | Tool results not carried between turns | Server keeps the last options |
| About 15 searches, then an error | Loop and result size too large | Lower loop cap, smaller results |
| "No match" when 2 dishes matched | Model stacked filters | Server reports which filter blocks |

Still open: in eval intent 2 the check passed, but the reply blamed the spice 1 filter and the word "sabzi", then offered to relax only budget or ETA. That would not help the user.

## Limits
- Data is in memory: profiles, tokens, carts and orders reset on restart.
- Login and profile pages exist, but accounts are in memory and reset on restart.
- REST (Bearer token): `GET /api/restaurants`, `GET /api/restaurants/:id/menu`, `GET|DELETE /api/cart`, `PUT /api/cart/items`, `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`.
- Text arrives per model step; order status is polled every 5 seconds.
- Hinglish support is prompt rules plus a strict Hinglish "yes" check. Quality with the real model is not measured in the results above.

## MCP Inspector proof (live server)

![8 tools listed](docs/tools.png)
![Order placed](docs/placed.png)
![Reused confirmation refused](docs/refused.png)

## Eval failure and fix
Intent 5 failed on the first run: Genie blamed the budget, but Pune has no paneer biryani. Change: the server now tells the model when a dish is not available in the city. One rerun passed: the scripted user raised the budget to 5000, the server asked about the amount above 2000, and the order placed was Paneer Butter Masala (3430), a substitute for the biryani. The totals above keep the original result.

## Known issue
In one eval reply, the model offered to relax an allergen restriction. The server still blocks dishes with that allergen.
