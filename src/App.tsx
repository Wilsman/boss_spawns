import { BOSS_MODELS } from "@/components/boss-model-registry";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  useSearchParams,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { SpawnData, fetchAllSpawnData, isPveHiddenMap } from "./lib/api";
import SpawnResults from "@/components/SpawnResults";
import { Header } from "@/components/Header";
import { DataChange } from "@/lib/diff";
import { ChangesTable } from "@/components/ChangesTable";
import { ChangesWorkspace } from "@/components/ChangesWorkspace";
import { DataWorkspace } from "@/components/DataWorkspace";
import { exportChanges, getStoredChanges } from "@/lib/changes";
import { VersionLabel } from "@/components/VersionLabel";
import { Toaster } from "@/components/ui/toaster";
import { PatchToast } from "@/components/patch-toast";
import { SeasonDataNotice } from "@/components/SeasonDataNotice";
import type { DataMode, GameMode, MobCatalog, GoonReport } from "@/types";
import { BossEventConfig } from "@/types/bossEvents";
import bossEvents from "@/config/bossEvents";
import { DEFAULT_GAME_MODE, SEASON_ACTIVE } from "@/config/season";
import { About, Privacy } from "@/pages";
import { lazy, Suspense } from "react";
import { useChangeMonitor } from "@/hooks/useChangeMonitor";
import { AdRail } from "@/components/AdRail";

const CACHE_EXPIRY_TIME = 5 * 60 * 1000; // 5 minutes in milliseconds

// Import boss events from configuration
const CURRENT_BOSS_CONFIGS: BossEventConfig[] = bossEvents;

