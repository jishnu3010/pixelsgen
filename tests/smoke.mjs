#!/usr/bin/env node
/**
 * Cross-platform smoke test for a running PIXELSGEN server (bash-free).
 * Usage: node tests/smoke.mjs [BASE_URL]   (defaults to http://localhost:3000)
 */
const B = process.argv[2] || process.env.BASE_URL || "http://localhost:3000";
let fail = 0;

function check(name, expected, actual) {
  if (expected === actual) console.log(`PASS  ${name} (${actual})`);
  else { console.log(`FAIL  ${name} expected=${expected} got=${actual}`); fail = 1; }
}
function checkIn(name, needle, haystack) {
  if (haystack && haystack.includes(needle)) console.log(`PASS  ${name}`);
  else { console.log(`FAIL  ${name} missing '${needle}' in: ${haystack}`); fail = 1; }
}
function checkStatusIn(name, expectedCsv, actual) {
  if (("," + expectedCsv + ",").includes("," + actual + ",")) console.log(`PASS  ${name} (${actual})`);
  else { console.log(`FAIL  ${name} expected one of=${expectedCsv} got=${actual}`); fail = 1; }
}

/** fetch wrapper that also returns Set-Cookie headers. */
async function req(path, { method = "GET", body, headers = {}, redirect = "manual" } = {}) {
  try {
    const res = await fetch(`${B}${path}`, { method, body, headers, redirect });
    let setCookie = [];
    try { setCookie = res.headers.getSetCookie?.() ?? []; } catch { setCookie = []; }
    const text = await res.text();
    return { status: res.status, text, setCookie };
  } catch (err) {
    return { status: 0, text: "", setCookie: [], error: String(err) };
  }
}

// Minimal cookie jar: store cookies from responses, send in later requests.
function jar() {
  const store = new Map();
  return {
    absorb(setCookies) {
      for (const line of setCookies) {
        const [pair] = line.split(";");
        const idx = pair.indexOf("=");
        if (idx > 0) store.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
      }
    },
    header() {
      return [...store.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
  };
}

const PAGES = [
  "/", "/explore", "/tools", "/pricing", "/signin",
  "/studio/create", "/studio/edit", "/studio/styles", "/studio/background",
  "/studio/logo", "/studio/poster", "/studio/product",
  "/studio/creations", "/studio/favorites", "/studio/settings",
];

for (const p of PAGES) {
  const r = await req(p);
  check(`page ${p}`, 200, r.status);
}
{
  const r = await req("/studio/nope");
  check("unknown studio tool", 404, r.status);
}

// Public API endpoints and sample artwork.
{
  const r = await req("/api/health");
  check("health", 200, r.status);
  checkIn("health body ok", '"ok":true', r.text);
}
{
  const r = await req("/api/models");
  check("models registry", 200, r.status);
  checkIn("models list", '"models"', r.text);
}
{
  const r = await req("/api/interpret", {
    method: "POST",
    headers: { origin: B, "content-type": "application/json" },
    body: JSON.stringify({ prompt: "Remove the background from this photo", hasImage: true }),
  });
  check("interpret", 200, r.status);
  checkIn("interpret route", '"background-remove"', r.text);
}
{
  const r = await req("/samples/ghibli-landscape.jpg");
  check("sample asset /samples/ghibli-landscape.jpg", 200, r.status);
}

// Auth protection: all studio data endpoints require a session.
{
  const r = await req("/api/gallery");
  check("gallery requires auth", 401, r.status);
  const g = await req("/api/generate", {
    method: "POST",
    headers: { origin: B, "content-type": "application/json" },
    body: JSON.stringify({ prompt: "a lighthouse" }),
  });
  check("generate requires auth", 401, g.status);
  const j = await req("/api/jobs/00000000-0000-4000-8000-000000000000");
  check("jobs require auth", 401, j.status);
}

// End-to-end auth + gallery smoke (cookie jar).
const cookies = jar();
{
  const email = `smoke-${Date.now()}${Math.floor(Math.random() * 1e6)}@pixelsgen.test`;
  const reg = await req("/api/auth/register", {
    method: "POST",
    headers: { origin: B, "content-type": "application/json" },
    body: JSON.stringify({ email, password: "PixelsgenSmoke!2026", name: "Smoke User" }),
  });
  cookies.absorb(reg.setCookie);
  checkStatusIn("register", "200,201", reg.status);

  const me = await req("/api/auth/me", { headers: { cookie: cookies.header() } });
  check("auth/me", 200, me.status);
  checkIn("auth/me email", email, me.text);

  const gal = await req("/api/gallery", { headers: { cookie: cookies.header() } });
  check("authenticated gallery", 200, gal.status);
  checkIn("gallery creations key", '"creations"', gal.text);

  // Without a real inference provider, generation must fail honestly (503) rather than return a fake image.
  if (!process.env.OPENAI_API_KEY && !process.env.INFERENCE_URL && !process.env.HF_SPACE_URL) {
    const gen = await req("/api/generate", {
      method: "POST",
      headers: { origin: B, "content-type": "application/json", cookie: cookies.header() },
      body: JSON.stringify({ prompt: "a lighthouse" }),
    });
    check("generate without provider -> 503", 503, gen.status);
    checkIn("503 has error message", '"error"', gen.text);
  } else {
    console.log("INFO  inference provider env set: run a manual generation from the studio to verify end-to-end.");
  }

  const out = await req("/api/auth/signout", {
    method: "POST",
    headers: { origin: B, cookie: cookies.header() },
  });
  cookies.absorb(out.setCookie);
  checkStatusIn("signout", "200,204", out.status);

  const after = await req("/api/gallery", { headers: { cookie: cookies.header() } });
  check("gallery blocked after signout", 401, after.status);
}

if (fail === 0) console.log("ALL CHECKS PASSED");
else { console.log("SOME CHECKS FAILED"); process.exit(1); }
