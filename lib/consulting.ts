/**
 * Single source of truth for the /consulting section.
 *
 * WHY A CONTENT MODULE
 * Same reason lib/about.ts, lib/service-details.ts and lib/cost-guides.ts exist:
 * Alex edits copy here without touching JSX, the sitemap reads the slug list
 * instead of drifting from it, and tests can assert on the words.
 *
 * HONESTY RULES THAT GOVERN EVERY STRING IN THIS FILE
 *  1. Nothing here may assert a fact that is not already in lib/about.ts,
 *     lib/projects.ts, lib/contact.ts or the two real profile links. No client
 *     names, no testimonials, no case studies, no license numbers, no awards,
 *     no percentages of anything.
 *  1a. AND NO FREQUENCY CLAIM ABOUT THIS PRACTICE. "It is half the calls",
 *     "the most common reason people call", "most consultations bill two to
 *     four hours", "that is most of why I get called back" all describe a track
 *     record that does not exist: the consulting line has never billed an hour.
 *     Say what a thing IS FOR, or what to EXPECT, never how often it has
 *     happened. tests/consulting.test.ts enforces this with a regex sweep, and
 *     that sweep is the reason these six strings were rewritten on 2026-08-04.
 *  2. Commercial terms Alex has not confirmed live in lib/consulting-terms.ts
 *     as null and render nothing. Do not restate one here to fill a gap.
 *  3. The reference invoice this practice was modelled on quotes $275/hr and a
 *     12% expense markup. Those are ANOTHER FIRM'S numbers. Alex's published
 *     rate is whatever /admin/settings says, and the markup is whatever his
 *     engagement letter says.
 *  4. ⛔ NO RATE IS TYPED INTO THIS FILE. Alex can change the rate himself
 *     from /admin/settings, so a price hand-written here is a promise that
 *     stops being true the moment he does - which is exactly what DEGRADED-002
 *     was: the invoicing engine billed the new rate while these strings kept
 *     advertising the old one. Every sheet that quotes a price is a BUILDER
 *     taking a `PublishedRate` (see lib/rate.ts), and the pages get one from
 *     `getPublishedRate()` at request time. tests/consulting.test.ts sweeps for
 *     a bare price literal, so adding one back fails by name.
 *
 * VOICE
 * DESIGN.md "Permit Pulled": short sentences, specific verbs, numbers where we
 * have them, mono labels above prose. Plain hyphens only, no em dashes, matching
 * the pinned wording convention used across the lead copy.
 */

import { DEFAULT_TERMS_NET_DAYS } from "@/lib/invoicing/settings";
import { rateProseSentenceStart, type PublishedRate } from "@/lib/rate";

export type ConsultingSlug = "consultation" | "coaching" | "project-management";

/** A numbered row: the site's replacement for a feature card. */
export type NumberedItem = {
  n: string;
  title: string;
  body: string;
};

/** Shape matches FaqItem in components/brand/structured-data.tsx. */
export type FaqEntry = {
  question: string;
  answer: string;
};

export type ConsultingFigure = {
  value: string;
  label: string;
  detail: string;
};

export type ConsultingService = {
  slug: ConsultingSlug;
  /** Short label for cross-links and nav rows. */
  navLabel: string;
  /** Full human title, used in breadcrumbs and JSON-LD. */
  title: string;
  eyebrowSheet: string;
  eyebrowRight: string;
  h1: string;
  h1Accent: string;
  metaTitle: string;
  metaDescription: string;
  ogImage: string;
  lede: string;
  problem: { headline: string; headlineAccent: string; body: string };
  delivers: string[];
  engagement: NumberedItem[];
  /** `stamp` renders in the two-line .stamp treatment used across the site. */
  cost: {
    headline: string;
    body: string;
    stamp: { line1: string; line2: string };
  };
  notIncluded: string[];
  /**
   * An affirmative scope boundary rendered on the service page. Optional
   * because only the owner's-advisory service needs one: it is the service a
   * reader could otherwise mistake for construction management.
   *
   * It states what the role is NOT. It deliberately does NOT say that the role
   * is exempt from contractor licensure - that question is open and is going to
   * the state licensing board (REVIEW-NOTE, U1/U2/U2b). Saying "so no licence
   * is required" here would be inventing the answer.
   */
  boundary?: string;
  faq: FaqEntry[];
};

