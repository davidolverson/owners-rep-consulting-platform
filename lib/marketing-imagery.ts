/**
 * Reviewed photographic grounds for interior marketing sheets.
 *
 * Every path must already appear in `tests/public-claims.test.ts`
 * REVIEWED_IMAGES. Do not invent new assets here — swap pixels first, then
 * register the hash after a human look.
 *
 * Exteriors and dusk/skyline frames read behind white hero type; bright kitchen
 * interiors need the heavier scrim SheetHero already applies.
 */
export const sheetGrounds = {
  consulting: "/img/projects/oldtown-exterior-after.webp",
  rates: "/img/textures/black-gold-marble.webp",
  principles: "/img/textures/black-gold-marble.webp",
  partners: "/img/projects/westcounty-livingroom-after.webp",
  about: "/img/hero/coastal-sunset.webp",
  inquiry: "/img/projects/westcounty-livingroom-after.webp",
  schedule: "/img/hero/coastal-sunset.webp",
  consultation: "/img/projects/oldtown-exterior-after.webp",
  coaching: "/img/projects/westcounty-ranch-after.jpg",
  "project-management": "/img/projects/northside-addition-after.webp",
} as const;

export type SheetGroundKey = keyof typeof sheetGrounds;

/** Mid-page atmosphere bands — break text walls without inventing projects. */
export const atmosphereBands = {
  consulting: {
    image: "/img/projects/westcounty-ranch-after.jpg",
    caption: "WEST COUNTY · CREDENTIAL EVIDENCE",
  },
  rates: {
    image: "/img/projects/oldtown-exterior-after.webp",
    caption: "OLD TOWN · ANYTOWN",
  },
  principles: {
    image: "/img/projects/northside-addition-after.webp",
    caption: "NORTHSIDE · ADDITION",
  },
  partners: {
    image: "/img/projects/northside-kitchen-after.webp",
    caption: "NORTHSIDE · KITCHEN",
  },
  about: {
    image: "/img/projects/midtown-bath-after.webp",
    caption: "MIDTOWN · ANYTOWN",
  },
} as const;
