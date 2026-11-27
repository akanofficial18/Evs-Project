import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { CROP_BY_ID, INDIAN_CROPS } from './data/crops';
import { ALL_DISTRICTS } from './data/regions';
import { SOIL_BY_ID, USER_SOIL_BY_ID } from './data/soils';
import {
  AppLanguage,
  AssistantMessage,
  CropHealthAnalysis,
  CropTaskOverrides,
  FarmProfile,
  NavSectionId,
  PersistedAppState,
  PlacedPlotItem,
  SimulatorState,
  WeatherSnapshot,
} from './types/bhumi';
import {
  buildCropCalendar,
  dayToGrowthProgress,
  getCropTotalDurationDays,
} from './utils/cropCalendarEngine';
import { getUiStrings, LANGUAGE_LABELS } from './utils/i18n';
import {
  buildFarmingRecommendations,
  findNearestDistrict,
  matchLocalDistrictByName,
} from './utils/recommendationEngine';
import { COMPARABLE_SOIL_BY_CHOICE } from './utils/soilComparisonEngine';
import {
  fetchServerAppState,
  loadLocalAppState,
  saveLocalAppState,
  saveServerAppState,
} from './utils/storageService';
import {
  buildIllustrativeWeather,
  fetchOpenMeteoWeather,
  geocodeLocationName,
} from './utils/weatherService';
import { BhumiLogo } from './components/layout/BhumiLogo';
import { CropLibraryModal } from './components/farming/CropLibraryModal';
import { HomePage } from './pages/HomePage';
import { MyFarmPage } from './pages/MyFarmPage';
import { FarmSimulatorPage } from './pages/FarmSimulatorPage';
import { CropHealthPage } from './pages/CropHealthPage';
import { AssistantPage } from './pages/AssistantPage';

const INITIAL_DISTRICT = matchLocalDistrictByName('Pune') ?? ALL_DISTRICTS[0];
const INITIAL_CROP_ID = CROP_BY_ID['rice-indrayani'] ? 'rice-indrayani' : INDIAN_CROPS[0].id;

const DEFAULT_TASK_OVERRIDES: CropTaskOverrides = {
  completedIds: [],
  rescheduledDates: {},
  customTasks: [],
};

function createDefaultFarm(): FarmProfile {
  return {
    isConfigured: false,
    locationQuery: INITIAL_DISTRICT.name,
    resolvedLocationName: INITIAL_DISTRICT.name,
    lat: INITIAL_DISTRICT.lat,
    lng: INITIAL_DISTRICT.lng,
    matchedDistrictId: INITIAL_DISTRICT.id,
    landArea: 2,
    areaUnit: 'acres',
    soilChoice: 'black',
    primaryCropId: INITIAL_CROP_ID,
    soilTestReport: null,
    placedZones: [],
    weatherPreset: 'local',
    nutrientLevel: 'optimal',
    fertilizerKgPerAcre: 25,
  };
}