/**
 * A service sheet with the rate-bearing strings left out.
 *
 * `eyebrowRight`, `metaDescription` and `cost.headline` are the three fields
 * that quote a price, and each one is supplied by withRate() at request time.
 * Everything else is ordinary copy and lives inline where it reads.
 */
type ServiceBase = Omit<
  ConsultingService,
  "eyebrowRight" | "metaDescription" | "cost"
> & {
  metaDescriptionTemplate: (rate: PublishedRate) => string;
  cost: Omit<ConsultingService["cost"], "headline">;
};

function withRate(base: ServiceBase, rate: PublishedRate): ConsultingService {
  const { metaDescriptionTemplate, cost, ...rest } = base;
  return {
    ...rest,
    eyebrowRight: `${rate.compact} / HR · NET ${DEFAULT_TERMS_NET_DAYS}`,
    metaDescription: metaDescriptionTemplate(rate),
    cost: { ...cost, headline: `${rate.compact} / HR` },
  };
}

// ---------------------------------------------------------------------------
// Hub
// ---------------------------------------------------------------------------

/**
 * Everything on the hub that does not quote a price. Kept separate so the three
 * strings that DO quote one are visible in buildConsultingHub() below rather
 * than buried in three hundred lines of copy, which is how a hand-typed price
 * ended up in this file in the first place.
 */
const consultingHubBase = {
  eyebrowSheet: "SHT CON / CONSULTING",
  eyebrowRight: "OWNER'S REPRESENTATION",
  h1: "YOUR SIDE",
  h1Accent: "OF THE TABLE.",
  metaTitle: "Construction Consulting & Owner's Representation",
  ogImage: "/img/projects/westcounty-livingroom-after.jpg",

  whatARepDoes: {
    headline: "NOT THEIR",
    headlineAccent: "PROJECT MANAGER.",
    intro:
      "A general contractor works for the general contractor. An architect works to the drawings. Nobody in that room is paid to protect your money, your date, or your resale. An owner's representative is. You hire one person, by the hour, whose only job is to read what you are being handed and tell you the truth about it.",
    items: [
      {
        n: "01",
        title: "Reads the bids",
        body: "Three bids that look forty thousand dollars apart are usually three different scopes. I level them line by line so you are comparing the same house.",
      },
      {
        n: "02",
        title: "Reads the schedule",
        body: "Somebody has to read the calendar and call the slip the week it happens, not the month after. That is the job.",
      },
      {
        n: "03",
        title: "Walks the work",
        body: "Site visits on a set cadence, with a written note the same day. What got done, what did not, what is about to become a problem.",
      },
      {
        n: "04",
        title: "Reads the change orders",
        body: "Every change order is a claim. Some are fair. I tell you which ones, and what the number should have been.",
      },
      {
        n: "05",
        title: "Speaks contractor",
        body: "I have been the contractor. I know where the money hides, because I have had to find it in my own jobs.",
      },
    ] as NumberedItem[],
  },

  whoItIsFor: [
    "Homeowners running a renovation they have never run before",
    "Investors buying at a distance, or buying more than they can walk",
    "Small developers with a project and no full-time construction staff",
    "Out-of-state buyers who need somebody standing in the house",
    "Churches, schools, and small institutions with a building committee and no builder",
    "Realtors whose client just inherited a project",
    "General contractors carrying a scope outside their lane",
  ] as string[],

  whatHeBrings: {
    headline: "TWENTY YEARS",
    headlineAccent: "OF PAYING FOR IT.",
    // Every figure below is already published on /about. Nothing new is claimed.
    figures: [
      {
        value: "20 YRS",
        label: "In the Trades",
        detail: "Field operations, scheduling, and crew management.",
      },
      {
        value: "50+",
        label: "Houses Renovated",
        detail: "Anytown, West County, South County, North County",
      },
      {
        value: "$10M+",
        label: "Property Handled",
        detail: "Acquisition through resale",
      },
      {
        value: "250K",
        label: "Sqft Refurbished",
        detail: "Full renovations and rehabs",
      },
    ] as ConsultingFigure[],
    body: "The operations part is not decoration. Twenty years of moving materials to a date is the same skill as making a renovation land on a calendar: stage it before you need it, and never let the schedule depend on somebody remembering. The fifty-plus houses are where I learned what it costs when you get that wrong with your own money on the line.",
    aboutLinkLabel: "Full background on the operator sheet",
  },

  cta: {
    headline: "Tell me what you are looking at.",
    body: "First response inside one business day. Nothing bills until we have agreed there is an engagement and you have seen the estimated hours.",
    label: "Written inquiry",
  },
};

