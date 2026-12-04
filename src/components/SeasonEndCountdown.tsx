import { useEffect, useState } from "react";

// Season 1 ends 7 December 2026, 15:00 MSK. Hidden once it has passed.
const SEASON_END_MS = Date.UTC(2026, 11, 7, 12, 0, 0);

export function SeasonEndCountdown() {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const remaining = SEASON_END_MS - now;
  if (remaining <= 0) return null;

  const totalMinutes = Math.floor(remaining / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  // The leading separator sits inside so it disappears with the countdown.
  return (
    <span
      className="whitespace-nowrap text-[11px] text-gray-500 sm:text-xs"
      title={`Season 1 ends: ${new Date(SEASON_END_MS).toLocaleString()}`}
    >
      <span className="mx-2 text-gray-600" aria-hidden="true">|</span>
      <span className="hidden sm:inline">Season 1 ends in </span>
      <span className="sm:hidden">S1 </span>
      <time dateTime={new Date(SEASON_END_MS).toISOString()} className="font-medium tabular-nums text-gray-300">
        {days}d {hours}h<span className="hidden sm:inline"> {minutes}m</span>
      </time>
    </span>
  );
}