function MainApp() {
  const [regularData, setRegularData] = useState<SpawnData[] | null>(null);
  const [pveData, setPveData] = useState<SpawnData[] | null>(null);
  const [seasonData, setSeasonData] = useState<SpawnData[] | null>(null);
  const [goonReports, setGoonReports] = useState<Record<GameMode, GoonReport[]>>({
    regular: [], pve: [], "pvp-season": [],
  });
  const [catalogs, setCatalogs] = useState<Record<GameMode, MobCatalog>>({
    regular: {},
    pve: {},
    "pvp-season": {},
  });
  const [loading, setLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false); // For background refresh indicator
  const [changes, setChanges] = useState<DataChange[]>([]);
  const [changesLoaded, setChangesLoaded] = useState(false);
  const [fatalError, setFatalError] = useState(false);

  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  // Legacy URL normalization (redirect ?mode=... to clean paths)
  useEffect(() => {
    const modeParam = searchParams.get("mode");
    if (modeParam && location.pathname === "/") {
      const targetPath =
        modeParam === "regular"
          ? "/pvp"
          : modeParam === "pvp-season"
          ? "/season"
          : `/${modeParam}`;
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("mode");
      const queryString = newParams.toString();
      navigate(`${targetPath}${queryString ? `?${queryString}` : ""}`, {
        replace: true,
      });
    }
  }, [searchParams, location.pathname, navigate]);

  // Between seasons, send old /season links to PvP and keep their filters.
  useEffect(() => {
    if (SEASON_ACTIVE || !/^\/season\/?$/i.test(location.pathname)) return;
    navigate(`/pvp${location.search}`, { replace: true });
  }, [location.pathname, location.search, navigate]);

  // Derived mode from path or search params (fallback)
  const mode = useMemo<DataMode>(() => {
    const path = location.pathname.toLowerCase().replace(/^\/+/, "");
    if (path === "pve" || path === "compare" || path === "changes") return path;
    if (path === "season") return DEFAULT_GAME_MODE;
    if (path === "pvp") return "regular";
    const legacyMode = searchParams.get("mode")?.toLowerCase();
    if (legacyMode === "pve" || legacyMode === "compare" || legacyMode === "changes") {
      return legacyMode;
    }
    if (legacyMode === "season" || legacyMode === "pvp-season") {
      return DEFAULT_GAME_MODE;
    }
    return DEFAULT_GAME_MODE;
  }, [searchParams, location.pathname]);

  const mapFilter = searchParams.get("map") ?? "";
  const bossFilter = searchParams.get("boss") ?? "";
  const searchQuery = searchParams.get("search") ?? "";
  const updateParam = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams);
    if (value) params.set(key, value);
    else params.delete(key);
    setSearchParams(params);
  };
  const setMapFilter = (v: string) => updateParam("map", v);
  const setBossFilter = (v: string) => updateParam("boss", v);
  const setSearchQuery = (v: string) => updateParam("search", v);
  const clearFilters = () => {
    const params = new URLSearchParams(searchParams);
    params.delete("map");
    params.delete("boss");
    params.delete("search");
    setSearchParams(params);
  };

  // Dark Labs is hidden in PvE. If the map filter still points at it after
  // switching to PvE (or via a shared /pve?map=Dark+Labs URL), the table
  // would show "No results found". Retarget to The Lab instead.
  useEffect(() => {
    if (mode !== "pve" || !mapFilter || !pveData) return;
    if (!isPveHiddenMap({ name: mapFilter, normalizedName: mapFilter })) return;
    if (pveData.some((m) => m.name.toLowerCase() === mapFilter.toLowerCase())) return;
    const target =
      pveData.find((m) => m.normalizedName === "the-lab") ??
      pveData.find((m) => m.name === "The Lab");
    const params = new URLSearchParams(searchParams);
    if (target) params.set("map", target.name);
    else params.delete("map");
    setSearchParams(params, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, mapFilter, pveData]);

  // Use refs to track data existence without causing re-renders
  const hasDataRef = useRef(false);
  const hasChangesRef = useRef(false);
  // In-memory freshness + in-flight guards. localStorage persistence is
  // best-effort (the full payload can exceed quota), so these refs - not the
  // presence of a localStorage entry - decide whether a refresh is needed.
  // Otherwise a missing cache entry refetches in a tight loop.
  const lastFetchAtRef = useRef(0);
  const inFlightRef = useRef(false);

  const loadData = useCallback(
    async (options?: { forceRefresh?: boolean }) => {
      if (fatalError) return; // 🚫 prevent retry loop
      if (inFlightRef.current && !options?.forceRefresh) return; // dedupe concurrent triggers
      inFlightRef.current = true;

      // Only show full loading state on initial load (no data yet)
      // For background refreshes, show subtle refreshing indicator
      if (hasDataRef.current) {
        setIsRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const {
          regular,
          pve,
          "pvp-season": season,
          catalogs: fetchedCatalogs,
          goonReports: fetchedGoonReports,
        } = await fetchAllSpawnData({ forceRefresh: options?.forceRefresh });

        setRegularData(regular);
        setPveData(pve);
        setSeasonData(season);
        setCatalogs(fetchedCatalogs);
        setGoonReports(fetchedGoonReports);
        hasDataRef.current = true; // Mark that we have data now
        lastFetchAtRef.current = Date.now();
      } catch (error) {
        console.error("Failed to fetch data:", error);
        setFatalError(true); // ☠️ block retries
      } finally {
        inFlightRef.current = false;
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [fatalError]
  );

  // Initial data load - fetch fresh data immediately
  useEffect(() => {
    loadData();

    // Set up interval to refresh data every 5 minutes
    const intervalId = setInterval(() => {
      if (Date.now() - lastFetchAtRef.current >= CACHE_EXPIRY_TIME) {
        loadData();
      }
    }, 5 * 60 * 1000);

    return () => clearInterval(intervalId);
  }, [loadData]);

  // Process data when mode changes (currently unused for boss notice, BossNotice handles its own data fetching)
  // This useEffect can be repurposed or removed if not needed for other functionalities
  useEffect(() => {
    async function processData() {
      // console.log("Processing data for mode:", mode, regularData, pveData);
      // Example: if you needed to extract specific boss data here for other components
      // const activeBossesDetails = [];
      // const currentData = mode === "regular" ? regularData : pveData;
      // if (currentData) {
      //   for (const config of CURRENT_BOSS_CONFIGS) {
      //     if (new Date(config.startDate).getTime() + config.durationSeconds * 1000 > Date.now()) {
      //       for (const map of currentData) {
      //         if (map.bosses) {
      //           for (const bossEncounter of map.bosses) {
      //             if (bossEncounter.boss.name === config.name) {
      //               activeBossesDetails.push({
      //                 name: config.name,
      //                 imageUrl: bossEncounter.boss.imagePortraitLink ?? undefined,
      //                 mapName: map.name,
      //                 // ... other details you might need
      //               });
      //               break;
      //             }
      //           }
      //         }
      //         if (activeBossesDetails.find(b => b.name === config.name)) break;
      //       }
      //     }
      //   }
      // }
      // console.log("Active bosses details:", activeBossesDetails);
    }
    processData();
  }, [regularData, pveData, seasonData, mode]);

  // Check cache and refresh data when needed
  useEffect(() => {
    const checkCacheAndRefresh = () => {
      if (loading || fatalError) return; // ✅ STOP if fatalError set

      // Prefer in-memory freshness: if we already hold fresh data, do not
      // refetch just because localStorage persistence was skipped on quota.
      if (hasDataRef.current) {
        if (Date.now() - lastFetchAtRef.current < CACHE_EXPIRY_TIME) {
          return;
        }
        loadData();
        return;
      }

      const combinedCache = localStorage.getItem("maps_combined");
      if (!combinedCache) {
        loadData();
        return;
      }

      try {
        const { timestamp } = JSON.parse(combinedCache);
        const now = Date.now();

        if (now - timestamp >= CACHE_EXPIRY_TIME) {
          loadData();
        }
      } catch (error) {
        console.error("Error checking cache:", error);
        loadData();
      }
    };

    // Check when component mounts
    checkCacheAndRefresh();

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        // Add small delay to prevent race conditions with other triggers
        setTimeout(checkCacheAndRefresh, 100);
      }
    };

    // Set up timer to check every minute
    const interval = setInterval(checkCacheAndRefresh, 60000);

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [loadData, loading, fatalError]);

  // Dynamic SEO management
  useEffect(() => {
    const titles: Record<string, string> = {
      regular: "PVP Boss Spawns - Tarkov Real-Time Tracking",
      pve: "PVE Boss Spawns - Tarkov Real-Time Tracking",
      "pvp-season": "Season Boss Spawns - Tarkov Real-Time Tracking",
      compare: "Compare Boss Spawns - PVP vs PVE vs Season | EFT",
      changes: "Recent Spawn Changes - Tarkov Boss Tracking",
    };

    const descriptions: Record<string, string> = {
      regular:
        "Track real-time boss spawn chances in Escape from Tarkov PVP raids. Live updates for all bosses and maps.",
      pve: "Track real-time boss spawn chances in Escape from Tarkov PVE raids. Perfect for co-op and solo planning.",
      "pvp-season":
        "Track real-time boss spawn chances in Escape from Tarkov Season raids across every map.",
      compare:
        "Compare boss spawn rates across Escape from Tarkov PVP, PVE, and Season game modes.",
      changes:
        "View the most recent changes to boss spawn chances in Escape from Tarkov. Stay updated on the latest rate adjustments.",
    };

    const currentTitle = titles[mode] || titles.regular;
    const currentDesc = descriptions[mode] || descriptions.regular;

    document.title = `${currentTitle} | EFT Boss Spawns`;

    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute("content", currentDesc);
    }

    // Also update OG tags
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute("content", currentTitle);

    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute("content", currentDesc);
  }, [mode]);

  const handleChangesUpdate = useCallback(
    async (options?: { force?: boolean; silent?: boolean }) => {
      try {
        if (!options?.silent) {
          if (hasChangesRef.current) {
            setIsRefreshing(true);
          } else {
            setLoading(true);
          }
        }
        const data = await getStoredChanges(options);
        setChanges(data);
        setChangesLoaded(true);
        hasChangesRef.current = true;
      } catch (error) {
        console.error("Failed to update changes:", error);
      } finally {
        if (!options?.silent) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    []
  );

  const refreshChangesSilently = useCallback(
    (options?: { force?: boolean }) =>
      handleChangesUpdate({ ...options, silent: true }),
    [handleChangesUpdate]
  );

  const {
    autoRefreshEnabled,
    markAllRead,
    notificationError,
    notificationsEnabled,
    notificationsSupported,
    resetNotificationSettings,
    soundEnabled,
    testNotification,
    toggleAutoRefresh,
    toggleNotifications,
    toggleSound,
    unreadCount,
    visitSummary,
  } = useChangeMonitor({
    changes,
    changesLoaded,
    isChangesPage: mode === "changes",
    refreshChanges: refreshChangesSilently,
  });

  const changesSpawnData = useMemo(
    () => [...(regularData || []), ...(pveData || []), ...(seasonData || [])],
    [regularData, pveData, seasonData]
  );
  const changesSpawnDataByMode = useMemo(
    () => ({
      PvP: regularData ?? [],
      PvE: pveData ?? [],
      Season: seasonData ?? [],
    }),
    [regularData, pveData, seasonData]
  );

  const handleExport = () => {
    if (mode === "changes") {
      exportChanges();
      return;
    }

    const data =
      mode === "regular"
        ? regularData
        : mode === "pvp-season"
        ? seasonData
        : pveData;
    if (!data) return;

    const csvCell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const csvContent = [
      ["Map", "Boss", "Spawn Chance", "Spawn Time", "Random Time", "Trigger", "Location", "Location Chance", "Followers", "Follower Count Probabilities"].map(csvCell).join(","),
      ...data.flatMap((map: SpawnData) =>
        map.bosses.flatMap((boss) =>
          (boss.spawnLocations.length ? boss.spawnLocations : [{ name: "", chance: 0 }]).map((location) =>
            [
              map.name,
              boss.boss.name === "infected" && boss.spawnChance < 1
                ? "Infected(Tagilla)"
                : boss.boss.name === "infected"
                ? "Infected(Zombie)"
                : boss.boss.name,
              `${Math.round(boss.spawnChance * 100)}%`,
              boss.spawnTime,
              boss.spawnTimeRandom,
              boss.spawnTrigger,
              location.name,
              `${Math.round(location.chance * 100)}%`,
              boss.escorts?.map((escort) => escort.boss.name).join(" | ") ?? "",
              boss.escorts?.map((escort) => escort.amount.map((amount) => `${amount.count}@${typeof amount.chance === "number" ? `${Math.round(amount.chance * 100)}%` : "?"}`).join("/")).join(" | ") ?? "",
            ].map(csvCell).join(",")
          )
        )
      ),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const exportMode =
      mode === "regular" ? "pvp" : mode === "pvp-season" ? "season" : mode;
    link.download = `tarkov_spawns_${exportMode}_${
      new Date().toISOString().split("T")[0]
    }.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Find primary display event (active, upcoming, or recently expired)
  const primaryDisplayEvent = useMemo(() => {
    const now = new Date();

    // First, check for active events (non-weekly takes priority)
    const activeEvents = CURRENT_BOSS_CONFIGS.filter((config) => {
      const startTime = new Date(config.startDate);
      const endTime = new Date(
        startTime.getTime() + config.durationSeconds * 1000
      );
      return now >= startTime && now <= endTime;
    });

    if (activeEvents.length > 0) {
      // Prioritize non-weekly events
      const nonWeeklyActive = activeEvents.find(
        (event) => !event.isWeeklyRotation
      );
      return nonWeeklyActive || activeEvents[0];
    }

    // If no active events, find the next upcoming event
    const upcomingEvents = CURRENT_BOSS_CONFIGS.filter((config) => {
      const startTime = new Date(config.startDate);
      return now < startTime;
    }).sort(
      (a, b) =>
        new Date(a.startDate).getTime() - new Date(b.startDate).getTime()
    );

    if (upcomingEvents.length > 0) {
      // Prioritize non-weekly events
      const nonWeeklyUpcoming = upcomingEvents.find(
        (event) => !event.isWeeklyRotation
      );
      return nonWeeklyUpcoming || upcomingEvents[0];
    }

    // If no active or upcoming events, show the most recently expired event
    // This allows displaying "Boss could be ending soon" message
    const expiredEvents = CURRENT_BOSS_CONFIGS.filter((config) => {
      const startTime = new Date(config.startDate);
      const endTime = new Date(
        startTime.getTime() + config.durationSeconds * 1000
      );
      return now > endTime;
    }).sort((a, b) => {
      // Sort by end time descending (most recently expired first)
      const aEndTime =
        new Date(a.startDate).getTime() + a.durationSeconds * 1000;
      const bEndTime =
        new Date(b.startDate).getTime() + b.durationSeconds * 1000;
      return bEndTime - aEndTime;
    });

    if (expiredEvents.length > 0) {
      // Prioritize non-weekly events
      const nonWeeklyExpired = expiredEvents.find(
        (event) => !event.isWeeklyRotation
      );
      return nonWeeklyExpired || expiredEvents[0];
    }

    return null;
  }, []);

  if (fatalError) {
    return (
      <div className="min-h-screen text-foreground">
        <div className="container mx-auto px-4 py-8">
          {/* Header with site branding */}
          <div className="text-center mb-8">
            <a href="/">
              <img
                src="/eft_boss.webp"
                alt="EFT Boss Spawns"
                className="h-20 mx-auto mb-4"
              />
            </a>
            <h1 className="text-3xl font-bold text-white mb-2">
              EFT Boss Spawns
            </h1>
            <p className="text-gray-400">
              Track boss spawn chances in Escape from Tarkov
            </p>
          </div>

          {/* Error message */}
          <div className="max-w-lg mx-auto bg-yellow-900/30 border border-yellow-700/50 rounded-xl p-6 mb-8">
            <div className="text-center space-y-4">
              <div className="text-4xl">⚠️</div>
              <h2 className="text-xl font-semibold text-yellow-300">
                Temporary API Issue
              </h2>
              <p className="text-sm text-yellow-100">
                Our data provider is currently experiencing problems. Boss spawn
                data will be available again shortly.
              </p>
              <a
                href="https://www.cloudflarestatus.com/"
                className="text-blue-400 hover:underline text-sm font-medium block"
                target="_blank"
                rel="noopener noreferrer"
              >
                Check Cloudflare Status
              </a>
              <button
                onClick={() => window.location.reload()}
                className="mt-4 bg-yellow-600 hover:bg-yellow-700 text-white text-sm px-4 py-2 rounded transition"
              >
                Retry
              </button>
            </div>
          </div>

          {/* Static content for AdSense compliance */}
          <div className="max-w-4xl mx-auto">
            <h2 className="text-2xl font-bold text-white mb-4 text-center">
              About Tarkov Boss Spawns
            </h2>
            <div className="bg-gray-800/50 rounded-lg p-6 mb-6">
              <p className="text-gray-300 mb-4">
                EFT Boss Spawns provides real-time tracking of boss spawn
                chances in Escape from Tarkov. Our tool helps players plan their
                raids by showing current spawn rates for all bosses across every
                map across PVP, PVE, and Season modes.
              </p>
              <p className="text-gray-300">
                Data is sourced from the Tarkov.dev API and updated every 5
                minutes to keep the tracker current.
              </p>
            </div>

            <h3 className="text-xl font-semibold text-white mb-3">
              Featured Bosses
            </h3>
            <div className="grid md:grid-cols-2 gap-4 mb-6">
              <div className="bg-gray-800/50 rounded-lg p-4">
                <h4 className="font-semibold text-purple-400">Reshala</h4>
                <p className="text-gray-400 text-sm">
                  Found on Customs at Dorms, Gas Station, and Stronghold
                </p>
              </div>
              <div className="bg-gray-800/50 rounded-lg p-4">
                <h4 className="font-semibold text-purple-400">Killa</h4>
                <p className="text-gray-400 text-sm">
                  Roams Interchange mall, especially the center and 2nd floor
                </p>
              </div>
              <div className="bg-gray-800/50 rounded-lg p-4">
                <h4 className="font-semibold text-purple-400">The Goons</h4>
                <p className="text-gray-400 text-sm">
                  Roaming bosses found on Customs, Woods, Shoreline, and
                  Lighthouse
                </p>
              </div>
              <div className="bg-gray-800/50 rounded-lg p-4">
                <h4 className="font-semibold text-purple-400">Tagilla</h4>
                <p className="text-gray-400 text-sm">
                  Spawns on Factory and Interchange underground parking
                </p>
              </div>
            </div>

            <div className="text-center text-gray-500 text-sm">
              <a
                href="/about"
                className="text-purple-400 hover:text-purple-300 mr-4"
              >
                About
              </a>
              <a
                href="/privacy"
                className="text-purple-400 hover:text-purple-300 mr-4"
              >
                Privacy Policy
              </a>
              <a
                href="https://discord.gg/3dFmr5qaJK"
                target="_blank"
                rel="noopener noreferrer"
                className="text-purple-400 hover:text-purple-300"
              >
                Discord
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-transparent text-foreground flex flex-col"
      data-content-loaded={
        !loading && (regularData || pveData || seasonData) ? "true" : "false"
      }
    >
      <AdRail side="left" />
      <AdRail side="right" />
      <div className="container mx-auto px-3 py-4 sm:px-4 sm:py-5 flex flex-col gap-4 pb-10">
        <Header
          primaryDisplayEvent={primaryDisplayEvent}
          allBossEvents={CURRENT_BOSS_CONFIGS}
          goonReports={goonReports}
          spawnData={{ regular: regularData ?? [], pve: pveData ?? [], "pvp-season": seasonData ?? [] }}
        />

        <div className="flex flex-col gap-4">
          {mode === "changes" ? (
            <ChangesWorkspace
              changes={changes}
              filterData={[
                ...(regularData || []),
                ...(pveData || []),
                ...(seasonData || []),
              ]}
              mapFilter={mapFilter}
              bossFilter={bossFilter}
              searchQuery={searchQuery}
              onMapFilterChange={setMapFilter}
              onBossFilterChange={setBossFilter}
              onSearchQueryChange={setSearchQuery}
              onClearFilters={clearFilters}
              onExport={handleExport}
              onChangesUpdate={handleChangesUpdate}
              isRefreshing={isRefreshing}
              changesLoaded={changesLoaded}
              autoRefreshEnabled={autoRefreshEnabled}
              canMarkAllRead={unreadCount > 0}
              errorText={notificationError}
              notificationsEnabled={notificationsEnabled}
              notificationsSupported={notificationsSupported}
              onMarkAllRead={markAllRead}
              onResetSettings={resetNotificationSettings}
              onTestNotification={
                import.meta.env.DEV ? testNotification : undefined
              }
              onToggleAutoRefresh={toggleAutoRefresh}
              onToggleNotifications={toggleNotifications}
              onToggleSound={toggleSound}
              soundEnabled={soundEnabled}
              unreadCount={unreadCount}
              renderContent={(changeFilters) => !changesLoaded ? (
                <div className="flex flex-col justify-center items-center h-[150px] gap-4">
                  <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
                  <p className="text-gray-400 text-sm">Loading recent changes...</p>
                </div>
              ) : (
                <ChangesTable
                  changes={changes}
                  filters={{
                    map: mapFilter,
                    boss: bossFilter,
                    search: searchQuery,
                  }}
                  changeFilters={changeFilters}
                  onChangesUpdate={handleChangesUpdate}
                  visitSummary={visitSummary}
                  spawnData={changesSpawnData}
                  spawnDataByMode={changesSpawnDataByMode}
                />
              )}
            />
          ) : (
          <DataWorkspace
            filterData={
              mode === "compare"
                ? [
                    ...(regularData || []),
                    ...(pveData || []),
                    ...((SEASON_ACTIVE && seasonData) || []),
                  ]
                : mode === "regular"
                ? regularData
                : mode === "pve"
                ? pveData
                : seasonData
            }
            mapFilter={mapFilter}
            bossFilter={bossFilter}
            searchQuery={searchQuery}
            onMapFilterChange={setMapFilter}
            onBossFilterChange={setBossFilter}
            onSearchQueryChange={setSearchQuery}
            onClearFilters={clearFilters}
            onExport={handleExport}
            onRefresh={() => loadData({ forceRefresh: true })}
            isRefreshing={isRefreshing}
            disabled={loading}
            autoRefreshEnabled={autoRefreshEnabled}
            canMarkAllRead={unreadCount > 0}
            errorText={notificationError}
            notificationsEnabled={notificationsEnabled}
            notificationsSupported={notificationsSupported}
            onMarkAllRead={markAllRead}
            onResetSettings={resetNotificationSettings}
            onTestNotification={import.meta.env.DEV ? testNotification : undefined}
            onToggleAutoRefresh={toggleAutoRefresh}
            onToggleNotifications={toggleNotifications}
            onToggleSound={toggleSound}
            soundEnabled={soundEnabled}
            unreadCount={unreadCount}
          >

          {loading ? (
            <div className="space-y-6">
              {/* Loading spinner with context */}
              <div className="flex flex-col justify-center items-center h-[150px] gap-4">
                <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
                <p className="text-gray-400 text-sm">
                  Loading boss spawn data...
                </p>
              </div>

              {/* Static content shown during loading for AdSense compliance */}
              <div className="bg-gray-800/30 rounded-lg p-6">
                <h3 className="text-lg font-semibold text-white mb-3">
                  About EFT Boss Spawns
                </h3>
                <p className="text-gray-400 text-sm mb-4">
                  Track real-time boss spawn chances across all Escape from
                  Tarkov maps. Our data is updated every 5 minutes from the
                  Tarkov.dev API.
                </p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                  <div className="bg-gray-800/50 rounded p-2 text-center">
                    <span className="text-purple-400 font-semibold">
                      Reshala
                    </span>
                    <p className="text-gray-500">Customs</p>
                  </div>
                  <div className="bg-gray-800/50 rounded p-2 text-center">
                    <span className="text-purple-400 font-semibold">Killa</span>
                    <p className="text-gray-500">Interchange</p>
                  </div>
                  <div className="bg-gray-800/50 rounded p-2 text-center">
                    <span className="text-purple-400 font-semibold">
                      Glukhar
                    </span>
                    <p className="text-gray-500">Reserve</p>
                  </div>
                  <div className="bg-gray-800/50 rounded p-2 text-center">
                    <span className="text-purple-400 font-semibold">
                      Shturman
                    </span>
                    <p className="text-gray-500">Woods</p>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
            {SEASON_ACTIVE && (mode === "pvp-season" || mode === "compare") && (
              <SeasonDataNotice data={seasonData} />
            )}
            <SpawnResults
              data={
                mode === "compare"
                  ? {
                      regular: regularData || [],
                      pve: pveData || [],
                      "pvp-season": seasonData || [],
                    }
                  : mode === "regular"
                  ? regularData
                  : mode === "pve"
                  ? pveData
                  : seasonData
              }
              mode={mode as DataMode}
              catalog={
                mode === "regular"
                  ? catalogs.regular
                  : mode === "pve"
                  ? catalogs.pve
                  : mode === "pvp-season"
                  ? catalogs["pvp-season"]
                  : undefined
              }
              filters={{
                map: mapFilter,
                boss: bossFilter,
                search: searchQuery,
              }}
            />
            </>
          )}
          </DataWorkspace>
          )}
        </div>

        {/* Footer with links for AdSense compliance */}
        <footer className="mt-8 pt-6 border-t border-white/[0.08]">
          <div className="flex flex-wrap justify-center gap-4 text-sm text-gray-500">
            <a
              href="/about"
              className="hover:text-blue-400 transition-colors"
            >
              About
            </a>
            <span>•</span>
            <a
              href="/privacy"
              className="hover:text-blue-400 transition-colors"
            >
              Privacy Policy
            </a>
            <span>•</span>
            <a
              href="https://discord.gg/3dFmr5qaJK"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-blue-400 transition-colors"
            >
              Discord
            </a>
            <span>•</span>
            <a
              href="https://tarkov.dev"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-blue-400 transition-colors"
            >
              Data: Tarkov.dev
            </a>
          </div>
          <p className="text-center text-xs text-gray-600 mt-3">
            EFT Boss Spawns is a fan-made tool. Not affiliated with Battlestate
            Games.
          </p>
        </footer>
      </div>
    </div>
  );
}

// Lazy so three.js only loads when the 3D viewer is actually shown.
const BossModelPageLazy = lazy(() => import("@/components/BossModelPage"));

function App() {
  return (
    <BrowserRouter>
      <div className="flex flex-col min-h-screen">
        {/* <NavBar items={navItems} className="pt-4" /> */}
        <main className="flex-grow pb-24 sm:pb-16">
          <Routes>
            <Route path="/about" element={<About />} />
            <Route path="/privacy" element={<Privacy />} />
            {BOSS_MODELS.map(model => (
              <Route
                key={model.id}
                path={`/${model.id}-3d`}
                element={
                  <Suspense fallback={<div className="p-8 text-center text-gray-400">Loading 3D viewer...</div>}>
                    <BossModelPageLazy boss={model.id} />
                  </Suspense>
                }
              />
            ))}
            <Route path="/bosses-3d" element={
              <Suspense fallback={<div className="p-8 text-center text-gray-400">Loading 3D viewer...</div>}>
                <BossModelPageLazy />
              </Suspense>
            } />
            <Route path="/pvp" element={<MainApp />} />
            <Route path="/pve" element={<MainApp />} />
            <Route path="/season" element={<MainApp />} />
            <Route path="/compare" element={<MainApp />} />
            <Route path="/changes" element={<MainApp />} />
            <Route path="/" element={<MainApp />} />
            <Route path="*" element={<MainApp />} />
          </Routes>
        </main>
        <PatchToast />
        <Toaster />
        <VersionLabel />
      </div>
    </BrowserRouter>
  );
}

export default App;
