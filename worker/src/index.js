/**
 * RX2 Solutions — contact form -> Notion.
 *
 * POST only. Accepts application/x-www-form-urlencoded (the site form) and
 * application/json. Validates required fields, silently drops honeypot hits,
 * writes a page into the Notion database, then 303-redirects the visitor to
 * /thanks.html on the site.
 *
 * POST /subscribe     newsletter capture (JSON in, JSON out).
 * POST /health-check  HR Health Check results (JSON in, JSON out). One row
 *                     per submission in the "HR Health Check Results" database.
 *
 * Secrets (wrangler secret put): NOTION_TOKEN
 * Vars (wrangler.jsonc):         SITE_ORIGIN, NOTION_DATABASE_ID,
 *                                NOTION_SUBSCRIBERS_DB_ID, NOTION_HEALTH_CHECK_DB_ID
 */

const NOTION_VERSION = "2022-06-28";

// ---------------------------------------------------------------------------
// TODO(Rob): confirm these against the real Notion database before deploy.
// Keys on the left are the form field names; each entry maps to a property
// NAME and TYPE in the Notion database. If the database uses different
// property names, change ONLY this table.
// ---------------------------------------------------------------------------
const NOTION_PROPERTIES = {
  name:    { property: "Full Name",    type: "title" },
  email:   { property: "Email",        type: "email" },
  company: { property: "Company Name", type: "rich_text" },
  help:    { property: "Interested In", type: "rich_text" },
  message: { property: "Message",      type: "rich_text" },
  phone:   { property: "Phone",        type: "phone_number" },
};

const REQUIRED_FIELDS = ["name", "email", "help"];
const HONEYPOT_FIELD = "company_website";
const MAX_FIELD_LENGTH = 4000;
// Pragmatic email shape check — the real validation is that a human replies.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function corsHeaders(env) {
  return {
    "Access-Control-Allow-Origin": env.SITE_ORIGIN,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

function textResponse(env, status, message) {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", ...corsHeaders(env) },
  });
}

/** Read the submission whether it arrives form-encoded or as JSON. */
async function readSubmission(request) {
  const contentType = (request.headers.get("Content-Type") || "").toLowerCase();
  const fields = {};
  if (contentType.includes("application/json")) {
    const body = await request.json();
    for (const [k, v] of Object.entries(body)) {
      if (typeof v === "string") fields[k] = v;
    }
  } else {
    const form = await request.formData();
    for (const [k, v] of form.entries()) {
      if (typeof v === "string") fields[k] = v;
    }
  }
  for (const k of Object.keys(fields)) {
    fields[k] = fields[k].trim().slice(0, MAX_FIELD_LENGTH);
  }
  return fields;
}

function buildNotionProperties(fields) {
  const props = {};
  for (const [field, map] of Object.entries(NOTION_PROPERTIES)) {
    const value = fields[field];
    if (!value) continue;
    switch (map.type) {
      case "title":
        props[map.property] = { title: [{ text: { content: value } }] };
        break;
      case "email":
        props[map.property] = { email: value };
        break;
      case "phone_number":
        props[map.property] = { phone_number: value };
        break;
      case "rich_text":
      default:
        props[map.property] = { rich_text: [{ text: { content: value } }] };
        break;
    }
  }
  return props;
}