function createInitialSimState(
  farm: FarmProfile,
  weather: WeatherSnapshot
): SimulatorState {
  const userSoilOpt = USER_SOIL_BY_ID[farm.soilChoice] ?? USER_SOIL_BY_ID['unknown'];
  const soil = SOIL_BY_ID[userSoilOpt.mappedSoilId];
  const crop = CROP_BY_ID[farm.primaryCropId] ?? INDIAN_CROPS[0];
  const totalDays = getCropTotalDurationDays(crop);
  const initialDay = Math.max(1, Math.round(totalDays * 0.42));

  const defaultPh =
    typeof farm.soilPh === 'number'
      ? farm.soilPh
      : typeof farm.soilTestReport?.ph === 'number'
      ? farm.soilTestReport.ph
      : soil.typicalPh;

  const defaultMoisture =
    typeof farm.customWeather?.moisturePct === 'number'
      ? farm.customWeather.moisturePct
      : Math.min(80, Math.max(38, INITIAL_DISTRICT.soilMoistureBaseline));

  return {
    soilId: soil.id,
    soilChoice: farm.soilChoice,
    cropId: crop.id,
    growthStage: 'vegetative',
    growthProgress: dayToGrowthProgress(initialDay, totalDays),
    simulatedDay: initialDay,
    moisture: defaultMoisture,
    temperatureC: farm.customWeather?.temperatureC ?? weather.temperatureC,
    rainfall:
      farm.customWeather?.rainfallPct ??
      (weather.rainfallMm > 2 ? Math.min(75, Math.round(weather.rainfallMm * 4)) : 22),
    sunlightHours: farm.customWeather?.sunlightHours ?? 8,
    soilPh: defaultPh,
    nutrientLevel:
      farm.nutrientLevel ??
      (farm.soilTestReport?.nitrogenStatus === 'Low'
        ? 'low'
        : farm.soilTestReport?.nitrogenStatus === 'High'
        ? 'rich'
        : 'optimal'),
    fertilizerKgPerAcre: farm.fertilizerKgPerAcre ?? 25,
    irrigation: farm.irrigation ?? (crop.waterDemandLevel === 'Low' ? 'Rainfed' : 'Drip'),
    explodedAmount: 0,
    showRoots: true,
    showWaterFlow: true,
    showNutrients: true,
    selectedLayerId: null,
    placedZones: farm.placedZones,
  };
}