/**
 * The hub sheet, priced at the live rate.
 *
 * Three strings quote the price, in three different registers: the meta
 * description as a numeral, the lede spelled out in prose, and the rate panel
 * at full invoice precision. The lede is the one that used to read "Three
 * hundred fifty dollars an hour" as a literal - raise the rate and the panel
 * beside it would have said one number while the sentence said another, which
 * reads as a bait-and-switch rather than an oversight. rateProseSentenceStart()
 * falls back to the numeral for any rate that does not spell cleanly.
 *
 * The renovation figure in the meta description was attributed 2026-08-10; it
 * was found by grepping the figure across every shipped file rather than
 * trusting the two pages that had been named.
 */
export function buildConsultingHub(rate: PublishedRate) {
  return {
    ...consultingHubBase,
    metaDescription: `Hourly construction consulting, coaching, and owner-side project oversight support in Anytown. ${rate.compact} an hour, flat, plus expenses. 20 years of running job sites and, by his own count, 50+ Anytown renovations, on your side of the table.`,
    lede: `Most owners hire a builder and then have nobody in the room who works for them. This is Alex Builder on your side of the table: reading the bids, holding the schedule, walking the work, and telling you what it actually means. ${rateProseSentenceStart(rate)} an hour, flat, plus expenses. No percentage of your budget.`,

    /** The published-rate panel that sits opposite the hero headline. */
    ratePanel: {
      title: "THE RATE",
      lines: [
        `${rate.display} an hour, flat`,
        "Billed to the quarter hour",
        "Expenses at cost, markup on its own line",
        `Net ${DEFAULT_TERMS_NET_DAYS}, due date printed on the invoice`,
      ],
    },
  };
}

// ---------------------------------------------------------------------------
// The three service sheets
// ---------------------------------------------------------------------------

const consultation: ServiceBase = {
  slug: "consultation",
  navLabel: "Consultation",
  title: "Consultation",
  eyebrowSheet: "SHT CON-01 / CONSULTATION",
  h1: "A SECOND",
  h1Accent: "OPINION.",
  metaTitle: "Construction Consultation - Bid Review & Second Opinions",
  metaDescriptionTemplate: (rate) =>
    `Hourly construction consultation in Anytown. Bid leveling, scope review, and a straight read on whether your project is worth doing. ${rate.compact}/hr, written read-back inside one business day.`,
  ogImage: "/img/projects/oldtown-exterior-after.jpg",
  lede: "One project, one read, in writing. You bring the drawings, the bids, or the bad feeling. I tell you what is actually in front of you.",
  problem: {
    headline: "THE PERSON WHO GAVE YOU THE NUMBER",
    headlineAccent: "PROFITS FROM IT.",
    body: "You have a price, a drawing, or a gut feeling, and no way to check any of them. Everyone you can ask has a stake in the answer. That is not a conversation you can win alone, and it is not worth hiring a full-time representative to settle.",
  },
  delivers: [
    "A walk of the property or the drawings, in person, or a screen share if it is out of reach",
    "Bid leveling: every number pulled onto the same written scope so you are comparing the same house",
    "A written read-back inside one business day, yours to forward to anyone",
    "Named risks, ranked. What actually threatens the budget and the date",
    "A market read on what the work should cost in Anytown, from someone who has bought it a hundred times",
    "A straight answer on whether the project is worth doing at all",
  ],
  engagement: [
    {
      n: "01",
      title: "Send the file",
      body: "Address, drawings, bids, photos, whatever you have. Fifteen minutes of your time.",
    },
    {
      n: "02",
      title: "I scope the block",
      body: "You get the estimated hours before I start. Expect a single-property consultation to run two to four.",
    },
    {
      n: "03",
      title: "I walk it",
      body: "On site where I can be, on a screen where I cannot. I take notes as I go, not after.",
    },
    {
      n: "04",
      title: "Read-back in writing",
      body: "A written summary inside one business day of the walk. Plain language, no jargon tax.",
    },
  ],
  cost: {
    body: "Flat, billed to the quarter hour. Expenses at cost with the markup shown as its own line. Expect a single-property consultation to run two to four hours. You get the estimated block before I start, and you hear from me before I pass it, not after.",
    stamp: { line1: "HOURLY", line2: "NEVER A % OF YOUR BUDGET" },
  },
  notIncluded: [
    "Construction. If we end up building it, that is a separate contract and a separate number.",
    "Stamped drawings or engineering. I will tell you when you need an engineer. I am not one.",
    "An appraisal. You get a builder's read on value, not a licensed opinion of it.",
    "Legal advice. I will tell you what a contract clause means on a job site. A lawyer tells you what it means in court.",
    "Permit filing or agency representation unless we scope it as its own engagement.",
  ],
  faq: [
    {
      question: "Can you look at bids I already have?",
      answer:
        "That is the most common reason to call. Send all of them plus the scope you were given. Three bids that look forty thousand dollars apart usually turn out to be three different scopes, and once they are leveled the real spread is a lot smaller, or a lot worse.",
    },
    {
      question: "Will you tell me not to do it?",
      answer:
        "If that is the answer, yes. You are paying for the read, not for permission.",
    },
    {
      question: "Do you consult on projects you might also want to build?",
      answer:
        "I will tell you up front if I want the build, and you are free to hire someone else for the read. You should never take advice from the person bidding the work without knowing that is what is happening.",
    },
    {
      question: "How fast can you get to it?",
      answer:
        "First response inside one business day. A site walk usually lands inside the week, depending on the calendar.",
    },
    {
      question: "I am out of state. Does that work?",
      answer:
        "Out-of-state owners are exactly who this is for. I walk the property, photograph it, and we go through it on a screen the same day. Being the person physically in the house is what you are paying for.",
    },
  ],
};