function notionFetch(env, path, method, body) {
  return fetch(`https://api.notion.com${path}`, {
    method,
    headers: {
      "Authorization": `Bearer ${env.NOTION_TOKEN}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

/** Return the id of the existing row with this email, or null. Never throws the submission away over a lookup problem. */
async function findPageIdByEmail(env, email) {
  try {
    const res = await notionFetch(env, `/v1/databases/${env.NOTION_DATABASE_ID}/query`, "POST", {
      filter: { property: NOTION_PROPERTIES.email.property, email: { equals: email } },
      page_size: 1,
    });
    if (!res.ok) {
      console.log(JSON.stringify({ event: "lookup_failed", status: res.status }));
      return null;
    }
    const data = await res.json();
    return data?.results?.[0]?.id || null;
  } catch (err) {
    console.log(JSON.stringify({ event: "lookup_error", error: String(err) }));
    return null;
  }
}

/**
 * POST /subscribe — newsletter capture from the publications index and
 * article pages. Writes into the subscriber database ("Contact US Database")
 * as Pending until a sending platform (beehiiv / EmailOctopus) takes over.
 * An email already on the list is left untouched (never resubscribes someone
 * who unsubscribed). Returns JSON for the inline form JS.
 */
async function handleSubscribe(request, env, ctx) {
  let fields;
  try {
    fields = await readSubmission(request);
  } catch (err) {
    console.log(JSON.stringify({ event: "subscribe_bad_body", error: String(err) }));
    return jsonResponse(env, 400, { ok: false });
  }
  if (fields[HONEYPOT_FIELD]) {
    console.log(JSON.stringify({ event: "subscribe_honeypot_drop" }));
    return jsonResponse(env, 200, { ok: true });
  }
  if (!fields.email || !EMAIL_RE.test(fields.email)) {
    return jsonResponse(env, 400, { ok: false, error: "That email address doesn't look right." });
  }

  try {
    const lookup = await notionFetch(env, `/v1/databases/${env.NOTION_SUBSCRIBERS_DB_ID}/query`, "POST", {
      filter: { property: "Email", email: { equals: fields.email } },
      page_size: 1,
    });
    if (lookup.ok) {
      const data = await lookup.json();
      if (data?.results?.length > 0) {
        console.log(JSON.stringify({ event: "subscribe_existing" }));
        return jsonResponse(env, 200, { ok: true });
      }
    }
    const created = await notionFetch(env, "/v1/pages", "POST", {
      parent: { database_id: env.NOTION_SUBSCRIBERS_DB_ID },
      properties: {
        "Name": { title: [{ text: { content: fields.email } }] },
        "Email": { email: fields.email },
        "Subscription Status": { select: { name: "Pending" } },
        "Subscription Date": { date: { start: new Date().toISOString() } },
        ...(fields.page ? { "Landing Page": { rich_text: [{ text: { content: fields.page.slice(0, 128) } }] } } : {}),
      },
    });
    if (!created.ok) {
      const detail = await created.text();
      console.log(JSON.stringify({ event: "subscribe_notion_error", status: created.status, detail: detail.slice(0, 300) }));
      return jsonResponse(env, 502, { ok: false, error: "We couldn't save that just now. Please try again." });
    }
    ctx.waitUntil(created.arrayBuffer());
    console.log(JSON.stringify({ event: "subscriber_recorded" }));
    return jsonResponse(env, 200, { ok: true });
  } catch (err) {
    console.log(JSON.stringify({ event: "subscribe_unreachable", error: String(err) }));
    return jsonResponse(env, 502, { ok: false, error: "We couldn't save that just now. Please try again." });
  }
}

// ---------------------------------------------------------------------------
// POST /health-check — HR Health Check results.
//
// The rule for this route: never lose a lead over formatting. Only the contact
// fields can cause a rejection. Every other value is cleaned and capped, and
// if Notion refuses the full row (a renamed column, say) the contact details
// are written anyway with the whole submission in the page body.
//
// Keys on the left are the answer ids the page sends in `answers`. "select"
// columns are the short answers people filter and group by in Notion; Notion
// adds an option it has not seen before, so a reworded answer still saves.
// ---------------------------------------------------------------------------
const HEALTH_CHECK_ANSWERS = {
  size:       { property: "Company Size",            type: "select" },
  owner:      { property: "Who Handles HR",          type: "select" },
  growth:     { property: "Headcount Plan",          type: "select" },
  states:     { property: "States",                  type: "select" },
  time:       { property: "Leadership Hours a Week", type: "select" },
  handbook:   { property: "Handbook Reviewed",       type: "rich_text" },
  rules:      { property: "Rule Changes",            type: "rich_text" },
  onboarding: { property: "Onboarding",              type: "rich_text" },
  payroll:    { property: "Payroll and Timekeeping", type: "rich_text" },
  benefits:   { property: "Benefits",                type: "rich_text" },
  relations:  { property: "Employee Relations",      type: "rich_text" },
  recruiting: { property: "Recruiting",              type: "rich_text" },
};
const HEALTH_CHECK_MAX_BYTES = 16 * 1024;
const HEALTH_CHECK_SAVE_ERROR =
  "We couldn't save your details just now. Please try again, or email info@rx2solutions.com.";

/** A string, with control characters and runs of whitespace flattened, trimmed and capped. Anything else is "". */
function cleanText(value, max) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** A Notion select option name: commas are not allowed in one. */
function optionName(value) {
  return cleanText(value, 100).replace(/,/g, "").trim();
}

/** Multi-select values from an array or a "a; b; c" string. De-duplicated, at most ten. */
function optionList(value) {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(";") : [];
  const names = [];
  for (const item of raw) {
    const name = optionName(item);
    if (name && !names.includes(name)) names.push(name);
    if (names.length === 10) break;
  }
  return names;
}

/** A whole number from 0 to 100, or null. */
function score(value) {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function richText(content) {
  return { rich_text: [{ text: { content } }] };
}

/** Read a JSON object from the request without ever holding more than maxBytes. */
async function readJsonBounded(request, maxBytes) {
  if (Number(request.headers.get("Content-Length")) > maxBytes) throw new Error("too_large");
  if (!request.body) throw new Error("empty");
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("too_large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const body = JSON.parse(new TextDecoder().decode(bytes));
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not_an_object");
  return body;
}

/** Contact columns only. Used for every row, and alone when Notion refuses the full row. */
function healthCheckContactProperties(contact, isTest) {
  const props = {
    "Name": { title: [{ text: { content: contact.name } }] },
    "Work Email": { email: contact.email },
    "Company": richText(contact.company),
  };
  if (contact.phone) props["Phone"] = { phone_number: contact.phone };
  if (isTest) props["Test"] = { checkbox: true };
  return props;
}

function healthCheckProperties(body, contact, isTest) {
  const props = healthCheckContactProperties(contact, isTest);
  props["Status"] = { status: { name: "New" } };

  const result = optionName(body.result);
  if (result) props["Result"] = { select: { name: result } };

  const grade = cleanText(body.lead_grade, 1).toUpperCase();
  if (grade === "A" || grade === "B" || grade === "C") props["Lead Grade"] = { select: { name: grade } };

  const fit = score(body.fit_score);
  if (fit !== null) props["Fit Score"] = { number: fit };
  const strain = score(body.strain_score);
  if (strain !== null) props["Strain Score"] = { number: strain };

  const gaps = optionList(body.top_gaps);
  if (gaps.length) props["Top Gaps"] = { multi_select: gaps.map((name) => ({ name })) };
  const prompted = optionList(body.prompted_by);
  if (prompted.length) props["Prompted By"] = { multi_select: prompted.map((name) => ({ name })) };

  const answers = body.answers && typeof body.answers === "object" && !Array.isArray(body.answers) ? body.answers : {};
  for (const [id, map] of Object.entries(HEALTH_CHECK_ANSWERS)) {
    if (map.type === "select") {
      const name = optionName(answers[id]);
      if (name) props[map.property] = { select: { name } };
    } else {
      const text = cleanText(answers[id], 300);
      if (text) props[map.property] = richText(text);
    }
  }

  const page = cleanText(body.page, 200);
  if (page) props["Source Page"] = richText(page);
  const questionSet = optionName(body.question_set);
  if (questionSet) props["Question Set"] = { select: { name: questionSet } };
  return props;
}

/** The whole submission as a code block, for the row written when Notion refuses the full one. */
function healthCheckRawBlocks(body) {
  const raw = JSON.stringify(body, null, 2).slice(0, HEALTH_CHECK_MAX_BYTES);
  const pieces = [];
  // Notion caps one text object at 2000 characters.
  for (let i = 0; i < raw.length; i += 1900) pieces.push({ type: "text", text: { content: raw.slice(i, i + 1900) } });
  return [
    {
      object: "block",
      type: "paragraph",
      paragraph: {
        rich_text: [{ type: "text", text: { content: "Notion refused the full row, so only the contact columns were filled. The submission as it arrived:" } }],
      },
    },
    { object: "block", type: "code", code: { language: "json", rich_text: pieces } },
  ];
}

async function handleHealthCheck(request, env, ctx) {
  // A browser on another site sends its own Origin. Tools that send none (the daily form check) pass.
  const origin = request.headers.get("Origin");
  if (origin && origin !== env.SITE_ORIGIN) {
    console.log(JSON.stringify({ event: "health_check_wrong_origin" }));
    return jsonResponse(env, 403, { ok: false });
  }

  let body;
  try {
    body = await readJsonBounded(request, HEALTH_CHECK_MAX_BYTES);
  } catch (err) {
    const tooLarge = err instanceof Error && err.message === "too_large";
    console.log(JSON.stringify({ event: "health_check_bad_body", error: String(err) }));
    return jsonResponse(env, tooLarge ? 413 : 400, { ok: false, error: "Could not read the submission." });
  }

  // Honeypot: pretend success, write nothing.
  if (typeof body[HONEYPOT_FIELD] === "string" && body[HONEYPOT_FIELD].trim()) {
    console.log(JSON.stringify({ event: "health_check_honeypot_drop" }));
    return jsonResponse(env, 200, { ok: true });
  }

  const contact = {
    name: cleanText(body.name, 200),
    email: cleanText(body.email, 254),
    company: cleanText(body.company, 200),
    phone: cleanText(body.phone, 40),
  };
  const invalid = [];
  if (!contact.name) invalid.push("name");
  if (!EMAIL_RE.test(contact.email)) invalid.push("email");
  if (!contact.company) invalid.push("company");
  if (invalid.length > 0) {
    return jsonResponse(env, 400, { ok: false, error: "Please check your name, work email and company.", fields: invalid });
  }

  if (!env.NOTION_HEALTH_CHECK_DB_ID) {
    console.log(JSON.stringify({ event: "health_check_not_configured" }));
    return jsonResponse(env, 502, { ok: false, error: HEALTH_CHECK_SAVE_ERROR });
  }

  const isTest = body.test === true;
  const parent = { database_id: env.NOTION_HEALTH_CHECK_DB_ID };
  let fallback = false;
  try {
    let res = await notionFetch(env, "/v1/pages", "POST", {
      parent,
      properties: healthCheckProperties(body, contact, isTest),
    });
    if (res.status === 400) {
      // Notion did not accept a column or a value. Keep the lead anyway.
      const detail = await res.text();
      console.log(JSON.stringify({ event: "health_check_full_row_refused", detail: detail.slice(0, 500) }));
      fallback = true;
      res = await notionFetch(env, "/v1/pages", "POST", {
        parent,
        properties: healthCheckContactProperties(contact, isTest),
        children: healthCheckRawBlocks(body),
      });
    }
    if (!res.ok) {
      const detail = await res.text();
      console.log(JSON.stringify({ event: "health_check_notion_error", status: res.status, fallback, detail: detail.slice(0, 500) }));
      return jsonResponse(env, 502, { ok: false, error: HEALTH_CHECK_SAVE_ERROR });
    }
    // Drain the success body off the critical path.
    ctx.waitUntil(res.arrayBuffer());
  } catch (err) {
    console.log(JSON.stringify({ event: "health_check_unreachable", error: String(err) }));
    return jsonResponse(env, 502, { ok: false, error: HEALTH_CHECK_SAVE_ERROR });
  }

  console.log(JSON.stringify({
    event: "health_check_recorded",
    result: optionName(body.result),
    grade: cleanText(body.lead_grade, 1).toUpperCase(),
    fallback,
    test: isTest,
  }));
  return jsonResponse(env, 200, { ok: true });
}

function jsonResponse(env, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(env) },
  });
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }
    if (request.method !== "POST") {
      return textResponse(env, 405, "Method not allowed.");
    }
    const { pathname } = new URL(request.url);
    if (pathname === "/subscribe") {
      return handleSubscribe(request, env, ctx);
    }
    if (pathname === "/health-check") {
      return handleHealthCheck(request, env, ctx);
    }

    let fields;
    try {
      fields = await readSubmission(request);
    } catch (err) {
      console.log(JSON.stringify({ event: "bad_body", error: String(err) }));
      return textResponse(env, 400, "Could not read the submission.");
    }

    // Honeypot: bots fill it, humans never see it. Pretend success, write nothing.
    if (fields[HONEYPOT_FIELD]) {
      console.log(JSON.stringify({ event: "honeypot_drop" }));
      return Response.redirect(`${env.SITE_ORIGIN}/thanks.html`, 303);
    }

    const missing = REQUIRED_FIELDS.filter((f) => !fields[f]);
    if (missing.length > 0) {
      return textResponse(env, 400, `Missing required field(s): ${missing.join(", ")}.`);
    }
    if (!EMAIL_RE.test(fields.email)) {
      return textResponse(env, 400, "That email address doesn't look right.");
    }

    const properties = buildNotionProperties(fields);

    let notionResponse;
    try {
      // Upsert by email: a repeat inquirer updates their existing row
      // instead of creating a duplicate.
      const existingId = await findPageIdByEmail(env, fields.email);
      if (existingId) {
        notionResponse = await notionFetch(env, `/v1/pages/${existingId}`, "PATCH", { properties });
      } else {
        notionResponse = await notionFetch(env, "/v1/pages", "POST", {
          parent: { database_id: env.NOTION_DATABASE_ID },
          properties,
        });
      }
    } catch (err) {
      console.log(JSON.stringify({ event: "notion_unreachable", error: String(err) }));
      return textResponse(env, 502, "We couldn't record your message just now. Please email info@rx2solutions.com.");
    }

    if (!notionResponse.ok) {
      const detail = await notionResponse.text();
      console.log(JSON.stringify({ event: "notion_error", status: notionResponse.status, detail: detail.slice(0, 500) }));
      return textResponse(env, 502, "We couldn't record your message just now. Please email info@rx2solutions.com.");
    }

    // Drain the success body off the critical path.
    ctx.waitUntil(notionResponse.arrayBuffer());
    console.log(JSON.stringify({ event: "lead_recorded", help: fields.help || "" }));
    return Response.redirect(`${env.SITE_ORIGIN}/thanks.html`, 303);
  },
};
