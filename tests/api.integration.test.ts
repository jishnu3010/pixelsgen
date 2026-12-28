import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makePng } from "./helpers/image-bytes.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") return reject(new Error("could not allocate a free port"));
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

type CookieJar = Map<string, string>;

interface ApiResult {
  status: number;
  body: Record<string, unknown> | null;
  text: string;
  headers: Headers;
}

function killTree(proc: ChildProcess | undefined): void {
  if (!proc || proc.exitCode !== null) return;
  try { proc.kill("SIGTERM"); } catch { /* ignore */ }
  if (process.platform === "win32" && proc.pid) {
    try { spawnSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* ignore */ }
  }
}

test("API integration: public endpoints, auth, authz, honest 503 and upload validation", { timeout: 300_000 }, async () => {
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let hasBuild = false;
  try {
    await fs.access(path.join(root, ".next", "BUILD_ID"));
    hasBuild = true;
  } catch { /* no production build yet */ }
  const mode = process.env.PIXELSGEN_TEST_SERVER === "start" || (process.env.PIXELSGEN_TEST_SERVER !== "dev" && hasBuild)
    ? "start"
    : "dev";

  const env: NodeJS.ProcessEnv = { ...process.env };
  // Ensure no real inference provider or external DB interferes with the honest-503 checks.
  for (const k of [
    "OPENAI_API_KEY", "INFERENCE_URL", "HF_SPACE_URL", "HF_TOKEN",
    "DATABASE_URL", "BLOB_READ_WRITE_TOKEN", "NODE_ENV", "NEXT_PHASE",
  ]) delete env[k];
  env.AUTH_SECRET = "pixelsgen-integration-test-secret-0123456789abcdef";
  env.PORT = String(port);

  const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
  let logs = "";
  let server: ChildProcess | undefined;

  async function api(
    urlPath: string,
    opts: { method?: string; json?: unknown; body?: BodyInit; jar?: CookieJar; headers?: Record<string, string> } = {},
  ): Promise<ApiResult> {
    const headers: Record<string, string> = { Origin: baseUrl, ...(opts.headers ?? {}) };
    if (opts.jar && opts.jar.size > 0) {
      headers.Cookie = [...opts.jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    }
    let body = opts.body;
    if (opts.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.json);
    }
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: opts.method ?? "GET",
      headers,
      body,
      signal: AbortSignal.timeout(90_000),
    });
    if (opts.jar && typeof res.headers.getSetCookie === "function") {
      for (const cookie of res.headers.getSetCookie()) {
        const pair = cookie.split(";")[0];
        const idx = pair.indexOf("=");
        if (idx <= 0) continue;
        const name = pair.slice(0, idx).trim();
        const value = pair.slice(idx + 1).trim();
        const expired = /max-age=0/i.test(cookie) || /expires=thu, 01 jan 1970/i.test(cookie);
        if (expired || !value) opts.jar.delete(name);
        else opts.jar.set(name, value);
      }
    }
    const text = await res.text();
    let parsed: Record<string, unknown> | null = null;
    try { parsed = JSON.parse(text) as Record<string, unknown>; } catch { /* non-JSON response */ }
    return { status: res.status, body: parsed, text, headers: res.headers };
  }

  try {
    server = spawn(process.execPath, [nextBin, mode, "-p", String(port), "-H", "127.0.0.1"], {
      cwd: root,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout?.on("data", (d: Buffer) => { logs += d.toString(); });
    server.stderr?.on("data", (d: Buffer) => { logs += d.toString(); });

    // Wait for /api/health to answer 200 (dev compiles on demand, so allow up to 180 s).
    const deadline = Date.now() + 180_000;
    let bootOk = false;
    let lastStatus = "not up yet";
    while (Date.now() < deadline) {
      if (server.exitCode !== null) break;
      try {
        const res = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(5_000) });
        lastStatus = String(res.status);
        if (res.status === 200) { bootOk = true; break; }
      } catch (e) {
        lastStatus = String(e);
      }
      await sleep(750);
    }
    assert.ok(bootOk, `next ${mode} failed to become healthy on ${baseUrl} (last: ${lastStatus})\n${logs.slice(-4000)}`);

    // --- Public endpoints ---
    const health = await api("/api/health");
    assert.equal(health.status, 200, "GET /api/health");
    assert.ok(health.body?.ok === true || health.body?.status === "ok", `health body: ${health.text}`);

    const models = await api("/api/models");
    assert.equal(models.status, 200, "GET /api/models");
    assert.ok(Array.isArray(models.body?.models), "GET /api/models must return { models: [...] }");
    for (const m of models.body!.models as Array<Record<string, unknown>>) {
      assert.equal(typeof m.id, "string");
      assert.equal(typeof m.available, "boolean");
      assert.ok(typeof m.reason === "string" && m.reason.length > 0, `model ${m.id} must report a reason`);
      assert.ok(!/mock|fake|demo output/i.test(m.reason), `model ${m.id} has a fake-availability reason: ${m.reason}`);
    }
    const available = (models.body!.models as Array<{ id: string; available: boolean }>).filter((m) => m.available);
    assert.equal(available.length, 0, "no inference provider configured: no model may claim to be available");

    const interpreted = await api("/api/interpret", {
      method: "POST",
      json: { prompt: "Remove the background from this photo", hasImage: true },
    });
    assert.equal(interpreted.status, 200, "POST /api/interpret");
    assert.equal(interpreted.body?.route, "background-remove");
    const badInterpret = await api("/api/interpret", { method: "POST", json: { prompt: "   " } });
    assert.equal(badInterpret.status, 400, "POST /api/interpret with empty prompt");

    const sample = await api("/samples/ghibli-landscape.jpg");
    assert.equal(sample.status, 200, "GET /samples/ghibli-landscape.jpg");

    // --- Unauthenticated protection ---
    const unauthGenerate = await api("/api/generate", { method: "POST", json: { prompt: "a lighthouse" } });
    assert.equal(unauthGenerate.status, 401, "unauthenticated POST /api/generate -> 401");
    const unauthGallery = await api("/api/gallery");
    assert.equal(unauthGallery.status, 401, "unauthenticated GET /api/gallery -> 401");
    const anonMe = await api("/api/auth/me");
    if (anonMe.status === 200) assert.equal(anonMe.body?.user ?? null, null, "GET /api/auth/me (anonymous)");
    else assert.equal(anonMe.status, 401, "GET /api/auth/me (anonymous) may return 401");

    // --- Auth lifecycle for user A ---
    const jarA: CookieJar = new Map();
    const emailA = `qa-a-${Date.now()}@pixelsgen.test`;
    const password = "PixelsgenQa!2026";
    const registerA = await api("/api/auth/register", {
      method: "POST", jar: jarA, json: { email: emailA, password, name: "QA User A" },
    });
    assert.ok(registerA.status === 200 || registerA.status === 201, `register A: ${registerA.status} ${registerA.text}`);
    assert.ok(jarA.size > 0, "register must set a session cookie");

    const meA = await api("/api/auth/me", { jar: jarA });
    assert.equal(meA.status, 200, "GET /api/auth/me (user A)");
    assert.equal((meA.body?.user as { email?: string } | undefined)?.email, emailA);

    // Authenticated generation with no inference provider -> honest 503, never a fake image.
    const generate503 = await api("/api/generate", { method: "POST", jar: jarA, json: { prompt: "a lighthouse" } });
    assert.equal(generate503.status, 503, `authenticated POST /api/generate with no provider -> 503 (got ${generate503.status}: ${generate503.text})`);
    assert.ok(typeof generate503.body?.error === "string" && generate503.body.error.length > 0, "503 must include an honest error message");
    assert.ok(!generate503.text.includes("data:image"), "503 must not fabricate an image");

    // Gallery empty for user A
    const galleryA = await api("/api/gallery", { jar: jarA });
    assert.equal(galleryA.status, 200, "GET /api/gallery (user A)");
    assert.ok(Array.isArray(galleryA.body?.creations), "GET /api/gallery must return { creations: [...] }");
    assert.deepEqual(galleryA.body!.creations, [], "fresh user A gallery must be empty");

    // Sign out -> session invalidated
    const signout = await api("/api/auth/signout", { method: "POST", jar: jarA });
    assert.ok(signout.status === 200 || signout.status === 204, `signout: ${signout.status} ${signout.text}`);
    const meAfterSignout = await api("/api/auth/me", { jar: jarA });
    assert.ok(
      meAfterSignout.status === 401 || meAfterSignout.body?.user == null,
      "GET /api/auth/me after signout must not return a user",
    );

    // Sign back in with the same credentials
    const signin = await api("/api/auth/signin", {
      method: "POST", jar: jarA, json: { email: emailA, password },
    });
    assert.ok(signin.status === 200 || signin.status === 201, `signin: ${signin.status} ${signin.text}`);
    const meASignedIn = await api("/api/auth/me", { jar: jarA });
    assert.equal((meASignedIn.body?.user as { email?: string } | undefined)?.email, emailA);

    // Wrong password must be rejected
    const badSignin = await api("/api/auth/signin", {
      method: "POST", json: { email: emailA, password: "definitely-wrong" },
    });
    assert.equal(badSignin.status, 401, "signin with wrong password -> 401");

    // --- Second user & gallery isolation ---
    const jarB: CookieJar = new Map();
    const emailB = `qa-b-${Date.now()}@pixelsgen.test`;
    const registerB = await api("/api/auth/register", {
      method: "POST", jar: jarB, json: { email: emailB, password, name: "QA User B" },
    });
    assert.ok(registerB.status === 200 || registerB.status === 201, `register B: ${registerB.status} ${registerB.text}`);
    const meB = await api("/api/auth/me", { jar: jarB });
    assert.equal((meB.body?.user as { email?: string } | undefined)?.email, emailB);
    const galleryB = await api("/api/gallery", { jar: jarB });
    assert.equal(galleryB.status, 200, "GET /api/gallery (user B)");
    assert.ok(Array.isArray(galleryB.body?.creations), "user B gallery must return { creations: [...] }");
    assert.deepEqual(galleryB.body!.creations, [], "fresh user B gallery must be empty");
    const idsA = new Set((galleryA.body!.creations as Array<{ id: string }>).map((c) => c.id));
    for (const c of galleryB.body!.creations as Array<{ id: string }>) {
      assert.equal(idsA.has(c.id), false, "user B must not see user A's creations");
    }

    // --- Upload validation: spoofed MIME / magic bytes ---
    const spoofForm = new FormData();
    spoofForm.append("image", new Blob([new Uint8Array(Buffer.from("THIS IS NOT A PNG FILE"))], { type: "image/png" }), "spoof.png");
    const spoofRes = await api("/api/edit", { method: "POST", jar: jarA, body: spoofForm });
    assert.ok(
      spoofRes.status === 415 || spoofRes.status === 400,
      `spoofed PNG upload must be rejected with 415/400 (got ${spoofRes.status}: ${spoofRes.text})`,
    );

    const mismatchForm = new FormData();
    mismatchForm.append("image", new Blob([new Uint8Array(makePng(32, 32))], { type: "image/jpeg" }), "mismatch.jpg");
    const mismatchRes = await api("/api/edit", { method: "POST", jar: jarA, body: mismatchForm });
    assert.ok(
      mismatchRes.status === 415 || mismatchRes.status === 400,
      `MIME/magic mismatch upload must be rejected with 415/400 (got ${mismatchRes.status}: ${mismatchRes.text})`,
    );
  } catch (err) {
    // Surface server logs on failure for rapid diagnosis.
    throw new Error(`${String(err)}\n--- server logs (tail) ---\n${logs.slice(-6000)}`);
  } finally {
    killTree(server);
    await sleep(300);
    killTree(server);
  }
});
