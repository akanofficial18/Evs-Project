export type NavSectionId =
  | 'home'
  | 'my-farm'
  | 'simulator'
  | 'crop-health'
  | 'assistant';

export type AppLanguage = 'en' | 'hi' | 'mr';

export type SoilId =
  | 'alluvial'
  | 'black'
  | 'red'
  | 'laterite'
  | 'desert'
  | 'mountain';

export type UserSoilChoice =
  | 'black'
  | 'red'
  | 'sandy'
  | 'clay'
  | 'loamy'
  | 'alluvial'
  | 'unknown';

export type AreaUnit = 'acres' | 'hectares';

export type PlantKind = 'Crop' | 'Vegetable' | 'Tree';

export type Season = 'Kharif' | 'Rabi' | 'Zaid';

export type IrrigationMethod = 'Rainfed' | 'Drip' | 'Sprinkler' | 'Flood';

export type CropCategory =
  | 'Rice'
  | 'Wheat'
  | 'Millets'
  | 'Pulses'
  | 'Oilseeds'
  | 'Cash Crops'
  | 'Vegetables'
  | 'Trees'
  | 'Other Crops';

export type GrowthStage = 'seed' | 'vegetative' | 'flowering' | 'mature';

export type NutrientLevel = 'low' | 'optimal' | 'rich';

export type CropMorphology =
  | 'paddy'
  | 'wheat'
  | 'millet'
  | 'ragi'
  | 'sorghum'
  | 'bush_pulse'
  | 'tall_pulse'
  | 'groundnut'
  | 'mustard'
  | 'soybean'
  | 'cotton'
  | 'sugarcane'
  | 'maize'
  | 'potato'
  | 'turmeric'
  | 'tomato'
  | 'brinjal'
  | 'onion'
  | 'tree_mango'
  | 'tree_coconut'
  | 'tree_neem'
  | 'tree_moringa';

export type FieldPrepPreset =
  | 'paddy_basin'
  | 'dense_drilled'
  | 'wide_furrows'
  | 'trellis_rows'
  | 'mound_tuber'
  | 'flat_veg_bed'
  | 'orchard_basins';

export interface SoilHorizon {
  id: 'topsoil' | 'subsoil' | 'weathered' | 'bedrock';
  name: string;
  horizonCode: string;
  depthCm: string;
  thicknessRatio: number;
  colorHex: string;
  secondaryHex: string;
  texture: string;
  moistureCapacity: string;
  rootDensity: string;
  mineralNotes: string;
  characteristics: string[];
}

export interface SoilProfile {
  id: SoilId;
  name: string;
  localName: string;
  scientificOrder: string;
  description: string;
  majorRegions: string[];
  texture: string;
  waterRetention: 'Very High' | 'High' | 'Moderate' | 'Low' | 'Very Low';
  waterRetentionScore: number; // 0-100
  drainage: string;
  drainageScore: number; // 0-100
  phMin: number;
  phMax: number;
  typicalPh: number;
  npk: {
    nitrogen: 'Low' | 'Low-Medium' | 'Medium' | 'High';
    phosphorus: 'Low' | 'Low-Medium' | 'Medium' | 'High';
    potassium: 'Low' | 'Medium' | 'High' | 'Very High';
    nScore: number; // 0-100 illustrative index
    pScore: number;
    kScore: number;
  };
  organicCarbonPercent: string;
  organicCarbonValue: number;
  suitableCrops: string[];
  advantages: string[];
  limitations: string[];
  mapColor: string;
  horizons: SoilHorizon[];
  dataProvenanceNote: string;
}

export interface UserSoilOption {
  id: UserSoilChoice;
  label: string;
  shortDesc: string;
  mappedSoilId: SoilId;
  isUnknown?: boolean;
  quickCheckTip: string;
}

export interface SoilTestReport {
  fileName: string;
  uploadedAt: string;
  ph?: number;
  nitrogenStatus?: 'Low' | 'Medium' | 'High';
  phosphorusStatus?: 'Low' | 'Medium' | 'High';
  potassiumStatus?: 'Low' | 'Medium' | 'High';
  organicCarbonPct?: number;
  notes?: string;
}

