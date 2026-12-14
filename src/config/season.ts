import type { GameMode } from "@/types";

// Season 1 ended 7 December 2026. Set to true when Season 2 starts: that brings
// back the Season tab, /season, the default landing mode, the Compare column
// and the Goons reports tile.
export const SEASON_ACTIVE: boolean = false;

export const SEASON_INACTIVE_LABEL = "Season 1 has ended. Returns with Season 2.";

export const DEFAULT_GAME_MODE: GameMode = SEASON_ACTIVE ? "pvp-season" : "regular";

export const ACTIVE_GAME_MODES: GameMode[] = SEASON_ACTIVE
  ? ["regular", "pve", "pvp-season"]
  : ["regular", "pve"];
