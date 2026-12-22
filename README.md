# Twiggy Genie: domain layer (spec phase 3, plus cart and lifecycle logic)
Run: `npm test` (Node 22.6+) after `npm install`. Start the API with `npm start` (port 3001).

Done: G-ALG, G-SYN, G-DIET, G-EGG, G-BUD, G-HIGH, G-OPEN, confirmation flow, ETA (API-2), transitions (API-5, API-7).
Also done: eval token, search and menu endpoints, MCP server at /mcp (8 tools), order status from timestamps.
Not done: database, password login, the other REST endpoints, Genie web app, evals, deployment, G-INJ.

Data model matches dataset v1. No delivery fees or taxes are assumed.
Storage is in memory. With Postgres, placeOrder must run in a transaction with a row lock (spec section 5).

## Deploy (Render)
Push to GitHub, then Render > New > Blueprint > pick this repo (it reads render.yaml).
Live endpoints: `https://<your-service>.onrender.com/mcp` (Bearer token) and `/api/eval/token`.
Get a token: `curl -X POST <url>/api/eval/token -H 'content-type: application/json' -d '{"diet":"veg","allergens":[],"city":"Pune"}'`
Client setup: MCP Inspector or Cursor with Streamable HTTP, URL ending /mcp, header `Authorization: Bearer <token>`.
