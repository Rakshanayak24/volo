# SiteSure

**The operating log for independent venues.** A manager asks Claude to draft a routine; staff review it, run it, and record what needs fixing in SiteSure. Claude uses the customer's own plan. This product makes no AI API calls and stores no AI credentials.

## Run it

Requires Node.js 20 or newer. There are no runtime packages to install.

```sh
node server.js
```

Open `http://localhost:3000`. The first launch seeds a realistic Juniper & Grain café workspace. Data is saved to `data.json` (or the path in `DATA_FILE`). Set `PORT` when the host supplies a port. `GET /health` is available for a host health check.

## What works

- Overview of active routines, issue follow-up, and recent site activity.
- Create and edit checklists, assign a role, set a cadence, start a run, and check off work.
- Log issues with location, priority, notes, reporter, and status through resolution.
- Data persists across app restarts using an atomic JSON-file replacement.
- A remote, stateless MCP endpoint at `/mcp`, with tools to list, create, and update checklists, start a run, and log an issue.
- Responsive interface and seeded demo data for a clean first impression.

## Connect Claude

The remote MCP server must be publicly reachable over HTTPS; Claude's cloud connects to that URL, not to your laptop. Deploy the service first, then in Claude open **Settings → Connectors → Add custom connector** and enter `https://YOUR-DOMAIN/mcp`. Enable SiteSure in a new chat. The connector is unauthenticated for this assignment demo; anyone who can reach the URL can read and change the demo workspace. Use test data only.

Try:

> Create a weekly closing checklist for our café. Include the espresso machine, fridge temperature, food labeling, and exit checks. Assign it to the closing lead.

Claude can call `create_checklist`, then the web app shows the saved result. Edit a step in SiteSure, start a fresh run, and check off a few items. Then ask Claude to `list_checklists` or `log_issue` and watch the app update.

The endpoint supports the current MCP Streamable HTTP revision (`2026-07-28`) and the prior initialization handshake for older clients. It intentionally has no sessions, SSE stream, OAuth, or per-user tenancy. Tool schemas and state mutations live in `server.js`.

## Deploy

`render.yaml` describes a Node web service with a persistent disk mounted at `/var/data`; this matters because the demo saves its workspace to a JSON file. Create a Render Blueprint from this repository, wait for the service to go live, then use the service's HTTPS URL plus `/mcp` in Claude. A persistent disk requires a paid host plan. You can also run the same Node process and mount durable storage at `DATA_FILE` on any Node host.

Before a real customer launch, add account authentication and site-level authorization, isolate each tenant's data, protect the MCP endpoint with OAuth, move records to a transactional database with backups, and add access/audit controls. The open demo is intentionally a single shared venue, not a secure multi-tenant product.

## Deploy on Vercel (free demo setup)

The root `server.ts` is Vercel's Node server entry point. For persistent data, connect an Upstash Redis database through the Vercel Marketplace; the app accepts `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` or the integration's `KV_REST_API_URL`/`KV_REST_API_TOKEN` pair. The demo stores its workspace as one Redis value and serializes requests with a Redis lock. Keep this single-site demo at low traffic; use a relational database and real tenant authorization for a customer launch.

1. In Vercel, choose **Add New → Project**, connect GitHub, and import `Rakshanayak24/volo` from the `main` branch. Keep the project root at `/` and use the detected Node.js server entry point.
2. In Vercel Marketplace, add **Upstash for Redis** to this project and create a Redis database on its free plan. The integration supplies the two environment variables named above. If Vercel starts the first deployment before Redis is connected, its server startup can fail; that is expected until the integration is attached.
3. Redeploy so the server starts with the Redis credentials. Open your `vercel.app` URL and `/health` to confirm it is online.
4. In Claude, add `https://YOUR-VERCEL-DOMAIN/mcp` as a custom connector, then test by creating a checklist. Open the app to confirm it persisted.

Vercel Functions have a read-only deployment filesystem (with temporary `/tmp` storage), so the app requires Redis on Vercel instead of its local `data.json` store. Upstash documents a free tier with usage limits; check current limits in your account before using it.

## Product thesis

Independent café and hospitality operators juggle repeatable opening, closing, and safety tasks across shifts, plus a fragile trail of fixes and follow-ups. General chat can draft a good checklist, but it cannot run a live operational log that each shift can use and update. SiteSure makes the draft durable, editable, and useful after the chat ends.

The initial wedge is independent cafés with 1–5 locations and no dedicated operations team. The durable value is simple: clear routines, visible ownership, and a searchable issue trail. Avoid claiming regulatory compliance: Claude drafts a starting point, and the venue manager must review it against local requirements and site policy.

## Assignment delivery checklist

- [x] Original business concept; not a site builder or online shop.
- [x] Working app with real create, edit, complete, and follow-up interactions.
- [x] MCP server and simple connector instructions.
- [x] No AI inside the app and no AI vendor keys.
- [x] 5-minute pitch outline in [`PITCH.md`](PITCH.md).
- [ ] Public deployment URL: deploy the included Blueprint; this workspace has no hosting account or public-domain credentials.
- [ ] Recorded video: record the script in [`PITCH.md`](PITCH.md) after deploying, so the demo shows the actual Claude connection.
