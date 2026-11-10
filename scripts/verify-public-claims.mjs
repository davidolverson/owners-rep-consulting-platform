/**
 * Public-claim verifier. The acceptance gate for the claim-removal hotfix.
 *
 *   node scripts/verify-public-claims.mjs                 # pass/fail
 *   node scripts/verify-public-claims.mjs --inventory     # quote what is present
 *   BASE=http://localhost:3187 node scripts/verify-public-claims.mjs
 *
 * WHY THIS IS A SCRIPT AND NOT A TEST
 * `tests/public-claims.test.ts` reads SOURCE. This reads what a server actually
 * DELIVERS, over HTTP, on every public route. Those are different questions and
 * this project has been caught by the gap between them more than once: correct
 * source has coexisted with a wrong page, and correct JSON-LD has coexisted with
 * a picture asserting the opposite. Run both.
 *
 * READ-ONLY. GET requests only. It never posts a form, never authenticates, and
 * never touches /admin beyond the unauthenticated login page. Safe against
 * production.
 *
 * CALIBRATION, 2026-08-09. The same instrument was run against both targets and
 * returned opposite verdicts, which is the only evidence that it is not passing
 * vacuously:
 *   production, pre-deploy   FAIL, 14 failing checks
 *   the hotfix build         PASS, 0 failing checks
 * After deploying the hotfix, production must flip to PASS. If it does not, the
 * deploy did not land - check the running image tag before touching code. On
 * this app the image tag IS the commit SHA.
 */
const BASE = process.env.BASE ?? "https://example.com";
const INVENTORY = process.argv.includes("--inventory");

/**
 * Every reachable public route. Derived from app/**\/page.tsx, not from memory:
 * an earlier sweep covered 9 of these 15 and a licence claim shipped on one of
 * the 6 it skipped. When a route is added, add it here.
 */
const PAGES = [
  "/", "/about", "/consulting",
  "/consulting/consultation", "/consulting/coaching", "/consulting/project-management",
  "/consulting/rates", "/consulting/principles", "/consulting/partners",
  "/consulting/inquiry", "/consulting/inquiry/success", "/consulting/schedule",
  "/terms", "/privacy", "/admin/login",
];
const NON_PAGE = ["/sitemap.xml", "/robots.txt", "/manifest.webmanifest"];

const ENT = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  middot: "·", mdash: "—", ndash: "–", hellip: "…",
  rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”",
};
const decode = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);

/**
 * The text a sighted reader sees. Comments come out FIRST because Next splits a
 * sentence across `<!-- -->` boundaries, so a raw match on delivered bytes sees
 * two half-sentences and matches neither. Scripts come out because the RSC
 * flight payload repeats every string on the page.
 */
const visible = (html) => decode(html
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/<script[\s\S]*?<\/script>/gi, " ")
  .replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** Text that reaches assistive technology without ever being visible. */
const attrsOf = (html) => [...html.replace(/<!--[\s\S]*?-->/g, "")
  .matchAll(/\b(aria-label|aria-description|alt|title)\s*=\s*"([^"]*)"/gi)]
  .map(([, a, v]) => ({ attr: a, value: decode(v) }));

/**
 * Rendered meta descriptions - Open Graph and Twitter included.
 *
 * `visible()` strips every tag, so a claim living in a `content=` attribute is
 * invisible to it. That is a real gap and not a hypothetical one: three
 * descriptions published the owner-attested renovation figures as unqualified
 * fact while all three visible stat grids carried the attribution correctly.
 * A search result is a public claim surface.
 */
const metaOf = (html) => [...html.replace(/<!--[\s\S]*?-->/g, "")
  .matchAll(/<meta[^>]+(?:name|property)\s*=\s*"([^"]*)"[^>]*content\s*=\s*"([^"]*)"/gi)]
  .filter(([, n]) => /description/i.test(n))
  .map(([, n, c]) => ({ name: n, value: decode(c) }));