export interface PlacedPlotItem {
  zoneIndex: number; // 0 to 15 (4x4 virtual farm plot grid)
  cropId: string;
}

export interface FarmProfile {
  isConfigured: boolean;
  locationQuery: string;
  resolvedLocationName: string;
  lat: number;
  lng: number;
  matchedDistrictId: string;
  landArea: number;
  areaUnit: AreaUnit;
  soilChoice: UserSoilChoice;
  primaryCropId: string;
  soilTestReport: SoilTestReport | null;
  placedZones: PlacedPlotItem[]; // Custom drag-and-drop crops/trees on virtual land
  weatherPreset?: 'local' | 'ideal' | 'hot-dry' | 'cold-snap' | 'heavy-rain' | 'custom';
  customWeather?: {
    temperatureC: number;
    rainfallPct: number;
    moisturePct: number;
    sunlightHours: number;
  };
  irrigation?: IrrigationMethod;
  soilPh?: number;
  nutrientLevel?: NutrientLevel;
  fertilizerKgPerAcre?: number;
  sowingDate?: string; // ISO YYYY-MM-DD (optional)
  customVarietyNote?: string;
}

export interface CropVariety {
  id: string;
  cropName: string;
  varietyName: string;
  plantKind: PlantKind;
  category: CropCategory;
  suitableSoils: SoilId[];
  idealPhMin: number;
  idealPhMax: number;
  tempMinC: number;
  tempMaxC: number;
  waterReqMmMin: number;
  waterReqMmMax: number;
  waterDemandLevel: 'Low' | 'Moderate' | 'High' | 'Very High';
  seasons: Season[];
  durationDaysMin: number;
  durationDaysMax: number;
  spacingLabel: string;
  plantsPerAcreApprox: string;
  beginnerTip: string;
  nutrients: {
    nitrogen: 'Low' | 'Moderate' | 'High';
    phosphorus: 'Low' | 'Moderate' | 'High';
    potassium: 'Low' | 'Moderate' | 'High';
    summary: string;
  };
  suitableRegions: string[];
  environmentalAdvantages: string[];
  morphology: CropMorphology;
  fieldPrep: FieldPrepPreset;
  soilNitrogenFixer?: boolean;
  droughtTolerance: 'Low' | 'Moderate' | 'High';
  waterloggingTolerance: 'Low' | 'Moderate' | 'High';
  dataNote: string;
}

export interface DistrictData {
  id: string;
  name: string;
  stateId: string;
  lat: number;
  lng: number;
  mapX: number;
  mapY: number;
  dominantSoil: SoilId;
  secondarySoil: SoilId;
  annualRainfallMm: number;
  avgTempC: number;
  avgHumidityPct: number;
  soilMoistureBaseline: number; // 0-100
  groundwaterStatus: 'Safe' | 'Semi-Critical' | 'Critical' | 'Over-Exploited';
  agroClimaticZone: string;
  notableCrops: string[];
  monthlyRainfall: { month: string; mm: number; tempC: number }[];
}

export interface StateData {
  id: string;
  name: string;
  code: string;
  capital: string;
  primarySoil: SoilId;
  agroSummary: string;
  districts: DistrictData[];
}

export interface WeatherSnapshot {
  source: 'live-open-meteo' | 'illustrative-baseline' | 'unavailable';
  sourceLabel: string;
  locationLabel: string;
  lat: number;
  lng: number;
  temperatureC: number;
  humidityPct: number;
  rainfallMm: number;
  windKph: number | null;
  condition: string;
  weatherCode: number;
  fetchedAt: string;
  forecast: {
    date: string;
    dayLabel: string;
    tempMaxC: number;
    tempMinC: number;
    rainMm: number;
    condition: string;
  }[];
}

export interface CompatibilityFactor {
  key: string;
  label: string;
  weight: number;
  rawScore: number;
  weightedPoints: number;
  status: 'Optimal' | 'Acceptable' | 'Caution' | 'Mismatch';
  detail: string;
}

