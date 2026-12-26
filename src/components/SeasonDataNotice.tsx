import { useEffect, useState } from "react";
import { fetchSeasonInfo, getSeasonNotice, type SeasonInfo } from "@/lib/season-info";

/** Says which season the Season data belongs to. Re-checks when `data` refreshes. */
export function SeasonDataNotice({ data }: { data: unknown }) {
  const [info, setInfo] = useState<SeasonInfo | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchSeasonInfo()
      .then((next) => {
        if (!cancelled) setInfo(next);
      })
      .catch((error) => console.error("Failed to fetch season info:", error));
    return () => {
      cancelled = true;
    };
  }, [data]);

  if (!info) return null;
  const { ended, text } = getSeasonNotice(info, Date.now());

  return (
    <p
      role="status"
      className={
        ended
          ? "mb-3 rounded-md border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-sm text-amber-200"
          : "mb-3 px-1 text-xs text-gray-400"
      }
    >
      {text}
    </p>
  );
}
