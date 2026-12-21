# Twiggy Genie: domain layer (spec phase 3, plus cart and lifecycle logic)
Run: `npm test` (Node 22.6+) after `npm install`. Start the API with `npm start` (port 3001).

Done: G-ALG, G-SYN, G-DIET, G-EGG, G-BUD, G-HIGH, G-OPEN, confirmation flow, ETA (API-2), transitions (API-5, API-7).
Also done: eval token, search and menu endpoints.
Not done: database, password login, the other REST endpoints, MCP server, Genie web app, simulator, evals, deployment, G-INJ.

Data model matches dataset v1. No delivery fees or taxes are assumed.
Storage is in memory. With Postgres, placeOrder must run in a transaction with a row lock (spec section 5).
