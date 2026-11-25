import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { fetchAllSpawnData } from "./api";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.values.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

function mapsPayload(spawnChance: number) {
  return {
    data: {
      maps: {
        customs: {
          id: "customs",
          name: "Customs",
          normalizedName: "customs",
          bosses: [
            {
              mob: "bossBully",
              spawnChance,
              spawnLocations: [{ name: "Dorms", chance: 1 }],
            },
          ],
        },
      },
      mobs: {
        bossBully: {
          normalizedName: "reshala",
        },
      },
    },
  };
}

describe("spawn data cache synchronization", () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    globalThis.localStorage = new MemoryStorage();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalLocalStorage;
  });

  test("force refresh does not reuse a stale browser HTTP response", async () => {
    let upstreamChance = 0.75;
    const browserHttpCache = new Map<string, string>();
    const requestedUrls = new Set<string>();

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      requestedUrls.add(url);
      const bypassesHttpCache = init?.cache === "no-store";

      let body = bypassesHttpCache ? undefined : browserHttpCache.get(url);
      if (!body) {
        body = JSON.stringify(mapsPayload(upstreamChance));
        browserHttpCache.set(url, body);
      }

      return new Response(body, {
        headers: { "Cache-Control": "max-age=691200" },
        status: 200,
      });
    }) as typeof fetch;

    const firstLoad = await fetchAllSpawnData({ forceRefresh: true });
    expect(firstLoad.regular[0].bosses[0].spawnChance).toBe(0.75);
    expect(firstLoad["pvp-season"][0].bosses[0].spawnChance).toBe(0.75);
    expect(requestedUrls).toEqual(new Set([
      "https://json.tarkov.dev/regular/maps",
      "https://json.tarkov.dev/pve/maps",
      "https://json.tarkov.dev/pvp-season/maps",
    ]));

    upstreamChance = 1;

    const refreshed = await fetchAllSpawnData({ forceRefresh: true });
    expect(refreshed.regular[0].bosses[0].spawnChance).toBe(1);
  });

  test("a two-mode cache is incomplete after Season support is enabled", async () => {
    localStorage.setItem("cache_version", "14");
    localStorage.setItem("maps_combined", JSON.stringify({
      data: {
        regular: [],
        pve: [],
        catalogs: { regular: {}, pve: {} },
      },
      timestamp: Date.now(),
    }));
    const requestedUrls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      requestedUrls.push(input.toString());
      return Response.json(mapsPayload(0.4));
    }) as typeof fetch;

    const data = await fetchAllSpawnData();

    expect(requestedUrls.sort()).toEqual([
      "https://json.tarkov.dev/pve/maps",
      "https://json.tarkov.dev/pvp-season/maps",
      "https://json.tarkov.dev/regular/maps",
    ]);
    expect(data["pvp-season"][0].bosses[0].spawnChance).toBe(0.4);
  });

  test("closed Halloween event maps are hidden in every mode", async () => {
    globalThis.fetch = (async () => {
      const payload = mapsPayload(0.4);
      Object.assign(payload.data.maps, {
        "infected-lab": {
          id: "6a8dd0941fc6ba7a9505908f",
          normalizedName: "infected-lab",
          bosses: [],
        },
        "infected-factory": {
          id: "6a8dd1325e15a5ea2e010820",
          normalizedName: "infected-factory",
          bosses: [],
        },
      });
      return Response.json(payload);
    }) as typeof fetch;

    const result = await fetchAllSpawnData({ forceRefresh: true });

    for (const mode of ["regular", "pve", "pvp-season"] as const) {
      expect(result[mode].some((map) => map.name?.startsWith("Infected "))).toBe(false);
      expect(result[mode].some((map) => map.name === "Customs")).toBe(true);
    }
  });

  test("maps retain validated coordinates and record IDs separately in each mode", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const payload = mapsPayload(0.4);
      const map = payload.data.maps.customs;
      const x = input.toString().includes("/pve/") ? 20 : input.toString().includes("/pvp-season/") ? 30 : 10;
      delete (map as { id?: string }).id;
      Object.assign(map.bosses[0].spawnLocations[0], { positions: [{ x, y: 1, z: 2 }, { x: null, y: 1, z: 2 }] });
      Object.assign(map, { spawns: [
        { categories: ["player"], position: { x, y: 0, z: 5 } },
        { categories: ["bot"], position: { x: 99, y: 0, z: 0 } },
      ] });
      return Response.json(payload);
    }) as typeof fetch;
    const result = await fetchAllSpawnData({ forceRefresh: true });
    for (const [mode, x] of [["regular", 10], ["pve", 20], ["pvp-season", 30]] as const) {
      expect(result[mode][0].id).toBe("customs");
      expect(result[mode][0].bosses[0].spawnLocations[0].positions).toEqual([{ x, y: 1, z: 2 }]);
      expect(result[mode][0].playerSpawns).toEqual([{ x, y: 0, z: 5 }]);
    }
  });
});
