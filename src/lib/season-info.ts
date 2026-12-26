const SEASON_API_URL = "https://json.tarkov.dev/pvp-season/season";

export interface SeasonInfo {
  /** Null when the name isn't in the translations yet. */
  name: string | null;
  start: number;
  end: number;
}

export function parseSeasonInfo(
  season: unknown,
  translations: unknown
): SeasonInfo | null {
  const data = (season as { data?: Record<string, unknown> } | null)?.data;
  if (typeof data?.start !== "number" || typeof data.end !== "number") return null;

  const names = (translations as { data?: Record<string, unknown> } | null)?.data;
  const name = typeof data.name === "string" ? names?.[data.name] : undefined;
  return {
    name: typeof name === "string" && name ? name : null,
    start: data.start,
    end: data.end,
  };
}

// The API lets browsers keep these files for 8 days, so always revalidate:
// otherwise a returning visitor could be told the wrong season.
async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.json();
}

export async function fetchSeasonInfo(): Promise<SeasonInfo | null> {
  const [season, translations] = await Promise.all([
    fetchJson(SEASON_API_URL),
    fetchJson(`${SEASON_API_URL}_en`).catch(() => null),
  ]);
  return parseSeasonInfo(season, translations);
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function getSeasonNotice(
  info: SeasonInfo,
  now: number
): { ended: boolean; text: string } {
  const season = info.name ?? `the season that started ${formatDate(info.start)}`;
  if (now >= info.end) {
    return {
      ended: true,
      text: `Season data is from ${season}, which ended ${formatDate(info.end)}. It will switch to the new season automatically once tarkov.dev updates.`,
    };
  }
  return {
    ended: false,
    text: `Season data is from ${season}, which ends ${formatDate(info.end)}.`,
  };
}
