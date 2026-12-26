import type { GameMode } from "@/types";

// Set to false between seasons: that greys out the Season tab, Compare column
// and Goons reports tile, sends /season to /pvp and lands on PvP by default.
export const SEASON_ACTIVE: boolean = true;

export const SEASON_INACTIVE_LABEL = "Season 1 has ended. Returns with Season 2.";

export const DEFAULT_GAME_MODE: GameMode = SEASON_ACTIVE ? "pvp-season" : "regular";

export const ACTIVE_GAME_MODES: GameMode[] = SEASON_ACTIVE
  ? ["regular", "pve", "pvp-season"]
  : ["regular", "pve"];