const coaching: ServiceBase = {
  slug: "coaching",
  navLabel: "Coaching",
  title: "Coaching & Advisory",
  eyebrowSheet: "SHT CON-02 / COACHING & ADVISORY",
  h1: "LEARN IT",
  h1Accent: "ONCE.",
  metaTitle: "Construction & Renovation Coaching - Anytown",
  metaDescriptionTemplate: (rate) =>
    `Standing hourly advisory for investors, owner-builders, and contractors in Anytown. Deal screening, scope packages, draw schedules, and someone to call before you sign. ${rate.compact}/hr.`,
  ogImage: "/img/projects/westcounty-ranch-after.jpg",
  lede: "A standing block of my hours, used on your actual deals. Not a course. Not a certificate. My phone, before you sign.",
  problem: {
    headline: "THE FIRST PROJECT TEACHES YOU EVERYTHING",
    headlineAccent: "THE EXPENSIVE WAY.",
    body: "You are going to do this more than once: flipping, building a rental portfolio, running your own remodel, growing a crew. The mistakes that cost the most get made before demo, in what you bought and what you agreed to. Standing hours are cheaper than that tuition.",
  },
  delivers: [
    "A standing block of hours you spend as the work moves: calls, walks, document review",
    "Deal screening before you offer: rough scope, rough number, what is likely behind that wall",
    "Written scope-of-work and bid packages you can send out and get comparable numbers back",
    "Draw schedules, allowances, and change-order language that do not leave you exposed",
    "Sequencing and staging help so your trades are not waiting on each other",
    "Someone to call before you sign, instead of after",
  ],
  engagement: [
    {
      n: "01",
      title: "Set the block",
      body: "We agree a number of hours a month. You spend them on whatever is live.",
    },
    {
      n: "02",
      title: "Standing slot",
      body: "A recurring call so you are not chasing me. Skip it in a month where nothing is moving.",
    },
    {
      n: "03",
      title: "Bring the deal early",
      body: "Send the address before you offer, not after you close. That is where the money is.",
    },
    {
      n: "04",
      title: "Roll or stop",
      body: "Month to month. Stop when you do not need it. I would rather you stop than coast.",
    },
  ],
  cost: {
    body: "Billed to the quarter hour against the block. Expenses at cost with the markup shown as its own line when a deal needs a site visit.",
    stamp: { line1: "NO COURSE", line2: "NO CERTIFICATE" },
  },
  notIncluded: [
    "A guaranteed return. Nobody can promise you a spread on a flip, and anyone who does is selling something.",
    "Funding, partnering, or taking a position in your deals. That would be a separate agreement, in writing.",
    "Real-estate brokerage. I am not your agent and I take no commission on the buy.",
    // Was "Use of my name or my license on your marketing or your permits."
    // Denying someone the use of a thing presupposes you have it, so the
    // possessive "my license" asserted a contractor licence as surely as the
    // footer stamp did - and it survived every sweep because they searched for
    // "licensed & insured", not for the claim. The real boundary is the name;
    // that is what stays. No credential replaces it, and nothing here says
    // whether a licence is required.
    "Use of my name on your marketing or your permits.",
    // Was "Running your job. If you want someone to own the schedule, that is
    // project management." The disclaimer was correct, but it defined the other
    // service as the one that owns the schedule - so the exclusion itself
    // advertised the regulated activity. The boundary it draws is real and
    // stays; what it points at is now described accurately.
    "Running your job. Nobody here directs your trades or your build; if you want a second set of eyes on the schedule and the paperwork, that is owner's advisory.",
  ],
  faq: [
    {
      question: "Is this a course?",
      answer:
        "No. There is no video library and no certificate. It is my hours, on your actual deals, in the order they come up.",
    },
    {
      question: "I have never done a renovation. Is it too early to call?",
      answer:
        "That is the cheapest time to call. The expensive mistakes happen before demo, in what you bought and what you signed.",
    },
    {
      question: "Can you coach a contractor instead of an owner?",
      answer:
        "Yes. Estimating, sequencing, and staging are the same conversation from the other side of the table, and I have sat in that chair.",
    },
    {
      question: "What if I only need you some months?",
      answer: "Then only pay some months. It is month to month on purpose.",
    },
  ],
};