export function App() {
  const initialLocal = useMemo(() => loadLocalAppState(), []);

  const [activeNav, setActiveNav] = useState<NavSectionId>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cropLibraryOpen, setCropLibraryOpen] = useState(false);

  const [language, setLanguage] = useState<AppLanguage>(
    initialLocal?.language ?? 'en'
  );
  const [farm, setFarm] = useState<FarmProfile>(
    () => initialLocal?.farm ?? createDefaultFarm()
  );
  const [weather, setWeather] = useState<WeatherSnapshot>(() => {
    const startFarm = initialLocal?.farm ?? createDefaultFarm();
    const dist =
      ALL_DISTRICTS.find((d) => d.id === startFarm.matchedDistrictId) ?? INITIAL_DISTRICT;
    return buildIllustrativeWeather(dist, startFarm.resolvedLocationName);
  });
  const [weatherLoading, setWeatherLoading] = useState(false);

  const [simState, setSimState] = useState<SimulatorState>(() => {
    if (initialLocal?.simState) {
      const crop =
        CROP_BY_ID[initialLocal.simState.cropId] ?? INDIAN_CROPS[0];
      const totalDays = getCropTotalDurationDays(crop);
      return {
        ...initialLocal.simState,
        simulatedDay:
          initialLocal.simState.simulatedDay ??
          Math.max(1, Math.round(totalDays * 0.42)),
      };
    }
    const f = createDefaultFarm();
    return createInitialSimState(
      f,
      buildIllustrativeWeather(INITIAL_DISTRICT, INITIAL_DISTRICT.name)
    );
  });

  const [taskOverrides, setTaskOverrides] = useState<CropTaskOverrides>(
    () => initialLocal?.taskOverrides ?? DEFAULT_TASK_OVERRIDES
  );
  const [latestCropHealth, setLatestCropHealth] = useState<CropHealthAnalysis | null>(
    () => initialLocal?.latestCropHealth ?? null
  );
  const [assistantMessages, setAssistantMessages] = useState<AssistantMessage[]>(
    () => initialLocal?.assistantMessages ?? []
  );
  const [pendingAssistantPrompt, setPendingAssistantPrompt] = useState<string | null>(
    null
  );

  const hydratedFromServerRef = useRef(false);
  const serverSaveTimerRef = useRef<number | null>(null);

  const activeDistrict = useMemo(
    () => ALL_DISTRICTS.find((d) => d.id === farm.matchedDistrictId) ?? INITIAL_DISTRICT,
    [farm.matchedDistrictId]
  );

  const refreshWeatherForCoords = useCallback(
    async (lat: number, lng: number, label: string, fallbackDistrict = activeDistrict) => {
      setWeatherLoading(true);
      const snapshot = await fetchOpenMeteoWeather(lat, lng, label, fallbackDistrict);
      setWeather(snapshot);
      setWeatherLoading(false);
      return snapshot;
    },
    [activeDistrict]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      const serverState = await fetchServerAppState();
      if (!active || !serverState) {
        hydratedFromServerRef.current = true;
        refreshWeatherForCoords(
          farm.lat,
          farm.lng,
          farm.resolvedLocationName,
          activeDistrict
        );
        return;
      }

      const localUpdated = initialLocal?.updatedAt
        ? Date.parse(initialLocal.updatedAt)
        : 0;
      const serverUpdated = serverState.updatedAt
        ? Date.parse(serverState.updatedAt)
        : 0;

      if (!initialLocal || serverUpdated > localUpdated) {
        setLanguage(serverState.language ?? 'en');
        setFarm(serverState.farm);
        setSimState(serverState.simState);
        setTaskOverrides(serverState.taskOverrides ?? DEFAULT_TASK_OVERRIDES);
        setLatestCropHealth(serverState.latestCropHealth ?? null);
        setAssistantMessages(serverState.assistantMessages ?? []);
        const serverDist =
          ALL_DISTRICTS.find((d) => d.id === serverState.farm.matchedDistrictId) ??
          INITIAL_DISTRICT;
        refreshWeatherForCoords(
          serverState.farm.lat,
          serverState.farm.lng,
          serverState.farm.resolvedLocationName,
          serverDist
        );
      } else {
        refreshWeatherForCoords(
          farm.lat,
          farm.lng,
          farm.resolvedLocationName,
          activeDistrict
        );
      }
      hydratedFromServerRef.current = true;
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const payload: PersistedAppState = {
      version: 1,
      language,
      farm,
      simState,
      taskOverrides,
      latestCropHealth,
      assistantMessages,
      updatedAt: new Date().toISOString(),
    };
    saveLocalAppState(payload);

    if (!hydratedFromServerRef.current) return;

    if (serverSaveTimerRef.current) {
      window.clearTimeout(serverSaveTimerRef.current);
    }
    serverSaveTimerRef.current = window.setTimeout(() => {
      saveServerAppState(payload);
    }, 350);

    return () => {
      if (serverSaveTimerRef.current) {
        window.clearTimeout(serverSaveTimerRef.current);
      }
    };
  }, [
    assistantMessages,
    farm,
    language,
    latestCropHealth,
    simState,
    taskOverrides,
  ]);

  const handleSaveFarm = useCallback(
    async (nextFarm: FarmProfile, locationSearchNeeded = false) => {
      let resolvedName = nextFarm.resolvedLocationName || nextFarm.locationQuery;
      let lat = nextFarm.lat;
      let lng = nextFarm.lng;
      let nearestDistrict =
        ALL_DISTRICTS.find((d) => d.id === nextFarm.matchedDistrictId) ?? INITIAL_DISTRICT;

      if (locationSearchNeeded && nextFarm.locationQuery.trim()) {
        const localMatch = matchLocalDistrictByName(nextFarm.locationQuery);
        if (localMatch) {
          resolvedName = localMatch.name;
          lat = localMatch.lat;
          lng = localMatch.lng;
          nearestDistrict = localMatch;
        } else {
          const geo = await geocodeLocationName(nextFarm.locationQuery);
          if (geo) {
            resolvedName = geo.name;
            lat = geo.lat;
            lng = geo.lng;
            nearestDistrict = findNearestDistrict(geo.lat, geo.lng);
          } else {
            resolvedName = nextFarm.locationQuery.trim();
          }
        }
      }

      const latestWeather = locationSearchNeeded
        ? await refreshWeatherForCoords(lat, lng, resolvedName, nearestDistrict)
        : weather;

      const userSoilOpt =
        USER_SOIL_BY_ID[nextFarm.soilChoice] ?? USER_SOIL_BY_ID['unknown'];
      const mappedSoil = SOIL_BY_ID[userSoilOpt.mappedSoilId];
      const soilSpec =
        COMPARABLE_SOIL_BY_CHOICE[
          nextFarm.soilChoice === 'unknown' ? 'loamy' : nextFarm.soilChoice
        ];
      const crop = CROP_BY_ID[nextFarm.primaryCropId] ?? INDIAN_CROPS[0];

      const nextZones =
        nextFarm.primaryCropId !== farm.primaryCropId && nextFarm.placedZones.length === 0
          ? []
          : nextFarm.placedZones;

      const updatedFarm: FarmProfile = {
        ...nextFarm,
        resolvedLocationName: resolvedName,
        lat,
        lng,
        matchedDistrictId: nearestDistrict.id,
        placedZones: nextZones,
      };

      setFarm(updatedFarm);

      const resolvedPh =
        typeof updatedFarm.soilPh === 'number'
          ? updatedFarm.soilPh
          : typeof updatedFarm.soilTestReport?.ph === 'number'
          ? updatedFarm.soilTestReport.ph
          : soilSpec?.typicalPh ?? mappedSoil.typicalPh;

      const rainPct =
        latestWeather.rainfallMm > 2
          ? Math.min(75, Math.round(latestWeather.rainfallMm * 4))
          : Math.min(45, Math.round(nearestDistrict.annualRainfallMm / 45));

      const moisturePct =
        soilSpec?.defaultMoisturePct ??
        Math.min(78, Math.max(40, nearestDistrict.soilMoistureBaseline));

      const resolvedNutrients =
        updatedFarm.nutrientLevel ??
        (updatedFarm.soilTestReport?.nitrogenStatus === 'Low'
          ? 'low'
          : updatedFarm.soilTestReport?.nitrogenStatus === 'High'
          ? 'rich'
          : 'optimal');

      setSimState((prev) => ({
        ...prev,
        soilId: mappedSoil.id,
        soilChoice: updatedFarm.soilChoice,
        cropId: crop.id,
        temperatureC: latestWeather.temperatureC,
        rainfall: rainPct,
        moisture: moisturePct,
        soilPh: resolvedPh,
        nutrientLevel: resolvedNutrients,
        fertilizerKgPerAcre: updatedFarm.fertilizerKgPerAcre ?? 25,
        irrigation:
          updatedFarm.irrigation ??
          (crop.waterDemandLevel === 'Low' ? 'Rainfed' : 'Drip'),
        placedZones: nextZones,
      }));
    },
    [farm.primaryCropId, refreshWeatherForCoords, weather]
  );

  const handleUpdateFarmPatch = useCallback((patch: Partial<FarmProfile>) => {
    setFarm((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdatePlacedZones = useCallback((zones: PlacedPlotItem[]) => {
    setFarm((prev) => ({ ...prev, placedZones: zones }));
    setSimState((prev) => ({ ...prev, placedZones: zones }));
  }, []);

  const handleSelectCropFromLibrary = useCallback((cropId: string) => {
    const crop = CROP_BY_ID[cropId];
    if (!crop) return;
    const totalDays = getCropTotalDurationDays(crop);
    setFarm((prev) => ({ ...prev, primaryCropId: crop.id }));
    setSimState((prev) => ({
      ...prev,
      cropId: crop.id,
      simulatedDay: Math.max(1, Math.round(((prev.growthProgress - 8) / 92) * totalDays)),
      irrigation: crop.waterDemandLevel === 'Low' ? 'Rainfed' : prev.irrigation,
    }));
  }, []);

  const handleUpdateSim = useCallback((patch: Partial<SimulatorState>) => {
    setSimState((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetSim = useCallback(() => {
    const userSoilOpt = USER_SOIL_BY_ID[farm.soilChoice] ?? USER_SOIL_BY_ID['unknown'];
    const mappedSoil = SOIL_BY_ID[userSoilOpt.mappedSoilId];
    const soilSpec =
      COMPARABLE_SOIL_BY_CHOICE[
        farm.soilChoice === 'unknown' ? 'loamy' : farm.soilChoice
      ];
    const crop = CROP_BY_ID[farm.primaryCropId] ?? INDIAN_CROPS[0];
    const totalDays = getCropTotalDurationDays(crop);
    const resetDay = Math.max(1, Math.round(totalDays * 0.42));

    setSimState((prev) => ({
      ...prev,
      soilId: mappedSoil.id,
      soilChoice: farm.soilChoice,
      cropId: crop.id,
      growthStage: 'vegetative',
      simulatedDay: resetDay,
      growthProgress: dayToGrowthProgress(resetDay, totalDays),
      moisture:
        soilSpec?.defaultMoisturePct ??
        Math.min(78, Math.max(40, activeDistrict.soilMoistureBaseline)),
      temperatureC: weather.temperatureC,
      rainfall:
        weather.rainfallMm > 2 ? Math.min(75, Math.round(weather.rainfallMm * 4)) : 22,
      sunlightHours: 8,
      soilPh:
        typeof farm.soilPh === 'number'
          ? farm.soilPh
          : typeof farm.soilTestReport?.ph === 'number'
          ? farm.soilTestReport.ph
          : soilSpec?.typicalPh ?? mappedSoil.typicalPh,
      nutrientLevel: farm.nutrientLevel ?? 'optimal',
      fertilizerKgPerAcre: farm.fertilizerKgPerAcre ?? 25,
      irrigation:
        farm.irrigation ?? (crop.waterDemandLevel === 'Low' ? 'Rainfed' : 'Drip'),
      explodedAmount: 0,
      showRoots: true,
      showWaterFlow: true,
      showNutrients: true,
      selectedLayerId: null,
    }));
  }, [activeDistrict.soilMoistureBaseline, farm, weather.rainfallMm, weather.temperatureC]);

  const handleToggleTask = useCallback((taskId: string) => {
    setTaskOverrides((prev) => {
      const exists = prev.completedIds.includes(taskId);
      const completedIds = exists
        ? prev.completedIds.filter((id) => id !== taskId)
        : [...prev.completedIds, taskId];
      const customTasks = prev.customTasks.map((t) =>
        t.id === taskId ? { ...t, completed: !t.completed } : t
      );
      return { ...prev, completedIds, customTasks };
    });
  }, []);

  const handleRescheduleTask = useCallback((taskId: string, newDate: string) => {
    setTaskOverrides((prev) => ({
      ...prev,
      rescheduledDates: {
        ...prev.rescheduledDates,
        [taskId]: newDate,
      },
      customTasks: prev.customTasks.map((t) =>
        t.id === taskId ? { ...t, scheduledDate: newDate } : t
      ),
    }));
  }, []);

  const handleAddCustomTask = useCallback(
    (title: string, scheduledDate: string, description: string) => {
      setTaskOverrides((prev) => ({
        ...prev,
        customTasks: [
          ...prev.customTasks,
          {
            id: `custom_${Date.now()}`,
            title,
            scheduledDate,
            description,
            completed: false,
          },
        ],
      }));
    },
    []
  );

  const handleDeleteCustomTask = useCallback((taskId: string) => {
    setTaskOverrides((prev) => ({
      ...prev,
      completedIds: prev.completedIds.filter((id) => id !== taskId),
      customTasks: prev.customTasks.filter((t) => t.id !== taskId),
    }));
  }, []);

  const activeCrop =
    CROP_BY_ID[simState.cropId] ?? CROP_BY_ID[farm.primaryCropId] ?? INDIAN_CROPS[0];

  const recommendations = useMemo(
    () =>
      buildFarmingRecommendations({
        farm,
        simState,
        weather,
        district: activeDistrict,
      }),
    [activeDistrict, farm, simState, weather]
  );

  const calendar = useMemo(
    () =>
      buildCropCalendar({
        crop: activeCrop,
        farm,
        simState,
        weather,
        overrides: taskOverrides,
      }),
    [activeCrop, farm, simState, weather, taskOverrides]
  );

  const navigateTo = (section: NavSectionId) => {
    setActiveNav(section);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const t = getUiStrings(language);
  const navItems: { id: NavSectionId; label: string }[] = [
    { id: 'home', label: t.nav.home },
    { id: 'my-farm', label: t.nav.myFarm },
    { id: 'simulator', label: t.nav.simulator },
    { id: 'crop-health', label: t.nav.cropHealth },
    { id: 'assistant', label: t.nav.assistant },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F9F4] text-[#132217] agrivision-mesh-bg">
      {/* Crisp White 3-Zone Header Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#DCE7D7]">
        <div className="h-[3px] w-full agrivision-accent-bar" />
        <div className="max-w-[1320px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="flex items-center gap-2.5 text-left shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#267B33]"
          >
            <BhumiLogo size={36} variant="light" />
            <span className="font-display font-bold text-lg tracking-tight text-[#132217] whitespace-nowrap shrink-0">
              AgriVision
            </span>
          </button>

          {/* Zone 2: 5 Separate Clean Typography Navigation Tabs */}
          <nav className="hidden lg:flex items-center gap-7" aria-label="Main navigation">
            {navItems.map((item) => {
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`py-5 text-sm font-semibold border-b-2 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#267B33] ${
                    isActive
                      ? 'border-[#267B33] text-[#1E6B2B]'
                      : 'border-transparent text-[#384F3C] hover:text-[#132217] hover:border-[#A6CE39]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action + Mobile Menu Toggle */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigateTo(activeNav === 'simulator' ? 'my-farm' : 'simulator')}
              className="hidden sm:inline-flex items-center px-4 py-2 rounded-lg agrivision-btn-gradient text-white text-xs font-semibold shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              {activeNav === 'simulator' ? t.nav.myFarm : t.home.openSimulator}
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 rounded-lg text-[#132217] hover:bg-[#EFF4EC] cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-[#DCE7D7] bg-white px-4 py-3 space-y-1">
            {navItems.map((item) => {
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors duration-150 cursor-pointer ${
                    isActive
                      ? 'agrivision-btn-gradient text-white'
                      : 'text-[#384F3C] hover:bg-[#F4F8F1] hover:text-[#132217]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* Main Content */}
      <main key={activeNav} className="flex-1 w-full agrivision-panel-enter">
        {activeNav === 'home' && (
          <HomePage
            farm={farm}
            district={activeDistrict}
            weather={weather}
            simState={simState}
            calendar={calendar}
            latestCropHealth={latestCropHealth}
            language={language}
            onNavigate={navigateTo}
          />
        )}

        {activeNav !== 'home' && (
          <div className="max-w-[1320px] mx-auto px-4 sm:px-8 py-6 sm:py-8">
            {activeNav === 'my-farm' && (
              <MyFarmPage
                farm={farm}
                district={activeDistrict}
                weather={weather}
                weatherLoading={weatherLoading}
                recommendations={recommendations}
                calendar={calendar}
                language={language}
                onSaveFarm={handleSaveFarm}
                onRefreshWeather={() =>
                  refreshWeatherForCoords(
                    farm.lat,
                    farm.lng,
                    farm.resolvedLocationName,
                    activeDistrict
                  )
                }
                onStartSimulation={() => navigateTo('simulator')}
                onOpenCropLibrary={() => setCropLibraryOpen(true)}
                onToggleTask={handleToggleTask}
                onRescheduleTask={handleRescheduleTask}
                onAddCustomTask={handleAddCustomTask}
                onDeleteCustomTask={handleDeleteCustomTask}
              />
            )}

            {activeNav === 'simulator' && (
              <FarmSimulatorPage
                farm={farm}
                district={activeDistrict}
                weather={weather}
                simState={simState}
                recommendations={recommendations}
                language={language}
                onUpdateSim={handleUpdateSim}
                onUpdateFarm={handleUpdateFarmPatch}
                onUpdatePlacedZones={handleUpdatePlacedZones}
                onResetSim={handleResetSim}
                onOpenSetup={() => navigateTo('my-farm')}
                onOpenCropLibrary={() => setCropLibraryOpen(true)}
              />
            )}

            {activeNav === 'crop-health' && (
              <CropHealthPage
                farm={farm}
                weather={weather}
                language={language}
                latestAnalysis={latestCropHealth}
                onSaveAnalysis={setLatestCropHealth}
                onAskAssistant={(prompt) => {
                  if (prompt) setPendingAssistantPrompt(prompt);
                  navigateTo('assistant');
                }}
              />
            )}

            {activeNav === 'assistant' && (
              <AssistantPage
                farm={farm}
                district={activeDistrict}
                weather={weather}
                simState={simState}
                calendar={calendar}
                latestCropHealth={latestCropHealth}
                language={language}
                onChangeLanguage={setLanguage}
                messages={assistantMessages}
                onChangeMessages={setAssistantMessages}
                pendingPrompt={pendingAssistantPrompt}
                onConsumePendingPrompt={() => setPendingAssistantPrompt(null)}
              />
            )}
          </div>
        )}
      </main>

      {/* Clean Light Footer */}
      <footer className="bg-white text-[#132217] border-t border-[#DCE7D7]">
        <div className="h-[3px] w-full agrivision-accent-bar" />
        <div className="max-w-[1320px] mx-auto px-4 sm:px-8 py-12 grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <BhumiLogo size={36} variant="light" />
              <span className="font-display font-bold text-lg text-[#132217]">AgriVision</span>
            </div>
            <p className="text-xs text-[#384F3C] leading-relaxed max-w-sm">
              Practical farm management, crop calendars, 3D soil-root exploration, leaf health photo screening, and farming guidance built for everyday field planning.
            </p>
            <p className="text-[11px] text-[#4A614E]">
              Simulation values and AI photo checks are decision-support aids—always confirm soil NPK and treatment dosages with your local Krishi Vigyan Kendra (KVK).
            </p>
          </div>

          <div className="md:col-span-4 space-y-3">
            <div className="text-xs font-bold text-[#1E6B2B]">Platform Sections</div>
            <div className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTo(item.id)}
                  className="text-left text-[#384F3C] hover:text-[#1E6B2B] font-medium transition-colors cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCropLibraryOpen(true)}
                className="text-left text-[#384F3C] hover:text-[#1E6B2B] font-medium transition-colors cursor-pointer"
              >
                Crop Library
              </button>
            </div>
          </div>

          <div className="md:col-span-3 space-y-3">
            <div className="text-xs font-bold text-[#1E6B2B]">Language</div>
            <div className="flex flex-wrap gap-1.5">
              {(['en', 'hi', 'mr'] as AppLanguage[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLanguage(lang)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer ${
                    language === lang
                      ? 'agrivision-btn-gradient text-white shadow-sm'
                      : 'bg-[#F5F8F3] border border-[#C6D5C2] text-[#1E3323] hover:border-[#267B33]'
                  }`}
                >
                  {LANGUAGE_LABELS[lang]}
                </button>
              ))}
            </div>
            <div className="text-[11px] text-[#4A614E] pt-1">
              Weather: {weather.sourceLabel}
            </div>
          </div>
        </div>
      </footer>

      {/* Crop Library Modal (Accessible from My Farm, Simulator, and Footer) */}
      <CropLibraryModal
        open={cropLibraryOpen}
        onClose={() => setCropLibraryOpen(false)}
        selectedCropId={farm.primaryCropId}
        soilChoice={farm.soilChoice}
        district={activeDistrict}
        weather={weather}
        onSelectForFarm={(cropId) => {
          handleSelectCropFromLibrary(cropId);
        }}
        onSelectAndSimulate={(cropId) => {
          handleSelectCropFromLibrary(cropId);
          navigateTo('simulator');
        }}
      />
    </div>
  );
}

export default App;
