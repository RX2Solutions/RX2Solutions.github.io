// Checks POST /health-check, plus the two older routes, against a stand-in for
// Notion. Nothing leaves this machine and nothing is written anywhere.
//
//   node worker/test/health-check.test.mjs
//
// Runs in Node, not the Cloudflare runtime; the Worker only uses standard
// fetch, Request, Response and streams, which both provide.
import worker from "../src/index.js";

const ENV = { SITE_ORIGIN: "https://rx2solutions.com", NOTION_TOKEN: "test-token", NOTION_DATABASE_ID: "contactdb",
  NOTION_SUBSCRIBERS_DB_ID: "subsdb", NOTION_HEALTH_CHECK_DB_ID: "hcdb" };
const URL_HC = "https://worker.example/health-check";
let calls = [], script = [];
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
  const next = script.shift() ?? { status: 200, body: { id: "page" } };
  if (next.throw) throw new Error("network down");
  return new Response(JSON.stringify(next.body ?? {}), { status: next.status });
};
const realLog = console.log; let logs = [];
console.log = (s) => logs.push(s);
const ctx = { waitUntil(p) { p.catch?.(() => {}); } };
async function post(body, { headers = {}, env = ENV, url = URL_HC, raw = false, replies = [] } = {}) {
  calls = []; script = [...replies]; logs = [];
  const req = new Request(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: raw ? body : JSON.stringify(body) });
  const res = await worker.fetch(req, env, ctx);
  let json = null; try { json = await res.clone().json(); } catch {}
  return { status: res.status, json, res };
}
let pass = 0, fail = 0;
function check(name, cond, extra = "") { if (cond) { pass++; realLog("  ok   " + name); } else { fail++; realLog("  FAIL " + name + " " + extra); } }

// The payload exactly as the template's buildPayload() produces it for a strong-fit profile.
const good = {
  name: "  Pat Example ", email: "pat@example.com", company: "Example Bio", phone: "555-0100",
  result: "Strong fit", lead_grade: "A", fit_score: 94, strain_score: 67,
  top_gaps: "Compliance; Onboarding; Payroll and timekeeping", leadership_hours_per_week: "5 to 10",
  prompted_by: "We’re growing fast; Leaders are stretched thin",
  answers: { size: "51 to 100", owner: "The owner or CEO", growth: "Growing more than 25%", states: "Four or more",
    handbook: "More than two years ago", rules: "Usually after it’s already in effect",
    onboarding: "A set plan, with paperwork done before day one", payroll: "Hours are entered by hand every pay period",
    benefits: "A broker, with someone here filling in", relations: "A manager handles it and keeps notes",
    recruiting: "Managers hire for themselves, and roles sit open", time: "5 to 10",
    trigger: "We’re growing fast; Leaders are stretched thin" },
  page: "/hr-health-check.html", submitted_at: "2026-12-16T15:00:00.000Z", company_website: "", question_set: "v1",
};

let r = await post(good, { headers: { Origin: "https://rx2solutions.com" } });
const P = calls[0]?.body?.properties ?? {};
check("valid submission returns 200 ok", r.status === 200 && r.json?.ok === true);
check("exactly one Notion write, to the health check database", calls.length === 1 && calls[0].url.endsWith("/v1/pages") && calls[0].body.parent.database_id === "hcdb");
check("name trimmed into the title", P["Name"]?.title?.[0]?.text?.content === "Pat Example");
check("email, company, phone", P["Work Email"]?.email === "pat@example.com" && P["Company"]?.rich_text?.[0]?.text?.content === "Example Bio" && P["Phone"]?.phone_number === "555-0100");
check("result, grade, scores", P["Result"]?.select?.name === "Strong fit" && P["Lead Grade"]?.select?.name === "A" && P["Fit Score"]?.number === 94 && P["Strain Score"]?.number === 67);
check("top gaps split into three options", JSON.stringify(P["Top Gaps"]?.multi_select) === JSON.stringify([{ name: "Compliance" }, { name: "Onboarding" }, { name: "Payroll and timekeeping" }]));
check("prompted by keeps the curly apostrophe", P["Prompted By"]?.multi_select?.[0]?.name === "We’re growing fast" && P["Prompted By"]?.multi_select?.length === 2);
check("short answers are selects", P["Company Size"]?.select?.name === "51 to 100" && P["Who Handles HR"]?.select?.name === "The owner or CEO" && P["Headcount Plan"]?.select?.name === "Growing more than 25%" && P["States"]?.select?.name === "Four or more" && P["Leadership Hours a Week"]?.select?.name === "5 to 10");
check("long answers are text, commas kept", P["Onboarding"]?.rich_text?.[0]?.text?.content === "A set plan, with paperwork done before day one" && P["Recruiting"]?.rich_text?.[0]?.text?.content === "Managers hire for themselves, and roles sit open");
check("all seven text answers present", ["Handbook Reviewed", "Rule Changes", "Onboarding", "Payroll and Timekeeping", "Benefits", "Employee Relations", "Recruiting"].every((k) => P[k]?.rich_text?.[0]?.text?.content));
check("status New, source page, question set", P["Status"]?.status?.name === "New" && P["Source Page"]?.rich_text?.[0]?.text?.content === "/hr-health-check.html" && P["Question Set"]?.select?.name === "v1");
check("Test box left alone on a real row", !("Test" in P));
check("no property the database lacks", Object.keys(P).every((k) => ["Name","Work Email","Company","Phone","Result","Lead Grade","Fit Score","Strain Score","Top Gaps","Prompted By","Status","Company Size","Who Handles HR","Headcount Plan","States","Leadership Hours a Week","Handbook Reviewed","Rule Changes","Onboarding","Payroll and Timekeeping","Benefits","Employee Relations","Recruiting","Source Page","Question Set","Test"].includes(k)), Object.keys(P).join());
check("CORS header on the reply", r.res.headers.get("Access-Control-Allow-Origin") === "https://rx2solutions.com");
check("log line carries no name, email or company", logs.every((l) => !/pat@|Pat Example|Example Bio/.test(l)) && logs.some((l) => l.includes("health_check_recorded")));