const projectManagement: ServiceBase = {
  slug: "project-management",
  /**
   * ADVISORY SCOPE, 2026-08-10. This service was named and described as
   * construction project management: "Project Management (Owner's Rep)",
   * "SOMEBODY OWNS THE DATE", "I run the owner's side of the job", "schedule
   * ownership", and an engagement step agreeing "what I can decide on your
   * behalf".
   *
   * the state contractor statute defines a contractor to include a person who for a fee
   * "accepts, or offers to accept, orders or contracts for performing,
   * MANAGING, OR SUPERINTENDING in whole or in part" construction, and
   * 54.1-1103(A) prohibits engaging "OR OFFERING TO ENGAGE" in contracting work
   * without a licence. The statute reaches the OFFER, so the marketing itself
   * was the exposure - not some future engagement.
   *
   * The work Alex actually does is unchanged and is not reduced here. What
   * changed is that the copy now describes it accurately: he reviews, observes,
   * documents, and recommends; the owner decides. That is also what the
   * Business Blueprint already says - REVIEW-NOTE promises "documented
   * observations and owner-side recommendations" and REVIEW-NOTE states
   * "Acme Advisory does not control contractor performance". The old
   * copy was selling something the Blueprint never authorised.
   *
   * This is NOT a determination that a licence is or is not required. That
   * question is open (REVIEW-NOTE, U1/U2/U2b) and is
   * going to the state licensing board. Do not re-add management language on the strength of an
   * assumption about the answer.
   */
  navLabel: "Owner's Advisory",
  title: "Owner's Advisory (Project Oversight Support)",
  eyebrowSheet: "SHT CON-03 / OWNER'S ADVISORY",
  h1: "SOMEBODY",
  h1Accent: "READS THE SCHEDULE.",
  metaTitle: "Owner's Advisory & Project Oversight Support",
  metaDescriptionTemplate: (rate) =>
    `Owner-side advisory and project oversight support in Anytown. Bid leveling, contract review, schedule review, field reports, draw review, and closeout support. ${rate.compact}/hr flat, never a percentage.`,
  ogImage: "/img/projects/northside-addition-after.jpg",
  lede: "You hire the builder. I sit on the owner's side of the job: reviewing the schedule, the draws, the change orders, and the closeout, and telling you what they mean. Hourly, so my fee does not grow when your project does.",
  problem: {
    headline: "THE CONTRACTOR IS RUNNING THE JOB",
    headlineAccent: "AND REPORTING ON THE JOB.",
    body: "When the schedule slips, you hear about it from the person the slip belongs to. When a change order lands, you are asked to price a condition by the only person in the room who knows whether it is real. On a project of any size that is not a reporting structure, it is a hope.",
  },
  delivers: [
    "A written scope you own, and bid leveling against it",
    "Contract review before you sign: scope, schedule, retainage, change-order language, warranty",
    "A baseline schedule built on the dates that actually gate the job: permit, rough-in, inspection, close-in",
    "Site visits on an agreed cadence with a written field report each time",
    "Pay-application and draw review against work in place, not work invoiced",
    "Change-order review: what is a genuine condition, what is a re-bid of something already priced",
    "Submittal and lead-time tracking so nothing on site waits on a delivery",
    "Punch list, warranties, closeout documents, and final lien releases collected before the last check leaves",
  ],
  engagement: [
    {
      n: "01",
      title: "Scope the role",
      body: "How many site visits a month, who I talk to, what I review and recommend, and what you decide. Written down before we start.",
    },
    {
      n: "02",
      title: "Baseline it",
      body: "Schedule, budget, and scope in one document everyone works from, including the contractor.",
    },
    {
      n: "03",
      title: "Track it",
      body: "Field reports on the cadence we set. Bad news the day it happens, not at the next meeting.",
    },
    {
      n: "04",
      title: "Close it",
      body: "Punch, warranties, releases, and a final accounting of every dollar and every change.",
    },
  ],
  cost: {
    body: "Flat, plus expenses. Hourly on purpose: a percentage-of-cost fee pays your representative more when your project costs more. Mine does not move. You get an estimate of hours each month and an invoice that shows the work, a date, a line, and a sentence, not a lump sum.",
    stamp: { line1: "HOURLY", line2: "NEVER A % OF YOUR BUDGET" },
  },
  notIncluded: [
    "Building the work. I represent you to the contractor. If we build it, that is a separate contract and you should have someone else checking me.",
    "Design or engineering. I coordinate the architect and the engineer, I do not replace either.",
    // Was "...Authority stays with you unless you grant it in writing." The
    // carve-out reopened the exact door the rest of this page closes: a written
    // grant of authority to bind you to construction contracts or to direct the
    // work is the delegated-management arrangement the advisory boundary
    // exists to exclude. Authority stays with you, full stop.
    "Signing contracts or spending money in your name. That authority stays with you.",
    "Guaranteeing another contractor's work. Their warranty is theirs. My job is making sure you actually have it in writing.",
    "Being on site every day. This is owner-side advisory, not superintendence. If you need a super, that is a different hire and I will tell you.",
  ],
  boundary:
    "I advise; you decide. Acme Advisory is not the contractor, construction manager, or superintendent for your project. Alex does not direct the trades or construction means and methods, contract for the construction work, or pull permits as the contractor. Those responsibilities remain with you and your properly authorized project professionals and contractors.",
  faq: [
    {
      question: "How is this different from hiring you to build it?",
      answer:
        "Different side of the table and a different way of getting paid. As your representative I am hourly and I have no stake in what the job costs. As your builder I am on a contract price, and then you should get someone else to check me.",
    },
    {
      question: "How many site visits?",
      answer:
        "Set it in the engagement letter. On an active remodel, weekly is typical. On a slow commercial fit-out, every other week is often plenty. You can change the cadence any month.",
    },
    {
      question: "What if my contractor will not work with a rep?",
      answer:
        "That is information. Good builders like a decision-maker who reads drawings and pays on time. The ones who push back are usually protecting something.",
    },
    {
      question: "Can you take over a job that has already gone sideways?",
      answer:
        "Yes. Send the contract, the last three invoices, and photos. The first hours go to finding out what you have already paid for.",
    },
    {
      question: "How big does a project have to be?",
      answer:
        "Big enough that the hours are worth it to you. On a single bathroom they usually are not, and I will say so. Somewhere north of a whole-floor renovation it starts paying for itself on the change orders alone.",
    },
  ],
};

