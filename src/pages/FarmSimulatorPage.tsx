import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Droplets,
  FastForward,
  Grid,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CROP_BY_ID, INDIAN_CROPS } from '../data/crops';
import { SOIL_BY_ID, USER_SOIL_BY_ID } from '../data/soils';
import {
  AppLanguage,
  AreaUnit,
  DistrictData,
  FarmProfile,
  FarmingRecommendations,
  GrowthStage,
  IrrigationMethod,
  NutrientLevel,
  PlacedPlotItem,
  SimulatorState,
  SoilHorizon,
  UserSoilChoice,
  WeatherSnapshot,
} from '../types/bhumi';
import {
  Bhumi3DCanvas,
  CameraPresetId,
  SimDiagnostics,
} from '../components/simulator/Bhumi3DCanvas';
import { VirtualLandGrid } from '../components/farming/VirtualLandGrid';
import {
  dayToGrowthProgress,
  getCropTotalDurationDays,
} from '../utils/cropCalendarEngine';
import { getUiStrings } from '../utils/i18n';
import {
  buildSoilSwitchDiff,
  COMPARABLE_SOIL_BY_CHOICE,
  COMPARABLE_SOILS,
  estimateCropYield,
  evaluateCropAcrossSoils,
  evaluateCropVisualResponse,
  getSelectionVerdictFromScore,
  run30DayFieldSimulation,
} from '../utils/soilComparisonEngine';

interface FarmSimulatorPageProps {
  farm: FarmProfile;
  district: DistrictData;
  weather: WeatherSnapshot;
  simState: SimulatorState;
  recommendations: FarmingRecommendations;
  language: AppLanguage;
  onUpdateSim: (patch: Partial<SimulatorState>) => void;
  onUpdateFarm: (patch: Partial<FarmProfile>) => void;
  onUpdatePlacedZones: (zones: PlacedPlotItem[]) => void;
  onResetSim: () => void;
  onOpenSetup: () => void;
  onOpenCropLibrary: () => void;
}

type SimSpeedMode = '1d' | '3d' | 'demo-fast';

const SPEED_INTERVAL_MS: Record<SimSpeedMode, { intervalMs: number; stepDays: number; label: string }> = {
  '1d': { intervalMs: 1000, stepDays: 1, label: '1 day/sec' },
  '3d': { intervalMs: 333, stepDays: 1, label: '3 days/sec' },
  'demo-fast': { intervalMs: 110, stepDays: 2, label: 'Demo Fast' },
};

const GROWTH_STAGES: { id: GrowthStage; label: string; ratio: number }[] = [
  { id: 'seed', label: '1. Seed', ratio: 0.08 },
  { id: 'vegetative', label: '2. Growing', ratio: 0.42 },
  { id: 'flowering', label: '3. Flowering', ratio: 0.72 },
  { id: 'mature', label: '4. Harvest', ratio: 1.0 },
];

function progressToStage(pct: number): GrowthStage {
  if (pct < 26) return 'seed';
  if (pct < 60) return 'vegetative';
  if (pct < 86) return 'flowering';
  return 'mature';
}

const CAMERA_VIEWS: { id: CameraPresetId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'profile', label: 'Soil Layers' },
  { id: 'roots', label: 'Roots' },
  { id: 'canopy', label: 'Plants' },
  { id: 'topdown', label: 'Top View' },
];