r = await post({ ...good, test: true });
check("test:true ticks the Test box", calls[0].body.properties["Test"]?.checkbox === true);

r = await post({ ...good, company_website: "http://spam.example" });
check("honeypot: 200 and nothing written", r.status === 200 && r.json?.ok === true && calls.length === 0);

r = await post({ ...good, company: "   " });
check("missing company: 400, names the field, nothing written", r.status === 400 && r.json?.fields?.join() === "company" && calls.length === 0);
r = await post({ ...good, email: "not-an-email", name: "" });
check("bad email and no name: 400 with both fields", r.status === 400 && r.json?.fields?.join() === "name,email" && calls.length === 0);
r = await post({ email: "health-check@example.com" });
check("incomplete probe: 400", r.status === 400 && calls.length === 0);

r = await post("{not json", { raw: true });
check("broken JSON: 400", r.status === 400 && calls.length === 0);
r = await post("[1,2,3]", { raw: true });
check("JSON that is not an object: 400", r.status === 400 && calls.length === 0);
r = await post(JSON.stringify({ ...good, pad: "x".repeat(20000) }), { raw: true });
check("oversized body: 413, nothing written", r.status === 413 && calls.length === 0);

r = await post(good, { headers: { Origin: "https://evil.example" } });
check("another site's browser: 403, nothing written", r.status === 403 && calls.length === 0);

r = await post({ ...good, lead_grade: "Z", fit_score: "abc", strain_score: 250, top_gaps: ["Compliance", "Compliance", 7, "A, B"],
  prompted_by: 42, answers: { size: "1, 2 or 3", owner: { x: 1 }, handbook: "x".repeat(900), time: "More than 10" }, result: "Brand new, result" });
let Q = calls[0].body.properties;
check("messy values are cleaned, and the row still saves", r.status === 200 && !("Lead Grade" in Q) && !("Fit Score" in Q) && Q["Strain Score"].number === 100
  && JSON.stringify(Q["Top Gaps"].multi_select) === JSON.stringify([{ name: "Compliance" }, { name: "A B" }]) && !("Prompted By" in Q)
  && Q["Company Size"].select.name === "1 2 or 3" && !("Who Handles HR" in Q) && Q["Handbook Reviewed"].rich_text[0].text.content.length === 300
  && Q["Result"].select.name === "Brand new result", JSON.stringify(Q).slice(0, 400));
r = await post({ name: "A", email: "a@b.co", company: "C" });
check("contact details alone still save", r.status === 200 && calls.length === 1 && Object.keys(calls[0].body.properties).sort().join() === "Company,Name,Status,Work Email");

r = await post(good, { replies: [{ status: 400, body: { message: "Onboarding is not a property that exists." } }, { status: 200 }] });
check("Notion refuses the full row: second write keeps the lead", r.status === 200 && calls.length === 2
  && Object.keys(calls[1].body.properties).sort().join() === "Company,Name,Phone,Work Email"
  && calls[1].body.children?.[1]?.code?.rich_text?.map((x) => x.text.content).join("").includes('"result": "Strong fit"')
  && calls[1].body.children[1].code.rich_text.every((x) => x.text.content.length <= 2000));
r = await post(good, { replies: [{ status: 400 }, { status: 400 }] });
check("both writes refused: 502 with the email-us message", r.status === 502 && /info@rx2solutions\.com/.test(r.json?.error ?? ""));
r = await post(good, { replies: [{ status: 404, body: { message: "Could not find database" } }] });
check("database not shared with the connection: 502, one attempt", r.status === 502 && calls.length === 1);
r = await post(good, { replies: [{ throw: true }] });
check("Notion unreachable: 502", r.status === 502);
r = await post(good, { env: { ...ENV, NOTION_HEALTH_CHECK_DB_ID: undefined } });
check("database id not set: 502, no write attempted", r.status === 502 && calls.length === 0);

// --- the two existing routes still behave as the daily form check expects ---
async function form(fields, url = "https://worker.example/") {
  calls = []; script = [];
  return worker.fetch(new Request(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) }), ENV, ctx);
}
let f = await form({ name: "health check", email: "health-check@example.com", help: "health check", company_website: "honeypot" });
check("contact form honeypot still 303", f.status === 303 && calls.length === 0);
f = await form({ email: "health-check@example.com" });
check("contact form incomplete still 400", f.status === 400);
r = await post({ email: "health-check@example.com", company_website: "honeypot" }, { url: "https://worker.example/subscribe" });
check("newsletter honeypot still 200", r.status === 200 && calls.length === 0);
r = await post({ email: "not-an-email" }, { url: "https://worker.example/subscribe" });
check("newsletter bad address still 400", r.status === 400);
let o = await worker.fetch(new Request(URL_HC, { method: "OPTIONS", headers: { Origin: "https://rx2solutions.com" } }), ENV, ctx);
check("preflight 204 with CORS", o.status === 204 && o.headers.get("Access-Control-Allow-Origin") === "https://rx2solutions.com" && /Content-Type/.test(o.headers.get("Access-Control-Allow-Headers")));
o = await worker.fetch(new Request(URL_HC), ENV, ctx);
check("GET 405", o.status === 405);

realLog(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