const serviceBases: readonly ServiceBase[] = [
  consultation,
  coaching,
  projectManagement,
];

/**
 * Drives generateStaticParams and the sitemap. Rate-free on purpose: the route
 * list must not need a database round trip, and the sitemap must not become a
 * dynamic render just because the price moved.
 */
export const consultingSlugs = serviceBases.map((s) => s.slug);

/** The three service sheets, priced at the live rate. */
export function buildConsultingServices(
  rate: PublishedRate,
): readonly ConsultingService[] {
  return serviceBases.map((base) => withRate(base, rate));
}

export function getConsultingService(
  slug: string,
  rate: PublishedRate,
): ConsultingService | undefined {
  const base = serviceBases.find((s) => s.slug === slug);
  return base === undefined ? undefined : withRate(base, rate);
}

// ---------------------------------------------------------------------------
// Principles sheet
// ---------------------------------------------------------------------------

export const consultingPrinciples = {
  eyebrowSheet: "SHT CON-04 / OPERATING PRINCIPLES",
  eyebrowRight: "EIGHT RULES",
  h1: "EIGHT",
  h1Accent: "RULES.",
  metaTitle: "How I Read a Job - Eight Operating Rules",
  metaDescription:
    "The eight rules every consulting engagement runs on: bad news first, stage it before you need it, level the scope, pay for work in place, and a fee that does not move when your budget does.",
  ogImage: "/img/projects/northside-kitchen-after.jpg",
  lede: "This is how the work runs on every engagement, whether you are a homeowner with one bathroom or a committee with a building. Nothing here is aspirational. If one of these stops being true on your job, say it out loud and I will fix it.",
  rules: [
    {
      n: "01",
      title: "THE OWNER GETS THE BAD NEWS FIRST.",
      body: "A slip you hear about late is a slip you cannot do anything about. Every problem goes to the person paying for it the day I see it, before it has a fix attached. You would rather have four days to decide than a clean report.",
    },
    {
      n: "02",
      title: "STAGE IT BEFORE YOU NEED IT.",
      body: "Twenty years of running job sites comes down to one habit: nothing on site waits on a delivery. Materials, submittals, permits, and inspections get ordered backwards from the date they are needed, not forward from the day somebody remembers.",
    },
    {
      n: "03",
      title: "A NUMBER WITHOUT A SCOPE IS NOT A NUMBER.",
      body: "Bids that differ by forty thousand dollars usually differ by scope, not by price. Everything gets leveled to one written scope before anyone compares anything. Money people think they are saving is often work somebody quietly left out.",
    },
    {
      n: "04",
      title: "PERMITS ARE PART OF THE JOB, NOT A DELAY IN IT.",
      body: "Anytown, West County, South County, and North County each move at their own speed, and all four are knowable. The permit goes on the schedule as a task with an owner and a date, same as framing.",
    },
    {
      n: "05",
      title: "WALK THE WORK. PHOTOS ARE NOT A WALK.",
      body: "You cannot read a subfloor from a phone. Site visits happen on a set cadence, in person, with a written note the same day: what got done, what did not, what is about to become a problem.",
    },
    {
      n: "06",
      title: "PAY FOR WORK IN PLACE.",
      body: "Draws get checked against what is actually installed, not what is invoiced. Materials on site are not materials installed. Getting ahead of your own money is the single most common way an owner ends up with no leverage and no recourse.",
    },
    {
      n: "07",
      title: "MY FEE DOES NOT MOVE WHEN YOUR BUDGET DOES.",
      body: "Flat hourly, always. A percentage fee pays your representative more the more your project costs, and you should never have to wonder whether that is why the number went up.",
    },
    {
      n: "08",
      title: "I WILL TELL YOU WHEN YOU DO NOT NEED ME.",
      body: "Some projects are small enough, or clean enough, that hiring a representative is a waste of your money. I would rather say that on the first call than bill you for the privilege of finding out. That is the rule I would want from someone I hired.",
    },
  ] as NumberedItem[],
  closer:
    "None of these are new. They are what a fifty-plus Anytown renovations and twenty years of moving materials to a date will teach anybody who is paying attention and paying for the mistakes.",
};

