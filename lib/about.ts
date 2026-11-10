/**
 * Single source of truth for the /about page copy. Edit this file to swap
 * placeholder/bio content. Each section is a separate field so a rewrite
 * never breaks the layout.
 */
import { contact } from "@/lib/contact";

export type AboutPillar = {
  number: string;
  title: string;
  body: string;
};

export type AboutFigure = {
  label: string;
  value: string;
  detail: string;
};

export const about = {
  // Hero
  heroEyebrow: "WHO RUNS THIS",
  heroHeadline: "BUILT IN",
  heroAccent: "ANYTOWN.",

  // Lead — operator story, two paragraphs that feel like a person.
  introParagraphs: [
    "Acme Advisory is Alex Builder's hourly construction consulting and owner's-representative practice in Anytown. The work runs the way Alex ran 20 years of running job sites: one person accountable, one schedule, nothing on site waiting on a delivery. You hire him by the hour to sit on your side of the table — not to build the job.",
    "Before this, Alex put 50+ Anytown-area houses through full renovations — from Old Town rowhouses to West County ranches, $10M+ in property value, 250,000 square feet refurbished. That is where the advice comes from: every bid he reads for you, he has bid himself; every change order he questions, he has written one.",
  ] as string[],

  // Three pillars — the differentiation thesis.
  pillars: [
    {
      number: "01",
      title: "Owner-Answered, Not a Call Center",
      body: "One person on every engagement. You text him, you get him. No account manager, no \"let me check with the office,\" no escalation chain. The person reading your bids is the person on the phone with you.",
    },
    {
      number: "02",
      title: "Sequenced Like a Schedule, Not a Wish",
      body: "20 years of running job sites doesn't unlearn. Permits, submittals, and inspections get staged before the date they're needed, not chased after the date slips. A schedule he holds you to is one he'd hold himself to.",
    },
    {
      number: "03",
      title: "Anytown Bones, Anytown Comps",
      body: "Old Town rowhouse plaster, Northside bungalow knob-and-tube, West County ranch slab heating, South County colonial roof pitches. After 50+ renovations in this market, he reads a bid knowing what's actually behind the wall — and what the comps actually pull.",
    },
  ] as AboutPillar[],

  // Quick numbers — pulled from Alex's actual operating history.
  figures: [
    {
      label: "Houses Renovated",
      value: "50+",
      detail: "Anytown, West County, South County, North County",
    },
    {
      label: "Sqft Refurbished",
      value: "250K+",
      detail: "Full renovations + rehabs",
    },
    {
      /**
       * An operating commitment, not a measured statistic. It used to read
       * "≤ 1 BD / Business day to first reply", which in a block headed THE
       * NUMBERS reads as observed performance nobody has measured. The
       * commitment itself stands and is unchanged.
       */
      label: "Response",
      value: "1 BD",
      detail: "Target for first reply during normal operations",
    },
    {
      label: "Engagement",
      value: "HOURLY",
      detail: "Flat rate, never a % of your budget",
    },
  ] as AboutFigure[],

  /**
   * One line, under the grid, once. These are real figures and they stay; what
   * was missing is who counted them. Repeating a disclaimer after every
   * statistic would turn the block into a compliance filing without making any
   * single number more true.
   */
  figuresNote:
    "These renovation, square-footage, and property figures are Alex's own count of his operating history and are not independently audited.",

  // Operator section. Drop a real portrait path here when ready.
  operator: {
    name: "Alex Builder",
    title: "Owner's Representative & Consultant",
    bio: "Alex takes every engagement himself. Twenty years running job sites and crews. He brings the same operations discipline to Anytown-area real estate: 50+ renovations, $10M+ in property handled. Acme Advisory is where that track record turns into hourly advice.",
    portrait: null as string | null,
    phone: contact.phoneDisplay,
    email: contact.email,
  },

  // Optional public profiles for the operator. Replace or remove these placeholders.
  operatorLinks: [
    { label: "Profile", href: "https://example.com/profile" },
    {
      label: "Network profile",
      href: "https://example.com/network-profile",
    },
  ] as { label: string; href: string }[],
};