export interface CompatibilityResult {
  score: number;
  category: 'Highly Suitable' | 'Moderately Suitable' | 'Marginally Suitable' | 'Not Recommended';
  factors: CompatibilityFactor[];
  reasons: string[];
  problems: string[];
  soilImprovements: string[];
  irrigationRecommendation: string;
  alternatives: {
    crop: CropVariety;
    score: number;
    reason: string;
  }[];
  methodologyNote: string;
}

export interface SimulatorState {
  soilId: SoilId;
  soilChoice: UserSoilChoice;
  cropId: string;
  moisture: number; // 0-100 (%)
  rainfall: number; // 0-100 (%)
  sunlightHours: number; // 2-12 hrs/day
  soilPh: number; // 4.5-9.0
  fertilizerKgPerAcre: number; // 0-120 kg/acre
  irrigation: IrrigationMethod;
  growthStage: GrowthStage;
  growthProgress: number; // 0-100 continuous growth timeline
  simulatedDay: number; // realistic simulated day counter
  nutrientLevel: NutrientLevel;
  temperatureC: number;
  explodedAmount: number; // 0-1
  showRoots: boolean;
  showNutrients: boolean;
  showWaterFlow: boolean;
  selectedLayerId: SoilHorizon['id'] | null;
  placedZones: PlacedPlotItem[];
}

export interface EnvironmentalMetrics {
  sustainabilityScore: number;
  erosionRisk: { level: 'Low' | 'Moderate' | 'High'; score: number; reason: string };
  waterConsumption: { level: 'Low' | 'Moderate' | 'High'; litersPerKgIndex: number; reason: string };
  groundwaterDependency: { level: 'Low' | 'Moderate' | 'High'; score: number; reason: string };
  soilFertility: { level: 'Strong' | 'Balanced' | 'Depleting'; score: number; reason: string };
  fertilizerDemand: { level: 'Low' | 'Moderate' | 'High'; score: number; reason: string };
  cropDiversityPotential: { level: 'High' | 'Moderate' | 'Low'; score: number; reason: string };
  degradationRisk: { level: 'Low' | 'Moderate' | 'High'; score: number; reason: string };
  comparisonSeries: {
    metric: string;
    conventional: number;
    sustainable: number;
  }[];
  recommendations: {
    title: string;
    category: string;
    impact: string;
    action: string;
  }[];
  assumptions: string[];
}

export interface FarmingRecommendations {
  suitabilitySummary: string;
  cropNeeds: string;
  soilImprovement: {
    needed: boolean;
    summary: string;
    actions: string[];
  };
  waterEstimate: {
    dailyLitersForFarm: string;
    weeklySchedule: string;
    methodTip: string;
  };
  fertilizerGuidance: {
    isEstimatedOnly: boolean;
    summary: string;
    whatToTest: string[];
  };
  nextSteps: string[];
  dataProvenance: {
    measured: string[];
    userSelected: string[];
    estimated: string[];
    missing: string[];
  };
}

export interface SoilComparisonOutcome {
  soilChoice: UserSoilChoice;
  label: string;
  mappedSoilId: SoilId;
  suitabilityPct: number;
  verdict: 'Best Fit' | 'Good' | 'Needs Care' | 'High Risk';
  expectedYieldPct: number;
  rootDepthCm: number;
  wateringIntervalDays: number;
  wateringScheduleLabel: string;
  extraWaterPctVsIdeal: number;
  harvestDaysEstimate: number;
  harvestShiftLabel: string;
  drainageBehavior: string;
  mainRisk: string;
  whatHappensInSoil: string;
  soilFixAction: string;
}

export interface SoilSwitchDiff {
  fromLabel: string;
  toLabel: string;
  yieldDeltaPct: number;
  rootDepthDeltaCm: number;
  wateringChangeLabel: string;
  harvestShiftLabel: string;
  changes: string[];
  actionTip: string;
}

export interface DailySimPoint {
  day: number;
  dayLabel: string;
  moisturePct: number;
  dripMoisturePct: number;
  growthPct: number;
  dripGrowthPct: number;
  rainMm: number;
}

