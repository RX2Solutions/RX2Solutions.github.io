# rx2-contact-form Worker

Receives POSTs from the site contact form (`/contactus.html`) and upserts a
row in the RX2 Notion contacts database (matched by email, so a repeat
inquirer updates their row instead of duplicating it). Stores name, company,
email, help topic, and message. Honeypot submissions are dropped silently;
real ones 303-redirect the visitor to `/thanks.html`.

Target database: "RX2 Website Forms" in Rob's Notion workspace
(database id 33dfc5bb792a803f8500c6825f997c0f). The mapping in
`src/index.js` matches its columns:

| Property      | Type  |
| ------------- | ----- |
| Full Name     | Title |
| Email         | Email |
| Company Name  | Text  |
| Interested In | Text  |
| Message       | Text  |
| Phone         | Phone |

## POST /health-check (HR Health Check)

Receives the JSON the HR Health Check page sends when a visitor unlocks their
full results, and writes **one new row per submission** (no matching by email:
a retake is a new row) into "HR Health Check Results"
(database id 438fc5bb792a812b8891d461a7a5135f, `NOTION_HEALTH_CHECK_DB_ID`
in `wrangler.jsonc`). Replies with JSON: `{ "ok": true }`, or
`{ "ok": false, "error": "...", "fields": ["email"] }`.

That database must have the same Notion connection as the other two (open it
in Notion -> ... -> Connections). Without it every write gets a 404 from
Notion and the visitor sees the "couldn't save" message.

The rule for this route is that a lead is never lost over formatting:

- Only name, work email and company can cause a rejection (400).
- Every other value is cleaned and capped. A reworded answer still saves,
  because Notion adds a dropdown option it has not seen before.
- If Notion refuses the full row (a renamed column, for example), the Worker
  writes the contact columns alone and puts the whole submission in the page
  body. Look for `health_check_full_row_refused` in the Worker logs.

Other behaviour: a filled `company_website` honeypot returns 200 and writes
nothing; a body over 16 KB returns 413; a browser on any origin other than
`SITE_ORIGIN` returns 403; `"test": true` ticks the Test checkbox so the row
stays out of the "New leads" and "By status" views.

Column names live in `HEALTH_CHECK_ANSWERS` and `healthCheckProperties` in
`src/index.js`. If a column is renamed in Notion, change it there too.

Run the checks (no network, nothing written):

```
node worker/test/health-check.test.mjs
```

## One-time setup (Rob)

1. Create a free Cloudflare account (DNS does NOT move).
2. In Notion: Settings -> Integrations -> create an **internal** integration,
   copy its secret.
3. Share the target Notion database with that integration (Share -> invite
   the integration).
4. Confirm the property names in `src/index.js` (`NOTION_PROPERTIES`) match
   the database's actual columns — names AND types (title / email / select /
   rich_text).

## Deploy

```
cd worker
npm install -g wrangler   # or use npx wrangler
wrangler login
wrangler secret put NOTION_TOKEN
wrangler deploy
```

`wrangler deploy` prints the Worker URL (e.g.
`https://rx2-contact-form.<account>.workers.dev`).

## Wire the site to it

Set in the repo's `_config.yml`:

```yaml
contact_form_worker_url: https://rx2-contact-form.<account>.workers.dev
```

and rebuild/deploy the site. Until that key is set, the form's Send button
shows the internal-build notice and submits nothing.

## Test end to end

1. Submit the live form with real-looking data -> row appears in Notion,
   browser lands on /thanks.html.
2. Fill the hidden `company_website` field via devtools and submit -> no row,
   still lands on /thanks.html.

## Notes

- CORS allows only `SITE_ORIGIN` (set in `wrangler.jsonc`).
- Secrets live in Worker secrets, never in this repo.
- `POST /subscribe` (newsletter capture) writes Pending rows into the
  subscriber database until a sending platform takes over.