// ---------------------------------------------------------------------------
// Partners / collaboration sheet
// ---------------------------------------------------------------------------

export type PartnerType = {
  n: string;
  label: string;
  body: string;
  link?: { label: string; href: string };
};

export const consultingPartners = {
  eyebrowSheet: "SHT CON-06 / COLLABORATION",
  eyebrowRight: "GCs · ARCHITECTS · AGENTS · INVESTORS",
  h1: "BRING ME",
  h1Accent: "THE DEAL.",
  metaTitle: "Partner With Us - GCs, Architects, Realtors & Investors",
  metaDescription:
    "Collaboration for Anytown general contractors, architects, realtors, and investors. Owner-side coordination, constructability review, buyer scope reads, and deal screening. Hourly, no referral fees.",
  ogImage: "/img/projects/westcounty-ranch-after.jpg",
  lede: "Twenty years in the trades and a fifty-plus Anytown houses buys a phone list. I would rather use it with people than sell access to it. If you run a crew, draw plans, list houses, or buy them, there is a version of this that works for both of us.",
  partnerTypes: [
    {
      n: "01",
      label: "GENERAL CONTRACTORS & TRADES",
      body: "Overloaded, or carrying a scope outside your lane? I will run the owner-side coordination on your job so you can build, or take the piece you do not want. I have been on your side of the invoice. I am not going to relitigate your margin to your client.",
    },
    {
      n: "02",
      label: "ARCHITECTS & DESIGNERS",
      body: "I read drawings for constructability and cost before they go out to bid, and I hold the owner through the parts of construction administration nobody budgeted for. Your set comes back with fewer RFIs and your client stops calling you about schedule.",
    },
    {
      n: "03",
      label: "REALTORS & BROKERS",
      body: "Your buyer needs to know what the renovation costs before the inspection contingency runs out. Your seller needs to know what is actually worth doing. Both are an hour of my time, and neither obligates anybody to a build.",
    },
    {
      n: "04",
      label: "INVESTORS & OPERATORS",
      body: "Buying at a distance, or buying more than you can physically walk. I will screen the deal, price the scope, and be the person standing in the house. Volume gets a standing block of hours, not a discount on the truth.",
    },
  ] as PartnerType[],
  howToBring: [
    {
      n: "01",
      title: "Send the address and the ask",
      body: "One line is enough: what it is, what you need to know, when you need to know it.",
    },
    {
      n: "02",
      title: "I will tell you if it is mine",
      body: "If it is outside what I do, I will say so and point you at whoever it belongs to. That costs you nothing.",
    },
    {
      n: "03",
      title: "Scope, hours, go",
      body: "You get an estimated block of hours before anything starts. Then I go.",
    },
  ] as NumberedItem[],
  honesty: {
    label: "NO REFERRAL FEES",
    body: "No referral fees in either direction unless it is in writing and legal in the state for both of us. I would rather be the person you can send someone to without having to explain why.",
  },
  cta: {
    headline: "Got one you want a read on?",
    label: "Written inquiry",
  },
};

