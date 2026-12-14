import type { Boss, GameMode, SpawnData } from "@/types";
import { getCanonicalBossName } from "@/lib/boss-aliases";

export const COMPARISON_MODES: GameMode[] = ["regular", "pve", "pvp-season"];
const PVE_ONLY_BOSSES = new Set(["BEAR", "USEC"]);

export interface BossComparison {
  map: string;
  boss: string;
  rates: Record<GameMode, number | null>;
  representative: Boss;
}

export function buildBossComparisons(
  data: Record<GameMode, SpawnData[]>,
  modes: GameMode[] = COMPARISON_MODES
): BossComparison[] {
  const rows = new Map<string, BossComparison>();

  for (const mode of modes) {
    for (const map of data[mode]) {
      for (const encounter of map.bosses ?? []) {
        const boss = getCanonicalBossName(
          encounter.boss.name,
          encounter.spawnChance
        );
        if (PVE_ONLY_BOSSES.has(boss)) continue;
        const key = `${map.name}\u0000${boss}`;
        const existing = rows.get(key) ?? {
          map: map.name,
          boss,
          rates: {
            regular: null,
            pve: null,
            "pvp-season": null,
          },
          representative: encounter,
        };
        const currentRate = existing.rates[mode];

        if (currentRate === null || encounter.spawnChance > currentRate) {
          existing.rates[mode] = encounter.spawnChance;
          if (!existing.representative.boss.imagePortraitLink) {
            existing.representative = encounter;
          }
        }

        rows.set(key, existing);
      }
    }
  }

  return Array.from(rows.values()).filter((row) => {
    const rates = modes.map((mode) => row.rates[mode]);
    return new Set(rates).size > 1;
  });
}
