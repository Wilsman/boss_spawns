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
      bossDisplayName: "Goons",
      changedAt: "2026-11-20",
      highlights: [
        "Knight, Big Pipe and Birdeye now spawn 100% on Customs, Woods, Lighthouse and Shoreline in Season, up from 20%.",
        "BSG says the Rogue commanders are fighting Black Division and wearing captured gear. Killing the Goons may give a chance at classified materials.",
        "Black Division has spawned 100% in Season on Woods, Shoreline, Streets and Ground Zero 21+ since 12 November.",
        "PvP (20%) and PvE (25-30%) Goons chances are unchanged.",
        "End date is not announced.",
      ],
      id: "season-goons-black-division-event",
      linkLabel: "BSG post",
      linkUrl: "https://t.me/escapefromtarkovEN/7005",
      mapRows: [
        { locations: "Stronghold", mapName: "Customs", value: "100%" },
        { locations: "Northwest Scav Bunker", mapName: "Woods", value: "100%" },
        { locations: "Chalet", mapName: "Lighthouse", value: "100%" },
        { locations: "Weather Station", mapName: "Shoreline", value: "100%" },
      ],
      modes: ["Season"],
      statusLine: "Live since 20 November.",
      summary:
        "A new Season event is live: the Goons now spawn 100% on all four of their maps while fighting Black Division.",
      title: "Goons event in Season",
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