export const FarmSimulatorPage: React.FC<FarmSimulatorPageProps> = ({
  farm,
  district,
  weather,
  simState,
  recommendations,
  language,
  onUpdateSim,
  onUpdateFarm,
  onUpdatePlacedZones,
  onResetSim,
  onOpenSetup,
  onOpenCropLibrary,
}) => {
  const t = getUiStrings(language);
  const [dockOpen, setDockOpen] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('overview');
  const [cameraTrigger, setCameraTrigger] = useState(0);
  const [autoGrow, setAutoGrow] = useState(false);
  const [speedMode, setSpeedMode] = useState<SimSpeedMode>('1d');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [waterChartOpen, setWaterChartOpen] = useState(false);
  const [plotGridOpen, setPlotGridOpen] = useState(false);
  const [prevSoilChoice, setPrevSoilChoice] = useState<UserSoilChoice | null>(null);
  const [diagnostics, setDiagnostics] = useState<SimDiagnostics>({
    plantHealthPct: 86,
    waterStatus: 'Optimal',
    stressReason: 'Healthy growing conditions',
    rootDepthCm: 64,
    standSurvivalPct: 100,
    soilGrowthLabel: 'Thriving uniform stand',
    verdictTier: 'perfect',
    verdictText: 'Perfect for this type',
    colourText: 'Deep lush green',
    sizeText: 'Tall, broad & dense',
    textureText: 'Smooth & waxy',
  });

  const activeSoil = SOIL_BY_ID[simState.soilId];
  const currentSoilChoice: UserSoilChoice = simState.soilChoice ?? farm.soilChoice;
  const userSoilOpt = USER_SOIL_BY_ID[currentSoilChoice] ?? USER_SOIL_BY_ID['unknown'];
  const activeCrop = CROP_BY_ID[simState.cropId] ?? INDIAN_CROPS[0];
  const totalCropDays = getCropTotalDurationDays(activeCrop);
  const currentDay = Math.max(1, Math.min(totalCropDays, simState.simulatedDay || 1));

  const selectedHorizon: SoilHorizon | null = simState.selectedLayerId
    ? activeSoil.horizons.find((h) => h.id === simState.selectedLayerId) ?? null
    : null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.key === 'h' || e.key === 'H') &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLSelectElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Realistic day-by-day simulation timer (1 day/sec default, 3 days/sec, or explicit Demo Fast)
  useEffect(() => {
    if (!autoGrow) return;
    const cfg = SPEED_INTERVAL_MS[speedMode];
    const id = window.setInterval(() => {
      const nextDay =
        currentDay >= totalCropDays
          ? 1
          : Math.min(totalCropDays, currentDay + cfg.stepDays);
      const nextPct = dayToGrowthProgress(nextDay, totalCropDays);
      onUpdateSim({
        simulatedDay: nextDay,
        growthProgress: nextPct,
        growthStage: progressToStage(nextPct),
      });
    }, cfg.intervalMs);
    return () => window.clearInterval(id);
  }, [autoGrow, currentDay, totalCropDays, speedMode, onUpdateSim]);

  const setSimulatedDay = (targetDay: number) => {
    const clamped = Math.max(1, Math.min(totalCropDays, Math.round(targetDay)));
    const nextPct = dayToGrowthProgress(clamped, totalCropDays);
    onUpdateSim({
      simulatedDay: clamped,
      growthProgress: nextPct,
      growthStage: progressToStage(nextPct),
    });
  };

  const handleCameraPreset = (preset: CameraPresetId) => {
    setCameraPreset(preset);
    setCameraTrigger((n) => n + 1);
  };

  const handleSwitchSoil = (nextChoice: Exclude<UserSoilChoice, 'unknown'>) => {
    if (nextChoice === currentSoilChoice) return;
    setPrevSoilChoice(currentSoilChoice);
    const spec = COMPARABLE_SOIL_BY_CHOICE[nextChoice];
    onUpdateSim({
      soilChoice: nextChoice,
      soilId: spec.mappedSoilId,
      soilPh: spec.typicalPh,
      moisture: spec.defaultMoisturePct,
    });
  };

  const soilOutcomes = useMemo(
    () =>
      evaluateCropAcrossSoils({
        crop: activeCrop,
        district,
        weather,
        irrigation: simState.irrigation,
      }),
    [activeCrop, district, weather, simState.irrigation]
  );

  const currentSoilOutcome = useMemo(() => {
    const resolved = currentSoilChoice === 'unknown' ? 'loamy' : currentSoilChoice;
    return soilOutcomes.find((o) => o.soilChoice === resolved) ?? soilOutcomes[0];
  }, [currentSoilChoice, soilOutcomes]);

  const soilSwitchDiff = useMemo(() => {
    if (!prevSoilChoice) return null;
    return buildSoilSwitchDiff(activeCrop, prevSoilChoice, currentSoilChoice, soilOutcomes);
  }, [activeCrop, prevSoilChoice, currentSoilChoice, soilOutcomes]);

  const currentVisualSummary = useMemo(
    () =>
      evaluateCropVisualResponse({
        crop: activeCrop,
        soilChoice: currentSoilChoice,
        irrigation: simState.irrigation,
        temperatureC: simState.temperatureC,
        moisturePct: simState.moisture,
        rainfallPct: simState.rainfall,
        sunlightHours: simState.sunlightHours,
        soilPh: simState.soilPh,
        nutrientLevel: simState.nutrientLevel,
        fertilizerKgPerAcre: simState.fertilizerKgPerAcre,
        growthProgress: simState.growthProgress,
        annualRainfallMm: district.annualRainfallMm,
      }),
    [activeCrop, currentSoilChoice, district.annualRainfallMm, simState]
  );

  const liveYield = useMemo(
    () =>
      estimateCropYield({
        crop: activeCrop,
        soilChoice: currentSoilChoice,
        irrigation: simState.irrigation,
        temperatureC: simState.temperatureC,
        moisturePct: simState.moisture,
        rainfallPct: simState.rainfall,
        sunlightHours: simState.sunlightHours,
        soilPh: simState.soilPh,
        nutrientLevel: simState.nutrientLevel,
        fertilizerKgPerAcre: simState.fertilizerKgPerAcre,
        annualRainfallMm: district.annualRainfallMm,
        landArea: farm.landArea,
        areaUnit: farm.areaUnit,
      }),
    [activeCrop, currentSoilChoice, district.annualRainfallMm, farm.areaUnit, farm.landArea, simState]
  );

  // Baseline healthy comparison for Scenario Comparison card
  const healthyBenchmarkYield = useMemo(
    () =>
      estimateCropYield({
        crop: activeCrop,
        soilChoice: currentSoilChoice,
        irrigation: 'Drip',
        temperatureC: Math.round((activeCrop.tempMinC + activeCrop.tempMaxC) / 2),
        moisturePct: 62,
        rainfallPct: 28,
        sunlightHours: 8,
        soilPh: Number(((activeCrop.idealPhMin + activeCrop.idealPhMax) / 2).toFixed(1)),
        nutrientLevel: 'optimal',
        fertilizerKgPerAcre: 30,
        annualRainfallMm: district.annualRainfallMm,
        landArea: farm.landArea,
        areaUnit: farm.areaUnit,
      }),
    [activeCrop, currentSoilChoice, district.annualRainfallMm, farm.areaUnit, farm.landArea]
  );

  const sim30Day = useMemo(
    () =>
      waterChartOpen
        ? run30DayFieldSimulation({
            crop: activeCrop,
            soilChoice: currentSoilChoice,
            district,
            weather,
            irrigation: simState.irrigation,
            landArea: farm.landArea,
            areaUnit: farm.areaUnit,
          })
        : null,
    [activeCrop, currentSoilChoice, district, farm.areaUnit, farm.landArea, simState.irrigation, waterChartOpen, weather]
  );

  const healthColor =
    diagnostics.plantHealthPct >= 75
      ? 'text-[#1E6B2B]'
      : diagnostics.plantHealthPct >= 50
      ? 'text-[#9A6B04]'
      : 'text-[#DC2626]';

  const waterColor =
    diagnostics.waterStatus === 'Optimal'
      ? 'text-[#1E6B2B]'
      : diagnostics.waterStatus === 'Dry Stress'
      ? 'text-[#B45309]'
      : 'text-[#1D4ED8]';

  const verdictBadgeClass =
    diagnostics.verdictTier === 'perfect'
      ? 'bg-[#ECFDF5] border border-[#6EE7B7] text-[#065F46]'
      : diagnostics.verdictTier === 'can-grow'
      ? 'bg-[#FFFBEB] border border-[#FCD34D] text-[#92400E]'
      : 'bg-[#FEF2F2] border border-[#FCA5A5] text-[#991B1B]';

  const yieldDeltaVsIdeal = liveYield.yieldPercentOfOptimal - healthyBenchmarkYield.yieldPercentOfOptimal;

  return (
    <div className="space-y-6 pb-8">
      {/* Compact Simulator Title + Crop Library Shortcut + Estimate Notice */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#132217]">
            {t.simulator.heading} — {activeCrop.varietyName.split(' (')[0]}
          </h1>
          <p className="text-xs text-[#4A614E]">
            Interactive 3D visualization and model-generated estimates (educational simulation, not field measurement). Drag to rotate, scroll to zoom.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenCropLibrary}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-[#132217] border border-[#C6D5C2] hover:border-[#267B33] text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#1E6B2B]" />
            {t.simulator.browseLibrary}
          </button>
          <button
            type="button"
            onClick={onOpenSetup}
            className="px-3.5 py-2 rounded-lg agrivision-btn-gradient text-white text-xs font-bold cursor-pointer"
          >
            Edit My Farm
          </button>
        </div>
      </div>

      {/* Main 3D Simulation Stage */}
      <div className="relative w-full h-[68vh] min-h-[540px] max-h-[780px] rounded-xl overflow-hidden border border-[#C6D5C2] bg-[#EAF2E6] shadow-lg">
        <Bhumi3DCanvas
          simState={simState}
          cameraPreset={cameraPreset}
          cameraPresetTrigger={cameraTrigger}
          onSelectLayer={(layerId) => onUpdateSim({ selectedLayerId: layerId })}
          onDiagnosticsChange={setDiagnostics}
        />

        {/* Top-Left Readout HUD (Crisp White Card, No backdrop-blur over WebGL) */}
        <div className="absolute top-4 left-4 z-10 pointer-events-auto bg-white/95 text-[#132217] border border-[#DCE7D7] rounded-xl px-4 py-3 max-w-[92%] sm:max-w-2xl space-y-1.5 shadow-lg">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-display font-bold text-sm text-[#132217]">
              {activeCrop.varietyName.split(' (')[0]}
            </span>
            <span className="text-[#9AB5A3]" aria-hidden="true">·</span>
            <span className="text-xs text-[#1E6B2B] font-bold">{userSoilOpt.label}</span>
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded ${verdictBadgeClass}`}>
              {diagnostics.verdictText}
            </span>
            <span className="font-mono text-[11px] bg-[#132217] text-white font-bold px-2 py-0.5 rounded tabular-nums">
              Day {currentDay} / {totalCropDays}
            </span>
          </div>

          {/* Model-Estimated Yield + Visual Changes */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="font-mono font-bold text-[#9A6B04] tabular-nums">
              Est. Yield (model): {liveYield.formattedPerUnit} ({liveYield.formattedTotal})
            </span>
            <span className="text-[#384F3C] tabular-nums">
              {liveYield.yieldPercentOfOptimal}% of ideal
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#4A614E]">
            <span>
              Colour: <strong className="text-[#132217]">{currentVisualSummary.colourText}</strong>
            </span>
            <span className="text-[#C6D5C2]" aria-hidden="true">·</span>
            <span>
              Size: <strong className="text-[#132217]">{currentVisualSummary.sizeText}</strong>
            </span>
            <span className="text-[#C6D5C2]" aria-hidden="true">·</span>
            <span>
              Texture: <strong className="text-[#132217]">{currentVisualSummary.textureText}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums pt-0.5 border-t border-[#DCE7D7]">
            <span>
              Vigor (est.): <strong className={healthColor}>{diagnostics.plantHealthPct}%</strong>
            </span>
            <span>
              Water: <strong className={waterColor}>{diagnostics.waterStatus}</strong>
            </span>
            <span>
              Roots: <strong className="text-[#132217]">{diagnostics.rootDepthCm} cm</strong>
            </span>
            <span className="text-[#384F3C]">
              {simState.temperatureC}°C · {simState.irrigation}
            </span>
          </div>
        </div>

        {/* Dismissible Soil Horizon Inspector when user clicks a 3D soil layer */}
        {selectedHorizon && (
          <div className="absolute top-4 right-4 z-10 pointer-events-auto w-72 bg-white/95 text-[#132217] border border-[#DCE7D7] rounded-xl p-4 shadow-lg">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-mono font-bold text-[#9A6B04]">
                  {selectedHorizon.horizonCode} · {selectedHorizon.depthCm}
                </div>
                <h4 className="font-display text-sm font-bold text-[#132217] mt-0.5">
                  {selectedHorizon.name}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => onUpdateSim({ selectedLayerId: null })}
                className="p-1 text-[#4A614E] hover:text-[#132217] rounded-md cursor-pointer"
                aria-label="Close soil layer details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#384F3C] mt-2 leading-relaxed">
              {selectedHorizon.texture}. {selectedHorizon.mineralNotes}
            </p>
            <div className="mt-3 pt-2.5 border-t border-[#DCE7D7] space-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[#4A614E]">Water Role</span>
                <span className="text-right text-[#132217] font-semibold">
                  {selectedHorizon.moistureCapacity}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#4A614E]">Root Activity</span>
                <span className="text-right text-[#132217] font-semibold">
                  {selectedHorizon.rootDensity}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Unified Collapsible Bottom Control Dock with Day-by-Day & Speed Controls */}
        <div
          className={`absolute left-1/2 -translate-x-1/2 z-10 w-[min(980px,96%)] transition-transform duration-200 ease-out ${
            dockOpen ? 'bottom-3 translate-y-0' : 'bottom-3 translate-y-[calc(100%-34px)]'
          }`}
        >
          <div className="flex justify-center mb-1">
            <button
              type="button"
              onClick={() => setDockOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-t-lg rounded-b bg-white/95 text-[#132217] hover:text-[#1E6B2B] border border-[#DCE7D7] text-xs font-semibold whitespace-nowrap shadow-sm cursor-pointer"
            >
              {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              {dockOpen ? 'Hide Controls (H)' : 'Show Controls (H)'}
            </button>
          </div>

          <div className="bg-white/95 text-[#132217] border border-[#DCE7D7] rounded-xl p-3 space-y-2.5 shadow-xl">
            {/* Row 1: Crop + Soil Switcher + Stage Jump */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Switch crop in 3D simulator"
                  value={simState.cropId}
                  onChange={(e) => {
                    const nextCrop = CROP_BY_ID[e.target.value];
                    const nextTotal = nextCrop ? getCropTotalDurationDays(nextCrop) : totalCropDays;
                    const syncedDay = Math.max(
                      1,
                      Math.round(((simState.growthProgress - 8) / 92) * nextTotal)
                    );
                    onUpdateSim({ cropId: e.target.value, simulatedDay: syncedDay });
                  }}
                  className="agrivision-light-select bg-[#F5F8F3] text-[#132217] border border-[#C6D5C2] rounded-lg px-2.5 py-1.5 text-xs font-semibold focus:outline-none focus:border-[#267B33] max-w-[165px] cursor-pointer"
                >
                  {INDIAN_CROPS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.varietyName.split(' (')[0]} ({c.plantKind})
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Switch soil type in 3D simulator"
                  value={currentSoilChoice === 'unknown' ? 'loamy' : currentSoilChoice}
                  onChange={(e) =>
                    handleSwitchSoil(e.target.value as Exclude<UserSoilChoice, 'unknown'>)
                  }
                  className="agrivision-light-select bg-[#F5F8F3] text-[#1E6B2B] border border-[#C6D5C2] rounded-lg px-2.5 py-1.5 text-xs font-bold focus:outline-none focus:border-[#267B33] cursor-pointer"
                >
                  {COMPARABLE_SOILS.map((s) => (
                    <option key={s.soilChoice} value={s.soilChoice}>
                      {s.label}
                    </option>
                  ))}
                </select>

                {GROWTH_STAGES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      setAutoGrow(false);
                      setSimulatedDay(Math.max(1, Math.round(totalCropDays * st.ratio)));
                    }}
                    className={`px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      simState.growthStage === st.id
                        ? 'agrivision-btn-gradient text-white'
                        : 'bg-[#F5F8F3] border border-[#C6D5C2] text-[#1E3323] hover:border-[#267B33]'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              {/* Day-by-Day Stepper + Realistic Speed Controls + Separate Demo Fast */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAutoGrow(false);
                    setSimulatedDay(currentDay - 1);
                  }}
                  title="Previous day (-1d)"
                  className="p-1.5 rounded-lg bg-[#F5F8F3] text-[#132217] hover:bg-[#EAF2E6] border border-[#C6D5C2] cursor-pointer"
                  aria-label="Previous day"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>

                <div className="flex items-center gap-2 bg-[#F5F8F3] px-2.5 py-1 rounded-lg border border-[#C6D5C2]">
                  <span className="font-mono text-[11px] font-bold text-[#9A6B04] tabular-nums whitespace-nowrap">
                    Day {currentDay}/{totalCropDays}
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={totalCropDays}
                    value={currentDay}
                    onChange={(e) => {
                      setAutoGrow(false);
                      setSimulatedDay(Number(e.target.value));
                    }}
                    className="w-20 bhumi-slider-light"
                    aria-label="Simulated day slider"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setAutoGrow(false);
                    setSimulatedDay(currentDay + 1);
                  }}
                  title="Next day (+1d)"
                  className="p-1.5 rounded-lg bg-[#F5F8F3] text-[#132217] hover:bg-[#EAF2E6] border border-[#C6D5C2] cursor-pointer"
                  aria-label="Next day"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>

                {/* Speed Selectors */}
                <div className="flex items-center bg-[#F5F8F3] rounded-lg border border-[#C6D5C2] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSpeedMode('1d')}
                    className={`px-2 py-1 rounded cursor-pointer ${
                      speedMode === '1d' ? 'agrivision-btn-gradient text-white font-bold' : 'text-[#384F3C]'
                    }`}
                  >
                    1d/s
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpeedMode('3d')}
                    className={`px-2 py-1 rounded cursor-pointer ${
                      speedMode === '3d' ? 'agrivision-btn-gradient text-white font-bold' : 'text-[#384F3C]'
                    }`}
                  >
                    3d/s
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpeedMode('demo-fast')}
                    title="Fast demonstration preview speed"
                    className={`inline-flex items-center gap-0.5 px-2 py-1 rounded cursor-pointer ${
                      speedMode === 'demo-fast'
                        ? 'agrivision-sun-gradient text-[#132217] font-bold'
                        : 'text-[#9A6B04] font-semibold'
                    }`}
                  >
                    <FastForward className="w-3 h-3" />
                    Demo
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setAutoGrow((g) => !g)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                    autoGrow
                      ? 'agrivision-sun-gradient text-[#132217] border-[#C89614]'
                      : 'agrivision-btn-gradient text-white border-[#1E6B2B]'
                  }`}
                >
                  {autoGrow ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {autoGrow ? t.simulator.pause : t.simulator.play}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAutoGrow(false);
                    setPrevSoilChoice(null);
                    onResetSim();
                    handleCameraPreset('overview');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#F5F8F3] text-[#132217] hover:bg-[#EAF2E6] border border-[#C6D5C2] whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t.simulator.reset}
                </button>
              </div>
            </div>

            {/* Row 2: Camera Angles + Quick Stress Scenario Comparison Presets */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#DCE7D7]">
              <div className="flex flex-wrap items-center gap-1">
                <Camera className="w-3.5 h-3.5 text-[#1E6B2B] mr-1" />
                {CAMERA_VIEWS.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => handleCameraPreset(v.id)}
                    className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      cameraPreset === v.id
                        ? 'agrivision-btn-gradient text-white'
                        : 'bg-[#F5F8F3] text-[#384F3C] hover:text-[#132217] border border-[#C6D5C2]'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-[#4A614E] font-medium">Scenarios:</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSim({
                      moisture: 62,
                      rainfall: 28,
                      irrigation: 'Drip',
                      nutrientLevel: 'optimal',
                      fertilizerKgPerAcre: 25,
                      sunlightHours: 8,
                      temperatureC: Math.round((activeCrop.tempMinC + activeCrop.tempMaxC) / 2),
                    })
                  }
                  className="px-2 py-1 rounded bg-[#ECFDF5] border border-[#6EE7B7] text-[#065F46] font-semibold hover:bg-[#D1FAE5] whitespace-nowrap cursor-pointer"
                >
                  Healthy
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSim({
                      moisture: 14,
                      rainfall: 0,
                      temperatureC: 41,
                      sunlightHours: 11,
                      irrigation: 'Rainfed',
                    })
                  }
                  className="px-2 py-1 rounded bg-[#FFFBEB] border border-[#FCD34D] text-[#92400E] font-semibold hover:bg-[#FEF3C7] whitespace-nowrap cursor-pointer"
                >
                  Drought Stress
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSim({
                      moisture: 58,
                      rainfall: 24,
                      irrigation: 'Drip',
                      nutrientLevel: 'low',
                      fertilizerKgPerAcre: 0,
                    })
                  }
                  className="px-2 py-1 rounded bg-[#FEFCE8] border border-[#FDE047] text-[#854D0E] font-semibold hover:bg-[#FEF08A] whitespace-nowrap cursor-pointer"
                >
                  Low Nutrients
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSim({
                      moisture: 92,
                      rainfall: 88,
                      temperatureC: 24,
                      sunlightHours: 3.5,
                      irrigation: 'Flood',
                    })
                  }
                  className="px-2 py-1 rounded bg-[#EFF6FF] border border-[#93C5FD] text-[#1E40AF] font-semibold hover:bg-[#DBEAFE] whitespace-nowrap cursor-pointer"
                >
                  Heavy Rain
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSim({
                      moisture: 48,
                      rainfall: 10,
                      temperatureC: 9,
                      sunlightHours: 5,
                    })
                  }
                  className="px-2 py-1 rounded bg-[#ECFEFF] border border-[#67E8F9] text-[#155E75] font-semibold hover:bg-[#CFFAFE] whitespace-nowrap cursor-pointer"
                >
                  Cold Snap
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Section 1: Scenario Outcome, Model Yield Estimate & Practical Advice (Crisp White Cards) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 agrivision-white-card rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCE7D7] pb-3.5">
            <div>
              <div className="text-xs font-semibold text-[#4A614E]">
                Model-Generated Simulation Estimate (Not a Field Measurement)
              </div>
              <h2 className="font-display text-xl font-bold text-[#0D1B10] mt-0.5">
                {activeCrop.varietyName.split(' (')[0]} on {userSoilOpt.label}
              </h2>
            </div>

            <span
              className={`text-xs font-bold px-3 py-1.5 rounded-md border ${
                currentVisualSummary.tier === 'perfect'
                  ? 'bg-[#ECFDF5] border-[#6EE7B7] text-[#065F46]'
                  : currentVisualSummary.tier === 'can-grow'
                  ? 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]'
                  : 'bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]'
              }`}
            >
              {currentVisualSummary.verdictText}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-[#F2F8F1] border border-[#BBD9B5] text-[#132217] rounded-xl p-4">
              <div className="text-[11px] font-semibold text-[#1E6B2B]">Model Est. Yield Rate</div>
              <div className="font-mono text-2xl font-bold text-[#9A6B04] mt-1 tabular-nums">
                {liveYield.formattedPerUnit}
              </div>
              <div className="text-[11px] text-[#384F3C] mt-1 tabular-nums">
                Ideal benchmark: {liveYield.formattedOptimal}
              </div>
            </div>

            <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-4">
              <div className="text-[11px] text-[#4A614E] font-medium">Est. Total and Scenario Delta</div>
              <div className="font-mono text-2xl font-bold text-[#1E6B2B] mt-1 tabular-nums">
                {liveYield.formattedTotal}
              </div>
              <div className="text-[11px] text-[#384F3C] mt-1 tabular-nums">
                {yieldDeltaVsIdeal === 0
                  ? 'Matches healthy scenario'
                  : `${yieldDeltaVsIdeal > 0 ? '+' : ''}${yieldDeltaVsIdeal}% vs healthy scenario`}
              </div>
            </div>

            <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-4">
              <div className="text-[11px] text-[#4A614E] font-medium">Est. Watering and Cycle</div>
              <div className="text-sm font-bold text-[#0D1B10] mt-1">
                {currentSoilOutcome.wateringScheduleLabel}
              </div>
              <div className="text-[11px] text-[#384F3C] mt-1">
                {currentSoilOutcome.harvestShiftLabel}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-3">
              <div className="text-[11px] text-[#4A614E]">Leaf Colour</div>
              <div className="text-xs font-bold text-[#0D1B10] mt-0.5">
                {currentVisualSummary.colourText}
              </div>
            </div>
            <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-3">
              <div className="text-[11px] text-[#4A614E]">Canopy Size</div>
              <div className="text-xs font-bold text-[#0D1B10] mt-0.5">
                {currentVisualSummary.sizeText}
              </div>
            </div>
            <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-3">
              <div className="text-[11px] text-[#4A614E]">Leaf Texture</div>
              <div className="text-xs font-bold text-[#0D1B10] mt-0.5">
                {currentVisualSummary.textureText}
              </div>
            </div>
          </div>

          <div className="text-xs text-[#2B402F] bg-[#F5F8F3] rounded-xl p-3.5 border border-[#DCE7D7] space-y-1.5">
            <div>
              <strong className="text-[#9A6B04]">Main limiting factor (model): </strong>
              {liveYield.mainLimiter}.
            </div>
            {soilSwitchDiff ? (
              <ul className="space-y-1 pt-1">
                {soilSwitchDiff.changes.slice(0, 2).map((line, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <ArrowRight className="w-3.5 h-3.5 text-[#1E6B2B] shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div>{currentSoilOutcome.whatHappensInSoil}</div>
            )}
          </div>
        </div>

        {/* Practical Plot Actions */}
        <div className="lg:col-span-5 agrivision-white-card rounded-xl p-5 sm:p-6 space-y-3.5">
          <div className="border-b border-[#DCE7D7] pb-3 flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-[#0D1B10]">
              Practical Plot Care
            </h2>
            <button
              type="button"
              onClick={onOpenSetup}
              className="text-xs font-bold text-[#1E6B2B] hover:underline cursor-pointer"
            >
              My Farm Profile
            </button>
          </div>

          <div className="space-y-2.5 text-xs text-[#2B402F]">
            <div className="bg-[#F2F8F1] border border-[#CBE0C7] rounded-xl p-3.5">
              <div className="font-bold text-[#1E6B2B]">Recommended Soil and Bed Care</div>
              <p className="mt-1 leading-relaxed text-[#1E3323]">{currentSoilOutcome.soilFixAction}</p>
            </div>

            <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-3.5">
              <div className="font-bold text-[#0D1B10]">Estimated Water Requirement</div>
              <p className="mt-1 font-mono font-bold text-[#9A6B04] tabular-nums">
                {recommendations.waterEstimate.dailyLitersForFarm}
              </p>
              <p className="mt-0.5">{recommendations.waterEstimate.weeklySchedule}</p>
            </div>

            <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-3.5">
              <div className="font-bold text-[#0D1B10]">Key Action Steps</div>
              <ol className="mt-1.5 space-y-1">
                {recommendations.nextSteps.slice(0, 2).map((step, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="font-mono font-bold text-[#1E6B2B]">{i + 1}.</span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Quick Soil Comparison + Optional Advanced Controls */}
      <section className="agrivision-white-card rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE7D7] pb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0D1B10]">
              Compare Soils Live in 3D
            </h2>
            <p className="text-xs text-[#4A614E]">
              Click any soil type to see roots, plant vigor, and estimated yield update immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetSim}
            className="text-xs font-bold text-[#1E6B2B] hover:underline cursor-pointer"
          >
            Restore Initial Setup
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {soilOutcomes.map((item) => {
            const isSelected =
              (currentSoilChoice === 'unknown' ? 'loamy' : currentSoilChoice) === item.soilChoice;
            const itemVerdict = getSelectionVerdictFromScore(item.suitabilityPct);
            const itemYield = estimateCropYield({
              crop: activeCrop,
              soilChoice: item.soilChoice,
              irrigation: simState.irrigation,
              temperatureC: simState.temperatureC,
              moisturePct:
                item.soilChoice === currentSoilChoice
                  ? simState.moisture
                  : COMPARABLE_SOIL_BY_CHOICE[item.soilChoice]?.defaultMoisturePct,
              rainfallPct: simState.rainfall,
              sunlightHours: simState.sunlightHours,
              soilPh: COMPARABLE_SOIL_BY_CHOICE[item.soilChoice]?.typicalPh,
              nutrientLevel: simState.nutrientLevel,
              fertilizerKgPerAcre: simState.fertilizerKgPerAcre,
              annualRainfallMm: district.annualRainfallMm,
              landArea: farm.landArea,
              areaUnit: farm.areaUnit,
            });

            return (
              <button
                key={item.soilChoice}
                type="button"
                onClick={() => handleSwitchSoil(item.soilChoice as Exclude<UserSoilChoice, 'unknown'>)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                  isSelected
                    ? 'agrivision-btn-gradient text-white border-[#1E6B2B] shadow-sm'
                    : 'bg-[#F7FAF5] text-[#0D1B10] border-[#D2DFCE] hover:border-[#267B33]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold">{item.label.replace(' Soil', '')}</span>
                  <span
                    className={`text-[10px] font-bold ${
                      isSelected
                        ? 'text-[#F5C72E]'
                        : itemVerdict.tier === 'perfect'
                        ? 'text-[#1E6B2B]'
                        : itemVerdict.tier === 'can-grow'
                        ? 'text-[#B45309]'
                        : 'text-[#DC2626]'
                    }`}
                  >
                    {itemVerdict.shortTag}
                  </span>
                </div>
                <div
                  className={`font-mono text-xs font-bold mt-1.5 tabular-nums ${
                    isSelected ? 'text-white' : 'text-[#9A6B04]'
                  }`}
                >
                  {itemYield.formattedPerUnit}
                </div>
                <div className={`text-[11px] mt-0.5 ${isSelected ? 'text-white/90' : 'text-[#4A614E]'}`}>
                  Roots ~{item.rootDepthCm} cm
                </div>
              </button>
            );
          })}
        </div>

        {/* Collapsible Advanced Environmental and Underground Controls */}
        <div className="pt-3 border-t border-[#DCE7D7]">
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            className="w-full flex items-center justify-between text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[#0D1B10]">
              <SlidersHorizontal className="w-4 h-4 text-[#1E6B2B]" />
              <span>
                Optional Advanced Controls (Moisture, Temperature, Rain, pH, Nutrients and Soil Layers)
              </span>
            </div>
            {advancedOpen ? (
              <ChevronUp className="w-4 h-4 text-[#4A614E]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#4A614E]" />
            )}
          </button>

          {advancedOpen && (
            <div className="mt-4 space-y-5 pt-4 border-t border-[#DCE7D7]">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-semibold text-[#1E3323]">Temperature</span>
                    <span className="font-mono tabular-nums text-[#9A6B04] font-bold">
                      {simState.temperatureC}°C
                    </span>
                  </div>
                  <input
                    type="range"
                    min={8}
                    max={45}
                    step={0.5}
                    value={simState.temperatureC}
                    onChange={(e) => onUpdateSim({ temperatureC: Number(e.target.value) })}
                    className="w-full bhumi-slider-light"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-semibold text-[#1E3323]">Soil Moisture</span>
                    <span className="font-mono tabular-nums text-[#1E6B2B] font-bold">
                      {simState.moisture}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    value={simState.moisture}
                    onChange={(e) => onUpdateSim({ moisture: Number(e.target.value) })}
                    className="w-full bhumi-slider-light"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-semibold text-[#1E3323]">Rainfall</span>
                    <span className="font-mono tabular-nums text-[#1E6B2B] font-bold">
                      {simState.rainfall}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={simState.rainfall}
                    onChange={(e) => onUpdateSim({ rainfall: Number(e.target.value) })}
                    className="w-full bhumi-slider-light"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-semibold text-[#1E3323]">Daily Sunlight</span>
                    <span className="font-mono tabular-nums text-[#9A6B04] font-bold">
                      {simState.sunlightHours} hrs
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={12}
                    step={0.5}
                    value={simState.sunlightHours}
                    onChange={(e) => onUpdateSim({ sunlightHours: Number(e.target.value) })}
                    className="w-full bhumi-slider-light"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E3323] mb-1.5">
                    Watering Method
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['Rainfed', 'Drip', 'Sprinkler', 'Flood'] as IrrigationMethod[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onUpdateSim({ irrigation: m })}
                        className={`py-1.5 rounded text-xs font-semibold cursor-pointer ${
                          simState.irrigation === m
                            ? 'agrivision-btn-gradient text-white'
                            : 'bg-[#F5F8F3] border border-[#C6D5C2] text-[#1E3323]'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E3323] mb-1.5">
                    Land Area
                  </label>
                  <div className="flex items-stretch gap-1.5">
                    <input
                      type="number"
                      min={0.1}
                      step={0.5}
                      value={farm.landArea}
                      onChange={(e) =>
                        onUpdateFarm({ landArea: Math.max(0.1, Number(e.target.value) || 0.5) })
                      }
                      className="w-20 px-2.5 py-1.5 bg-white border border-[#C6D5C2] rounded text-xs font-mono font-semibold text-[#0D1B10]"
                    />
                    {(['acres', 'hectares'] as AreaUnit[]).map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => onUpdateFarm({ areaUnit: u })}
                        className={`flex-1 py-1.5 rounded text-xs font-semibold capitalize cursor-pointer ${
                          farm.areaUnit === u
                            ? 'agrivision-btn-gradient text-white'
                            : 'bg-[#F5F8F3] border border-[#C6D5C2] text-[#1E3323]'
                        }`}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E3323] mb-1.5">
                    Nutrient Level
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['low', 'optimal', 'rich'] as NutrientLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => onUpdateSim({ nutrientLevel: lvl })}
                        className={`py-1.5 rounded text-xs font-semibold capitalize cursor-pointer ${
                          simState.nutrientLevel === lvl
                            ? 'agrivision-btn-gradient text-white'
                            : 'bg-[#F5F8F3] border border-[#C6D5C2] text-[#1E3323]'
                        }`}
                      >
                        {lvl === 'optimal' ? 'Balanced' : lvl}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="font-semibold text-[#1E3323]">Soil pH</span>
                    <span className="font-mono tabular-nums text-[#9A6B04] font-bold">
                      pH {simState.soilPh.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4.5}
                    max={9.0}
                    step={0.1}
                    value={simState.soilPh}
                    onChange={(e) => onUpdateSim({ soilPh: Number(e.target.value) })}
                    className="w-full bhumi-slider-light"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-[#DCE7D7] flex flex-wrap items-center justify-between gap-4">
                <div className="flex-1 min-w-[220px] max-w-sm">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-semibold text-[#1E3323]">Separate Underground Soil Layers</span>
                    <span className="font-mono tabular-nums font-bold text-[#1E6B2B]">
                      {Math.round(simState.explodedAmount * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(simState.explodedAmount * 100)}
                    onChange={(e) => onUpdateSim({ explodedAmount: Number(e.target.value) / 100 })}
                    className="w-full bhumi-slider-light"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateSim({ showRoots: !simState.showRoots })}
                    className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                      simState.showRoots
                        ? 'agrivision-btn-gradient text-white'
                        : 'bg-[#F5F8F3] border border-[#C6D5C2] text-[#1E3323]'
                    }`}
                  >
                    Roots: {simState.showRoots ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSim({ showWaterFlow: !simState.showWaterFlow })}
                    className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                      simState.showWaterFlow
                        ? 'agrivision-btn-gradient text-white'
                        : 'bg-[#F5F8F3] border border-[#C6D5C2] text-[#1E3323]'
                    }`}
                  >
                    Water Flow: {simState.showWaterFlow ? 'On' : 'Off'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSim({ showNutrients: !simState.showNutrients })}
                    className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                      simState.showNutrients
                        ? 'agrivision-btn-gradient text-white'
                        : 'bg-[#F5F8F3] border border-[#C6D5C2] text-[#1E3323]'
                    }`}
                  >
                    Nutrients: {simState.showNutrients ? 'On' : 'Off'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Optional Collapsible 30-Day Water Model & Virtual Land Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => setWaterChartOpen((v) => !v)}
          className="agrivision-white-interactive-card flex items-center justify-between rounded-xl px-5 py-4 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <Droplets className="w-5 h-5 text-[#1E6B2B] shrink-0" />
            <div>
              <div className="text-sm font-bold text-[#0D1B10]">
                Optional: 30-Day Water and Drip Estimate
              </div>
              <div className="text-xs text-[#4A614E]">
                Model comparison of soil moisture and water saved
              </div>
            </div>
          </div>
          {waterChartOpen ? (
            <ChevronUp className="w-4 h-4 text-[#4A614E]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#4A614E]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setPlotGridOpen((v) => !v)}
          className="agrivision-white-interactive-card flex items-center justify-between rounded-xl px-5 py-4 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <Grid className="w-5 h-5 text-[#9A6B04] shrink-0" />
            <div>
              <div className="text-sm font-bold text-[#0D1B10]">
                Optional: Mix Crops on 3D Field Grid
              </div>
              <div className="text-xs text-[#4A614E]">
                Place multiple crops/trees in the 4×4 virtual layout
              </div>
            </div>
          </div>
          {plotGridOpen ? (
            <ChevronUp className="w-4 h-4 text-[#4A614E]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#4A614E]" />
          )}
        </button>
      </div>

      {waterChartOpen && sim30Day && (
        <div className="agrivision-white-card rounded-xl p-5 space-y-4">
          <div className="text-[11px] font-semibold text-[#4A614E]">
            Model-Generated 30-Day Estimate (Simplified Moisture Balance)
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-3">
              <div className="text-[#4A614E]">30-Day Water ({simState.irrigation})</div>
              <div className="font-mono text-base font-bold text-[#0D1B10] mt-0.5 tabular-nums">
                {simState.irrigation === 'Rainfed' ? '0 L (Rain)' : `${sim30Day.totalWaterLiters.toLocaleString()} L`}
              </div>
            </div>
            <div className="bg-[#F2F8F1] border border-[#CBE0C7] rounded-xl p-3">
              <div className="text-[#4A614E]">With Drip</div>
              <div className="font-mono text-base font-bold text-[#1E6B2B] mt-0.5 tabular-nums">
                {sim30Day.dripWaterLiters.toLocaleString()} L
              </div>
            </div>
            <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-3">
              <div className="text-[#4A614E]">Est. Stress Days</div>
              <div className="font-mono text-base font-bold text-[#9A6B04] mt-0.5 tabular-nums">
                {sim30Day.stressDays}d vs {sim30Day.dripStressDays}d (Drip)
              </div>
            </div>
            <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-3">
              <div className="text-[#4A614E]">Est. 30-Day Growth</div>
              <div className="font-mono text-base font-bold text-[#0D1B10] mt-0.5 tabular-nums">
                {sim30Day.projectedBiomassPct}% ({sim30Day.dripBiomassPct}% Drip)
              </div>
            </div>
          </div>

          <div className="h-[220px] w-full bg-[#FAFDF9] border border-[#DCE7D7] rounded-xl p-3">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={sim30Day.dailySeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#DCE7D7" />
                <XAxis dataKey="dayLabel" tick={{ fontSize: 11, fill: '#384F3C' }} interval={4} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#384F3C' }} unit="%" />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#C6D5C2',
                    color: '#0D1B10',
                    borderRadius: '8px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', color: '#0D1B10' }} />
                <Area
                  type="monotone"
                  dataKey="moisturePct"
                  name={`Moisture (${simState.irrigation}) %`}
                  stroke="#C89614"
                  fill="#F5C72E"
                  fillOpacity={0.22}
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="dripMoisturePct"
                  name="Moisture (Drip) %"
                  stroke="#1E6B2B"
                  fill="#5EAD34"
                  fillOpacity={0.25}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="text-xs text-[#2B402F]">{sim30Day.takeaway}</div>
        </div>
      )}

      {plotGridOpen && (
        <div className="agrivision-white-card rounded-xl p-5">
          <VirtualLandGrid
            primaryCropId={farm.primaryCropId}
            placedZones={simState.placedZones}
            landAreaLabel={`${farm.landArea} ${farm.areaUnit}`}
            soilLabel={userSoilOpt.label}
            onChangePlacedZones={onUpdatePlacedZones}
            compact
          />
        </div>
      )}
    </div>
  );
};