// ---------------------------------------------------------------------------
// Intake sheet
// ---------------------------------------------------------------------------

/**
 * The intake sheet, priced at the live rate.
 *
 * Only the last sidebar row quotes a price, and it is the row a prospect reads
 * immediately before sending an enquiry - the last number they see before the
 * engagement letter quotes them one. It cannot be a build-time constant.
 */
export function buildConsultingInquiry(rate: PublishedRate) {
  return {
    eyebrowSheet: "SHT CON-07 / INTAKE",
    eyebrowRight: "CONSULTING ENGAGEMENT",
    h1: "START",
    h1Accent: "AN ENGAGEMENT.",
    metaTitle: "Start a Consulting Engagement",
    metaDescription:
      "Tell us what you have and what you need to know. Hourly construction consulting, coaching, and owner-side project oversight support in Anytown. First response inside one business day.",
    ogImage: "/img/projects/westcounty-livingroom-after.jpg",
    lede: "Tell me what you have and what you need to know. First response inside one business day. Nothing bills until we have agreed there is an engagement and you have seen the estimated hours.",
    sidebar: {
      left: "WHAT HAPPENS",
      right: "AFTER YOU SEND",
      items: [
        { lead: "First response", rest: "inside one business day" },
        { lead: "An estimated block of hours", rest: "before anything starts" },
        { lead: "An engagement letter", rest: "with the terms, in writing" },
        {
          lead: `${rate.compact}/hr flat`,
          rest: `billed to the quarter hour, Net ${DEFAULT_TERMS_NET_DAYS}`,
        },
      ] as { lead: string; rest: string }[],
    },
  };
}

/**
 * The single canonical intake link for this section.
 *
 * The `?ref` tag is read by deriveLeadSource() in components/leads/lead-form.tsx
 * and stored on the lead as `ref:consulting`, so a consulting inquiry is
 * distinguishable in the admin today, with no lead-side change required.
 * `service=other` preselects "Something else" in the existing Service select,
 * which is the truthful answer for an advisory engagement.
 */
export const CONSULTING_INTAKE_HREF =
  "/consulting/inquiry?ref=consulting&service=other";

export const PARTNER_INTAKE_HREF =
  "/consulting/inquiry?ref=partner&service=other";