export interface SeasonSimResult {
  dailySeries: DailySimPoint[];
  totalWaterLiters: number;
  dripWaterLiters: number;
  waterSavedPct: number;
  irrigationEvents: number;
  stressDays: number;
  dripStressDays: number;
  projectedBiomassPct: number;
  dripBiomassPct: number;
  takeaway: string;
}

export interface SoilCropFieldResponse {
  suitabilityPct: number;
  verdict: 'Best Fit' | 'Good' | 'Needs Care' | 'High Risk';
  standSurvivalRatio: number; // 0.35..1.0 fraction of plants that survive & grow
  canopyHeightFactor: number; // 0.44..1.16 vertical & bush vigor scale
  yieldFruitFactor: number;   // 0.18..1.22 grain/fruit/tuber fill scale
  rootDepthFactor: number;    // 0.45..1.16 underground root penetration scale
  soilDroughtBias: number;    // 0..0.78 inherent drying stress in porous soil
  soilNutrientBias: number;   // 0..0.72 leaching / pH nutrient lockup yellowing
  soilWaterlogBias: number;   // 0..0.72 root hypoxia yellowing & sag in heavy soil
  defaultMoisturePct: number; // natural equilibrium moisture for this soil texture
  summaryLabel: string;       // short plain-language label for simulator HUD
}

export type CropSelectionTier = 'perfect' | 'can-grow' | 'not-good';

export interface CropVisualSummary {
  tier: CropSelectionTier;
  verdictText:
    | 'Perfect for this type'
    | 'Can grow, but not a good selection'
    | 'Not good selection for this crop';
  shortTag: 'Perfect' | 'Can grow' | 'Not good';
  colourText: string;
  sizeText: string;
  textureText: string;
  weatherSizeFactor: number;
  weatherFruitFactor: number;
  coldStress: number;
  heatStress: number;
  droughtStress: number;
  nutrientStress: number;
  waterlogStress: number;
  wetnessFactor: number;
  vigorFactor: number;
}

export interface CropYieldEstimate {
  unitName: 'qtl' | 'tons' | 'nuts';
  optimalPerAcre: number;
  estimatedPerAcre: number;
  estimatedPerUnit: number;
  optimalPerUnit: number;
  unitSuffix: string;
  totalYield: number;
  yieldPercentOfOptimal: number;
  formattedPerUnit: string;
  formattedTotal: string;
  formattedOptimal: string;
  mainLimiter: string;
}

export type CropTaskPhase =
  | 'land_preparation'
  | 'sowing'
  | 'germination'
  | 'irrigation'
  | 'fertilizer'
  | 'weeding'
  | 'pest_inspection'
  | 'flowering'
  | 'fruit_grain'
  | 'harvesting'
  | 'personal';

export interface CropTaskItem {
  id: string;
  phase: CropTaskPhase;
  title: string;
  description: string;
  scheduledDate: string; // YYYY-MM-DD
  dayOffset: number;
  isEstimatedDate: boolean;
  completed: boolean;
  isCustom: boolean;
  bucket: 'overdue' | 'today' | 'upcoming' | 'completed';
  priority: 'high' | 'normal';
}

export interface CropTaskOverrides {
  completedIds: string[];
  rescheduledDates: Record<string, string>; // taskId -> YYYY-MM-DD
  customTasks: {
    id: string;
    title: string;
    description: string;
    scheduledDate: string;
    completed: boolean;
  }[];
}

export interface CropHealthAnalysis {
  imageClear: boolean;
  clarityNote: string;
  possibleCondition: string;
  conditionCategory: string;
  confidenceLevel: string;
  visibleSymptoms: string[];
  possibleCauses: string[];
  preventiveMeasures: string[];
  treatmentCategories: string[];
  whenToConsultExpert: string;
  analyzedCrop: string;
  analyzedAt: string;
  disclaimer: string;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

export interface PersistedAppState {
  version: 1;
  language: AppLanguage;
  farm: FarmProfile;
  simState: SimulatorState;
  taskOverrides: CropTaskOverrides;
  latestCropHealth: CropHealthAnalysis | null;
  assistantMessages: AssistantMessage[];
  updatedAt: string;
}