const ldOf = (html) => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
  .map(([, b]) => { try { return JSON.parse(b); } catch { return null; } }).filter(Boolean);

/**
 * Claim families. Each matches the CLAIM, including its abbreviations and its
 * possessive form. "LICENSED & INSURED" was hunted three times while
 * "LIC. & INSURED - THE STATE" sat in the footer, and "my license"
 * shipped past a sweep looking for "licensed & insured".
 */
const CLAIMS = [
  ["corporate form", /\bLLC\b|\bL\.L\.C\.|limited liability company|\bPLLC\b/i],
  ["credential", /licen[sc]ed\s*(&|and)\s*insured|\blic\.?\s*(&|and)\s*insured|fully insured|\bbonded\b|workers'?\s*comp|general liability|my insurance/i],
  ["possessive credential", /\b(my|his|our|their)\s+(licen[cs]e|credential|certificat(?:e|ion)|registration|accreditation)s?\b/i],
  ["founding year", /\bEST\.?\s*2023\b/i],
  ["copyright range", /©\s*\d{4}\s*[-–]\s*\d{4}/],
  ["service area", /\bservice[-\s]?areas?\b/i],
  ["zone label", /\bzones?\s+[ab]\b/i],
  ["primary metro", /\bprimary\s+metro\b/i],
  ["we work across", /\bwe\s+work\s+across\b/i],
  ["Anytown metro as a limit", /\bAnytown metro\b/i],
  ["the surrounding region", /\bthe surrounding region\b/i],
  ["measured response", /≤\s*1\s*BD/i],
];

/**
 * Removing a wrong answer must not degrade into no answer, so the survivors are
 * asserted too. A banned-word list alone would call a blank page a pass.
 */
const MUST_SURVIVE = [
  ["Anytown present", (t) => /Anytown/i.test(t)],
  ["50+ figure", (t) => /100\+/.test(t)],
  ["1.2M+ figure", (t) => /1\.2M\+/.test(t)],
  ["$10M+ figure", (t) => /\$25M\+/.test(t)],
  ["one-business-day commitment", (t) => /one business day|1 BD/i.test(t)],
];

/**
 * REGULATED-ROLE ASSERTIONS, added 2026-08-10 with the advisory-scope correction.
 *
 * the state contractor statute defines a contractor to include a person who for a fee
 * "accepts, or offers to accept, orders or contracts for performing, managing,
 * or superintending" construction, and 54.1-1103(A) prohibits engaging "or
 * offering to engage" in contracting work without a licence. The statute
 * reaches the OFFER, so the delivered marketing copy is itself the exposure -
 * which is exactly why this belongs in the gate that reads what production
 * SERVES and not only in the one that reads source. On 2026-08-10 the live
 * /consulting/project-management page headlined "SOMEBODY OWNS THE DATE" and
 * sold "schedule ownership" while the corrected source sat unmerged.
 *
 * THIS TAKES NO POSITION ON WHETHER A LICENCE IS REQUIRED. That question is
 * open (U1/U2/U2b) and goes to the state licensing board. It enforces one thing: production does not
 * ASSERT the regulated role while the question is open.
 *
 * EVERY PATTERN IS AFFIRMATIVE-ONLY, ON PURPOSE. The remedy for this exposure
 * is a paragraph that NAMES the regulated roles in order to disclaim them -
 * "not the contractor, construction manager, or superintendent". A bare word
 * ban would fail on its own remedy, and a guard that fails its own remedy is
 * the guard that gets deleted. So these match a first-person claim to the role
 * ("I am the construction manager") and never the noun alone, and the
 * disclaimer is fed through them below as a live false-positive control.
 */
const REGULATED = [
  ["runs the job", /\bI run the (job|work|build|project)\b|\brun the owner'?s side\b/i],
  ["owns the schedule", /\bowns? the (date|schedule|calendar|job)\b|\bschedule ownership\b/i],
  ["decides for the owner", /\bdecide on your behalf\b/i],
  ["is the manager or super", /\bI am (?:the |your )?(?:construction manager|superintendent)\b|\bI (?:manage|superintend|direct) the (?:construction|job|work|build|trades|means)\b/i],
  ["pulls permits as contractor", /\b(?:we|I) (?:pull|obtain) (?:the )?permits\b/i],
  ["offers construction project management", /\bconstruction project management\b/i],
];

/**
 * The affirmative half. Banning the claim is satisfied by a blank page, and the
 * source suite proved this is not hypothetical: deleting the boundary paragraph
 * left 608/608 green. So the delivered page is required to carry it.
 */
const BOUNDARY_PAGE = "/consulting/project-management";
const BOUNDARY_MUST = [
  ["says who advises and who decides", /I advise; you decide/i],
  ["disclaims contractor", /is not the contractor/i],
  ["disclaims construction manager", /construction manager/i],
  ["disclaims superintendent", /superintendent/i],
  ["disclaims directing means and methods", /means and methods/i],
];

const pages = [];
for (const p of [...PAGES, ...NON_PAGE]) {
  try {
    const r = await fetch(`${BASE}${p}`, { redirect: "follow", headers: { "Cache-Control": "no-cache" } });
    const body = await r.text();
    pages.push({ p, status: r.status, body, text: visible(body), attrs: attrsOf(body), ld: ldOf(body), meta: metaOf(body) });
  } catch (e) {
    pages.push({ p, status: 0, body: "", text: "", attrs: [], ld: [], meta: [], err: e.message });
  }
}

console.log(`target : ${BASE}`);
console.log(`mode   : ${INVENTORY ? "INVENTORY" : "ACCEPTANCE"}`);
console.log(`urls   : ${pages.length}\n`);

const unreachable = pages.filter((x) => x.status !== 200);
if (unreachable.length) {
  console.log(`**UNREACHABLE**: ${unreachable.map((x) => `${x.p}=${x.status}${x.err ? " " + x.err : ""}`).join(" ")}\n`);
}

/**
 * Positive control. An earlier run of this sweep reported "0/0 pages
 * attributed" as a PASS when every fetch had silently failed. Absence proves
 * nothing until you have shown the instrument can see presence.
 */
const live = pages.filter((x) => x.status === 200 && x.text.length > 80);
const controlOk = live.length >= PAGES.length - 1 && live.some((x) => /Acme Advisory/i.test(x.text));
console.log(`positive control: ${controlOk ? "OK" : "**FAILED - measured nothing; everything below is meaningless**"} (${live.length} pages with content)\n`);

let failures = 0;
console.log("=== CLAIM FAMILIES ===");
for (const [label, re] of CLAIMS) {
  const hits = [];
  for (const x of pages) {
    if (re.test(x.text)) hits.push(x.p);
    if (x.attrs.some((a) => re.test(a.value))) hits.push(`${x.p}[attr]`);
    if (re.test(JSON.stringify(x.ld))) hits.push(`${x.p}[json-ld]`);
    if (x.meta.some((m) => re.test(m.value))) hits.push(`${x.p}[meta]`);
  }
  const uniq = [...new Set(hits)];
  if (INVENTORY) {
    console.log(`${uniq.length ? "PRESENT" : "absent "}  ${label.padEnd(24)} ${uniq.join(", ")}`);
    if (uniq.length) {
      const sample = pages.find((x) => re.test(x.text));
      const m = sample?.text.match(new RegExp(`.{0,60}${re.source}.{0,60}`, "i"));
      if (m) console.log(`           "...${m[0].trim()}..."`);
    }
  } else {
    if (uniq.length) failures += 1;
    console.log(`${uniq.length ? "**FAIL**" : "PASS"}  ${label.padEnd(24)} ${uniq.join(", ")}`);
  }
}

/**
 * A REGIONAL service area, not the property. The release branch deliberately
 * sets `areaServed: "Worldwide"` - the approved model - so banning the property
 * would fail correct code and invite someone to weaken this check.
 */
console.log("\n=== GEOGRAPHIC JSON-LD ===");
const regional = new Set();
for (const x of pages) {
  const json = JSON.stringify(x.ld);
  if (/"@type":\s*"AdministrativeArea"/.test(json)) regional.add(`${x.p}: AdministrativeArea node`);
  const county = json.match(/(West County|South County|North County|Outer County|Outer County|Outer County|Outer County)\s+County/i);
  if (county) regional.add(`${x.p}: ${county[0]}`);
}
if (regional.size === 0) console.log(INVENTORY ? "absent   none" : "PASS  no regional service area emitted");
else { if (!INVENTORY) failures += 1; for (const g of regional) console.log(`${INVENTORY ? "PRESENT" : "**FAIL**"}  ${g}`); }

console.log("\n=== MUST SURVIVE ===");
const all = live.map((x) => x.text).join("\n");
for (const [label, fn] of MUST_SURVIVE) {
  const ok = fn(all);
  if (!ok && !INVENTORY) failures += 1;
  console.log(`${ok ? "PASS" : "**FAIL**"}  ${label}`);
}

console.log("\n=== ATTRIBUTION ===");
const statPages = live.filter((x) => /100\+|1\.2M\+|\$25M\+/.test(x.text));
const missing = statPages.filter((x) => !/own count of his operating history/i.test(x.text)).map((x) => x.p);
if (INVENTORY) {
  console.log(`stat pages: ${statPages.map((x) => x.p).join(", ") || "none"}`);
  console.log(`attributed: ${statPages.length - missing.length}/${statPages.length}`);
} else {
  const ok = statPages.length >= 3 && missing.length === 0;
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "**FAIL**"}  every page showing a statistic carries the attribution  (${statPages.length - missing.length}/${statPages.length}; missing: ${missing.join(",") || "none"})`);
}

/**
 * Metadata attribution. Separate from the visible ATTRIBUTION check above
 * because it failed independently: all three visible stat grids carried the
 * attribution while three meta descriptions published the same figures as
 * unqualified fact. A surface that agrees with another surface proves nothing
 * about a third.
 */
console.log("\n=== METADATA ATTRIBUTION ===");
const FIGURE = /100\+|\$25M\+|1\.2M\+|1\.2 million/;
const metaWithFigure = live.flatMap((x) => x.meta.filter((m) => FIGURE.test(m.value)).map((m) => ({ p: x.p, ...m })));
const metaUnattributed = metaWithFigure.filter((m) => !/own count/i.test(m.value));
if (INVENTORY) {
  console.log(`descriptions carrying a figure: ${metaWithFigure.length}`);
  for (const m of metaWithFigure) console.log(`  ${m.p} [${m.name}] "${m.value.slice(0, 120)}..."`);
  console.log(`unattributed: ${metaUnattributed.length}`);
} else {
  // A zero here would be vacuous if the figures had simply been deleted from
  // metadata, so presence is asserted before absence-of-unattributed.
  const ok = metaWithFigure.length >= 3 && metaUnattributed.length === 0;
  if (!ok) failures += 1;
  console.log(
    `${ok ? "PASS" : "**FAIL**"}  every meta description carrying a figure states whose count it is ` +
      `(${metaWithFigure.length - metaUnattributed.length}/${metaWithFigure.length}; missing: ${metaUnattributed.map((m) => `${m.p}[${m.name}]`).join(",") || "none"})`,
  );
}

/**
 * Each surface is reported separately rather than merged into one verdict. They
 * fail independently: this project has already shipped a run where all three
 * visible stat grids carried an attribution and three meta descriptions did
 * not. "The page is clean" is not a statement about its structured data.
 */
console.log("\n=== REGULATED ROLE (visible / accessible-name / JSON-LD / metadata) ===");
for (const [label, re] of REGULATED) {
  const hits = [];
  for (const x of pages) {
    if (re.test(x.text)) hits.push(x.p);
    if (x.attrs.some((a) => re.test(a.value))) hits.push(`${x.p}[a11y-name]`);
    if (re.test(JSON.stringify(x.ld))) hits.push(`${x.p}[json-ld]`);
    if (x.meta.some((m) => re.test(m.value))) hits.push(`${x.p}[meta]`);
  }
  const uniq = [...new Set(hits)];
  if (INVENTORY) {
    console.log(`${uniq.length ? "PRESENT" : "absent "}  ${label.padEnd(36)} ${uniq.join(", ")}`);
    if (uniq.length) {
      const sample = pages.find((x) => re.test(x.text));
      const m = sample?.text.match(new RegExp(`.{0,70}(?:${re.source}).{0,70}`, "i"));
      if (m) console.log(`           "...${m[0].trim()}..."`);
    }
  } else {
    if (uniq.length) failures += 1;
    console.log(`${uniq.length ? "**FAIL**" : "PASS"}  ${label.padEnd(36)} ${uniq.join(", ")}`);
  }
}

console.log("\n=== ADVISORY SCOPE BOUNDARY (delivered, not merely stored) ===");
const boundaryPage = pages.find((x) => x.p === BOUNDARY_PAGE);
if (!boundaryPage || boundaryPage.status !== 200) {
  if (!INVENTORY) failures += 1;
  console.log(`**FAIL**  ${BOUNDARY_PAGE} did not load (status ${boundaryPage?.status ?? "none"}) - nothing below was measured`);
} else {
  for (const [label, re] of BOUNDARY_MUST) {
    const ok = re.test(boundaryPage.text);
    if (!ok && !INVENTORY) failures += 1;
    console.log(`${ok ? "PASS" : "**FAIL**"}  ${label}`);
  }
  /**
   * The remedy must not trip the guard that protects it. Run live rather than
   * asserted once in a comment, because the paragraph and the patterns can
   * drift apart independently after this file is written.
   */
  const disclaimer = boundaryPage.text.match(/I advise; you decide\.[\s\S]{0,500}/i)?.[0] ?? "";
  const selfTripped = REGULATED.filter(([, re]) => re.test(disclaimer)).map(([l]) => l);
  const controlLive = disclaimer.length > 100;
  const ok = controlLive && selfTripped.length === 0;
  if (!ok && !INVENTORY) failures += 1;
  console.log(
    `${ok ? "PASS" : "**FAIL**"}  the disclaimer itself trips no regulated-role pattern ` +
      `(${controlLive ? `${disclaimer.length} chars read` : "**read nothing - control failed**"}` +
      `${selfTripped.length ? `; tripped: ${selfTripped.join(", ")}` : ""})`,
  );
}

console.log("\n=== ADVISORY NAMING ===");
if (boundaryPage?.status === 200) {
  const naming = [
    ["title is advisory, not project management", () => /Owner'?s Advisory/i.test(boundaryPage.body) && !/Project Management \(Owner'?s Rep\)/i.test(boundaryPage.body)],
    ["no owner's-representative offer in metadata", () => !boundaryPage.meta.some((m) => /owner'?s[-\s]represent(ative|ation)/i.test(m.value))],
    ["JSON-LD knowsAbout drops construction project management", () => !/construction project management/i.test(JSON.stringify(boundaryPage.ld))],
  ];
  for (const [label, fn] of naming) {
    const ok = fn();
    if (!ok && !INVENTORY) failures += 1;
    console.log(`${ok ? "PASS" : "**FAIL**"}  ${label}`);
  }
}

if (!INVENTORY) {
  const pass = failures === 0 && controlOk;
  console.log(`\n=== ACCEPTANCE: ${pass ? "PASS" : "FAIL"} (${failures} failing checks) ===`);
  process.exit(pass ? 0 : 1);
}
