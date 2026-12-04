export interface ManualNoticeMapRow {
  bossName?: string;
  locations: string;
  mapName: string;
  value: string;
}

export interface ManualNoticeEvent {
  /** "start" counts down to the event start instead of its end. */
  countdownMode?: "start" | "end";
  badgeLabel: string;
  bossDisplayName?: string;
  changedAt?: string;
  /** ISO timestamp; shows a live countdown in the notice. */
  endsAt?: string;
  /** Thumbnail shown in the notice; click opens the full image. */
  enlargeImage?: { alt: string; src: string; thumbSrc?: string };
  /** Extra line shown in the countdown tooltip. */
  endsNote?: string;
  /** End time before an extension; marked on the progress bar. */
  originalEndsAt?: string;
  /** ISO timestamp; with endsAt, draws the event progress bar. */
  startsAt?: string;
  highlights?: string[];
  id: string;
  imageUrl?: string;
  linkLabel?: string;
  linkUrl?: string;
  mapRows?: ManualNoticeMapRow[];
  modes?: string[];
  statusLine?: string;
  summary?: string;
  title: string;
}

export interface ManualNoticeConfig {
  badgeLabel: string;
  events: ManualNoticeEvent[];
  title: string;
}

export const manualNotice: ManualNoticeConfig = {
  badgeLabel: "",
  events: [
    {
      badgeLabel: "Season only",
      changedAt: "2026-12-04",
      endsAt: "2026-12-07T12:00:00Z",
      endsNote: "Ends 7 December, 15:00 MSK. The Season mode closes at the same time.",
      highlights: [
        "Bosses spawn 100% in Season, cultists 50%.",
        "The event ends on 7 December at 15:00 MSK, and the PvP Season mode is switched off with it.",
        "PvP and PvE spawn chances are unchanged.",
      ],
      id: "season-finale-event",
      linkLabel: "BSG post",
      linkUrl: "https://t.me/escapefromtarkovEN/7033",
      modes: ["Season"],
      statusLine: "Live until 7 December.",
      summary:
        "The Season finale event is live: every boss spawns 100% and cultists 50% until the mode closes.",
      title: "Season finale event",
    },
    {
      badgeLabel: "Ended",
      changedAt: "2026-11-24",
      id: "halloween-infected-event",
      linkLabel: "View removals in Changes",
      linkUrl: "/changes?search=infected",
      summary:
        "The Halloween event ended with patch 1.3.5.0 on 24 November. Infected Screamers no longer spawn on regular maps, Tagilla and Partisan have returned, and the Infected Lab and Infected Factory event maps are closed.",
      title: "Halloween event",
    },
  ],
  title: "Recent updates",
};
