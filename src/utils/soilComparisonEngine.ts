import { SOIL_BY_ID } from '../data/soils';
import {
  AreaUnit,
  CropSelectionTier,
  CropVariety,
  CropVisualSummary,
  CropYieldEstimate,
  DailySimPoint,
  DistrictData,
  IrrigationMethod,
  NutrientLevel,
  SeasonSimResult,
  SoilComparisonOutcome,
  SoilCropFieldResponse,
  SoilId,
  SoilSwitchDiff,
  UserSoilChoice,
  WeatherSnapshot,
} from '../types/bhumi';
import { convertAreaToAcres } from './recommendationEngine';

export const COMPARABLE_SOILS: {
  soilChoice: Exclude<UserSoilChoice, 'unknown'>;
  label: string;
  mappedSoilId: SoilId;
  waterHoldingFactor: number; // 0.35 (sandy) -> 1.15 (black) -> 1.25 (clay)
  drainageSpeed: number; // 0.25 (clay) -> 1.9 (sandy)
  aerationScore: number; // 0-100 (clay low, loamy/red high)
  soilCrackingDryPct: number;
  waterloggingThresholdPct: number;
  typicalPh: number;
  defaultMoisturePct: number;
  densityConstraintForTubers: number; // 0 = loose ideal, 1 = hard sticky clay restriction
}[] = [
  {
    soilChoice: 'black',
    label: 'Black Soil',
    mappedSoilId: 'black',
    waterHoldingFactor: 1.16,
    drainageSpeed: 0.42,
    aerationScore: 58,
    soilCrackingDryPct: 35,
    waterloggingThresholdPct: 76,
    typicalPh: 7.9,
    defaultMoisturePct: 66,
    densityConstraintForTubers: 0.65,
  },
  {
    soilChoice: 'red',
    label: 'Red Soil',
    mappedSoilId: 'red',
    waterHoldingFactor: 0.68,
    drainageSpeed: 1.28,
    aerationScore: 88,
    soilCrackingDryPct: 0,
    waterloggingThresholdPct: 90,
    typicalPh: 6.3,
    defaultMoisturePct: 46,
    densityConstraintForTubers: 0.15,
  },
  {
    soilChoice: 'sandy',
    label: 'Sandy Soil',
    mappedSoilId: 'desert',
    waterHoldingFactor: 0.36,
    drainageSpeed: 1.85,
    aerationScore: 95,
    soilCrackingDryPct: 0,
    waterloggingThresholdPct: 96,
    typicalPh: 8.2,
    defaultMoisturePct: 28,
    densityConstraintForTubers: 0.08,
  },
  {
    soilChoice: 'clay',
    label: 'Clay Soil',
    mappedSoilId: 'black',
    waterHoldingFactor: 1.24,
    drainageSpeed: 0.26,
    aerationScore: 36,
    soilCrackingDryPct: 38,
    waterloggingThresholdPct: 70,
    typicalPh: 7.6,
    defaultMoisturePct: 74,
    densityConstraintForTubers: 0.85,
  },
  {
    soilChoice: 'loamy',
    label: 'Loamy Soil',
    mappedSoilId: 'alluvial',
    waterHoldingFactor: 0.96,
    drainageSpeed: 0.95,
    aerationScore: 92,
    soilCrackingDryPct: 0,
    waterloggingThresholdPct: 86,
    typicalPh: 6.9,
    defaultMoisturePct: 58,
    densityConstraintForTubers: 0.05,
  },
  {
    soilChoice: 'alluvial',
    label: 'Alluvial Soil',
    mappedSoilId: 'alluvial',
    waterHoldingFactor: 0.92,
    drainageSpeed: 0.88,
    aerationScore: 84,
    soilCrackingDryPct: 0,
    waterloggingThresholdPct: 84,
    typicalPh: 7.3,
    defaultMoisturePct: 60,
    densityConstraintForTubers: 0.12,
  },
];

export const COMPARABLE_SOIL_BY_CHOICE = Object.fromEntries(
  COMPARABLE_SOILS.map((s) => [s.soilChoice, s])
);

const UNDERGROUND_OR_POD_CROPS = new Set(['potato', 'turmeric', 'onion', 'groundnut']);

function scoreCropSoilSuitability(
  crop: CropVariety,
  soilSpec: (typeof COMPARABLE_SOILS)[number],
  irrigation: IrrigationMethod,
  annualRainfallMm: number
): number {
  const isUnderground = UNDERGROUND_OR_POD_CROPS.has(crop.morphology);
  const isPaddy = crop.category === 'Rice';

  const directMatch =
    crop.suitableSoils.includes(soilSpec.mappedSoilId) ||
    (soilSpec.soilChoice === 'loamy' && !isPaddy);

  let score = directMatch ? 86 : 58;

  // 1. Clay / Black soil physical effects
  if (soilSpec.soilChoice === 'clay' || soilSpec.soilChoice === 'black') {
    if (isUnderground) {
      score -= soilSpec.soilChoice === 'clay' ? 32 : 16;
    }
    if (crop.waterloggingTolerance === 'Low' && (irrigation === 'Flood' || annualRainfallMm > 1050)) {
      score -= soilSpec.soilChoice === 'clay' ? 20 : 10;
    }
    if (crop.waterloggingTolerance === 'Low' && soilSpec.soilChoice === 'clay') {
      score -= 10; // low aeration restricts oxygen for sensitive roots
    }
    if (crop.id === 'cash-cotton' || crop.id === 'millet-jowar' || crop.id === 'pulse-chana' || crop.id === 'pulse-tur') {
      score += soilSpec.soilChoice === 'black' ? 10 : 0;
    }
    if (isPaddy) {
      score += 8;
    }
  }

  // 2. Sandy soil physical effects
  if (soilSpec.soilChoice === 'sandy') {
    if (crop.waterDemandLevel === 'Very High' || crop.waterDemandLevel === 'High') {
      score -= 36;
    } else if (crop.waterDemandLevel === 'Moderate' && crop.droughtTolerance === 'Low') {
      score -= 22;
    } else if (crop.droughtTolerance === 'High' && crop.waterDemandLevel === 'Low') {
      score += 18;
    }
    if (crop.morphology === 'groundnut') {
      score += 14;
    }
    if (irrigation === 'Drip') {
      score += 8;
    }
  }

  // 3. Red soil physical effects
  if (soilSpec.soilChoice === 'red') {
    if (crop.morphology === 'groundnut' || crop.morphology === 'ragi' || crop.morphology === 'tomato') {
      score += 10;
    }
    if (isPaddy && annualRainfallMm < 900) {
      score -= 14;
    }
  }

  // 4. Loamy & Alluvial soil physical effects
  if (soilSpec.soilChoice === 'loamy' || soilSpec.soilChoice === 'alluvial') {
    score += 8;
    if (isUnderground) score += 8;
  }

  // 5. pH distance penalty
  if (soilSpec.typicalPh < crop.idealPhMin) {
    score -= Math.round((crop.idealPhMin - soilSpec.typicalPh) * 18);
  } else if (soilSpec.typicalPh > crop.idealPhMax) {
    score -= Math.round((soilSpec.typicalPh - crop.idealPhMax) * 16);
  }

  return Math.max(24, Math.min(97, Math.round(score)));
}

/**
 * Computes dramatic, agronomically calibrated 3D field growth & survival response
 * so switching soils for the same crop visibly alters stand density, plant height,
 * fruit/tuber yield, root penetration, and physiological stress coloring.
 */
export function computeSoilCropFieldResponse(
  crop: CropVariety,
  soilChoice: UserSoilChoice,
  irrigation: IrrigationMethod,
  annualRainfallMm = 950
): SoilCropFieldResponse {
  const resolved = soilChoice === 'unknown' ? 'loamy' : soilChoice;
  const soilSpec = COMPARABLE_SOIL_BY_CHOICE[resolved] ?? COMPARABLE_SOIL_BY_CHOICE['loamy'];
  const suitabilityPct = scoreCropSoilSuitability(crop, soilSpec, irrigation, annualRainfallMm);

  const isUnderground = UNDERGROUND_OR_POD_CROPS.has(crop.morphology);
  const isPaddy = crop.category === 'Rice';

  const verdict: SoilCropFieldResponse['verdict'] =
    suitabilityPct >= 82
      ? 'Best Fit'
      : suitabilityPct >= 66
      ? 'Good'
      : suitabilityPct >= 48
      ? 'Needs Care'
      : 'High Risk';

  // Normalized 0..1 performance curve across [24..97]
  const norm = Math.max(0, Math.min(1, (suitabilityPct - 24) / 73));

  let standSurvivalRatio = 1.0;
  let canopyHeightFactor = 1.0;
  let yieldFruitFactor = 1.0;

  if (verdict === 'Best Fit') {
    standSurvivalRatio = 1.0;
    canopyHeightFactor = 1.06 + (suitabilityPct - 82) * 0.007; // 1.06..1.16
    yieldFruitFactor = 1.1 + (suitabilityPct - 82) * 0.008;   // 1.10..1.22
  } else if (verdict === 'Good') {
    const t = (suitabilityPct - 66) / 16;
    standSurvivalRatio = 0.88 + t * 0.1; // 0.88..0.98
    canopyHeightFactor = 0.88 + t * 0.14; // 0.88..1.02
    yieldFruitFactor = 0.82 + t * 0.20;   // 0.82..1.02
  } else if (verdict === 'Needs Care') {
    const t = (suitabilityPct - 48) / 18;
    standSurvivalRatio = 0.64 + t * 0.18; // 0.64..0.82 (visible bare gaps)
    canopyHeightFactor = 0.62 + t * 0.18; // 0.62..0.80 (visibly shorter)
    yieldFruitFactor = 0.44 + t * 0.24;   // 0.44..0.68 (smaller pods/ears/fruits)
  } else {
    // High Risk: severe germination/establishment failure, stunted stems, barren heads/tubers
    const t = Math.max(0, (suitabilityPct - 24) / 24);
    standSurvivalRatio = 0.36 + t * 0.18; // 0.36..0.54 (roughly half the plot fails!)
    canopyHeightFactor = 0.42 + t * 0.14; // 0.42..0.56 (half-height stunted crop)
    yieldFruitFactor = 0.18 + t * 0.14;   // 0.18..0.32 (tiny/missing yield)
  }

  // Root depth scaling
  let rootDepthFactor = 0.65 + norm * 0.48;
  if (soilSpec.soilChoice === 'clay') {
    rootDepthFactor = isPaddy ? 0.96 : isUnderground ? 0.48 : 0.64;
  } else if (soilSpec.soilChoice === 'black') {
    rootDepthFactor = isUnderground ? 0.78 : crop.droughtTolerance === 'High' ? 1.08 : 1.02;
  } else if (soilSpec.soilChoice === 'sandy') {
    rootDepthFactor = crop.droughtTolerance === 'High' ? 1.12 : 0.72;
  } else if (soilSpec.soilChoice === 'red') {
    rootDepthFactor = crop.morphology === 'groundnut' || crop.morphology === 'ragi' ? 1.06 : 0.92;
  } else {
    rootDepthFactor = 1.08;
  }

  // Inherent soil-induced stress biases feeding the GPU shader & diagnostics
  let soilDroughtBias = 0;
  let soilNutrientBias = 0;
  let soilWaterlogBias = 0;

  if (soilSpec.soilChoice === 'sandy') {
    if (crop.waterDemandLevel === 'Very High' || crop.waterDemandLevel === 'High') {
      soilDroughtBias = irrigation === 'Drip' ? 0.44 : 0.72;
      soilNutrientBias = 0.56;
    } else if (crop.droughtTolerance === 'Low') {
      soilDroughtBias = 0.46;
      soilNutrientBias = 0.42;
    } else if (crop.droughtTolerance === 'High') {
      soilDroughtBias = 0.04;
      soilNutrientBias = 0.12;
    } else {
      soilDroughtBias = 0.24;
      soilNutrientBias = 0.28;
    }
  } else if (soilSpec.soilChoice === 'clay') {
    if (isUnderground) {
      soilWaterlogBias = 0.62;
      soilNutrientBias = 0.42;
    } else if (crop.waterloggingTolerance === 'Low') {
      soilWaterlogBias = 0.58;
      soilNutrientBias = 0.36;
    } else if (isPaddy) {
      soilWaterlogBias = 0;
      soilNutrientBias = 0.04;
    } else {
      soilWaterlogBias = 0.22;
      soilNutrientBias = 0.14;
    }
  } else if (soilSpec.soilChoice === 'black') {
    if (isUnderground) {
      soilWaterlogBias = 0.32;
      soilNutrientBias = 0.16;
    } else if (crop.waterloggingTolerance === 'Low' && irrigation === 'Flood') {
      soilWaterlogBias = 0.36;
    }
  } else if (soilSpec.soilChoice === 'red') {
    soilNutrientBias = crop.morphology === 'groundnut' || crop.morphology === 'ragi' ? 0.08 : 0.24;
    soilDroughtBias = crop.waterDemandLevel === 'Very High' ? 0.36 : 0.12;
  }

  // Additional pH lockup chlorosis
  if (soilSpec.typicalPh < crop.idealPhMin - 0.3 || soilSpec.typicalPh > crop.idealPhMax + 0.3) {
    const phGap =
      soilSpec.typicalPh < crop.idealPhMin
        ? crop.idealPhMin - soilSpec.typicalPh
        : soilSpec.typicalPh - crop.idealPhMax;
    soilNutrientBias = Math.min(0.72, soilNutrientBias + phGap * 0.26);
  }

  let summaryLabel = 'Thriving uniform stand';
  if (verdict === 'High Risk') {
    if (soilSpec.soilChoice === 'sandy' && (isPaddy || crop.waterDemandLevel === 'Very High' || crop.waterDemandLevel === 'High')) {
      summaryLabel = 'Poor stand: water drains too fast';
    } else if (soilSpec.soilChoice === 'clay' && isUnderground) {
      summaryLabel = 'Choked tubers/pods in sticky clay';
    } else if (soilSpec.soilChoice === 'clay' && crop.waterloggingTolerance === 'Low') {
      summaryLabel = 'Root suffocation & patchy stand';
    } else {
      summaryLabel = 'Hostile soil: weak patchy growth';
    }
  } else if (verdict === 'Needs Care') {
    summaryLabel =
      soilSpec.soilChoice === 'sandy'
        ? 'Thin stand: rapid drying & leaching'
        : soilSpec.soilChoice === 'clay'
        ? 'Compact soil slows root spread'
        : 'Moderate stress: needs soil care';
  } else if (verdict === 'Good') {
    summaryLabel = 'Healthy growth with minor care';
  }

  return {
    suitabilityPct,
    verdict,
    standSurvivalRatio: Number(standSurvivalRatio.toFixed(2)),
    canopyHeightFactor: Number(canopyHeightFactor.toFixed(2)),
    yieldFruitFactor: Number(yieldFruitFactor.toFixed(2)),
    rootDepthFactor: Number(rootDepthFactor.toFixed(2)),
    soilDroughtBias: Number(soilDroughtBias.toFixed(2)),
    soilNutrientBias: Number(soilNutrientBias.toFixed(2)),
    soilWaterlogBias: Number(soilWaterlogBias.toFixed(2)),
    defaultMoisturePct: soilSpec.defaultMoisturePct,
    summaryLabel,
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function getSelectionVerdictFromScore(suitabilityPct: number): {
  tier: CropSelectionTier;
  verdictText: CropVisualSummary['verdictText'];
  shortTag: CropVisualSummary['shortTag'];
} {
  if (suitabilityPct >= 76) {
    return {
      tier: 'perfect',
      verdictText: 'Perfect for this type',
      shortTag: 'Perfect',
    };
  }
  if (suitabilityPct >= 52) {
    return {
      tier: 'can-grow',
      verdictText: 'Can grow, but not a good selection',
      shortTag: 'Can grow',
    };
  }
  return {
    tier: 'not-good',
    verdictText: 'Not good selection for this crop',
    shortTag: 'Not good',
  };
}

/**
 * Computes concise (2-4 word) Colour, Size, and Texture changes plus 3D visual
 * driver values for any combination of Crop + Soil + Weather/Field conditions.
 */
export function evaluateCropVisualResponse(params: {
  crop: CropVariety;
  soilChoice: UserSoilChoice;
  irrigation?: IrrigationMethod;
  temperatureC?: number;
  moisturePct?: number;
  rainfallPct?: number;
  sunlightHours?: number;
  soilPh?: number;
  nutrientLevel?: NutrientLevel;
  fertilizerKgPerAcre?: number;
  growthProgress?: number;
  annualRainfallMm?: number;
}): CropVisualSummary {
  const {
    crop,
    soilChoice,
    irrigation = crop.waterDemandLevel === 'Low' ? 'Rainfed' : 'Drip',
    annualRainfallMm = 950,
  } = params;

  const resolved = soilChoice === 'unknown' ? 'loamy' : soilChoice;
  const soilSpec = COMPARABLE_SOIL_BY_CHOICE[resolved] ?? COMPARABLE_SOIL_BY_CHOICE['loamy'];
  const fieldResponse = computeSoilCropFieldResponse(crop, soilChoice, irrigation, annualRainfallMm);

  const tempC = params.temperatureC ?? (crop.tempMinC + crop.tempMaxC) / 2;
  const moisture = params.moisturePct ?? soilSpec.defaultMoisturePct;
  const rainfall = params.rainfallPct ?? 24;
  const sunlight = params.sunlightHours ?? 8;
  const soilPh = params.soilPh ?? soilSpec.typicalPh;
  const nutrientLevel = params.nutrientLevel ?? 'optimal';
  const fertilizer = params.fertilizerKgPerAcre ?? 25;
  const growthProgress = params.growthProgress ?? 52;

  const dryThresh = resolved === 'sandy' ? 40 : resolved === 'red' ? 32 : 26;
  const waterlogThresh = resolved === 'clay' ? 70 : resolved === 'black' ? 76 : resolved === 'sandy' ? 96 : 84;

  // 1. Drought stress (0..1)
  const rawDry = clamp01((dryThresh + 6 - moisture) / (dryThresh - 4));
  const sliderDrought = crop.droughtTolerance === 'High' ? rawDry * 0.58 : rawDry;
  const droughtStress = clamp01(Math.max(sliderDrought, fieldResponse.soilDroughtBias));

  // 2. Heat & Cold stress (0..1)
  const heatStress = clamp01((tempC - crop.tempMaxC + 0.5) / 7.5);
  const coldStress = clamp01((crop.tempMinC - tempC + 0.5) / 7.5);

  // 3. Waterlogging stress (0..1)
  let sliderWaterlog = 0;
  if (
    resolved !== 'sandy' &&
    (moisture > waterlogThresh - 4 || (irrigation === 'Flood' && rainfall > 58))
  ) {
    const rawWet = clamp01((moisture - (waterlogThresh - 5)) / 18);
    sliderWaterlog = crop.waterloggingTolerance === 'High' ? rawWet * 0.18 : rawWet;
  }
  const waterlogStress = clamp01(Math.max(sliderWaterlog, fieldResponse.soilWaterlogBias));

  // 4. Nutrient & pH stress (0..1)
  let sliderNutrient = 0;
  if (nutrientLevel === 'low') {
    sliderNutrient = Math.max(0.28, Math.min(0.92, 0.9 - fertilizer / 45));
  } else if (nutrientLevel === 'optimal' && fertilizer < 10) {
    sliderNutrient = 0.24;
  }
  if (sunlight < 4.5) {
    sliderNutrient = Math.max(sliderNutrient, clamp01((4.8 - sunlight) / 2.8));
  }
  if (soilPh < crop.idealPhMin - 0.4 || soilPh > crop.idealPhMax + 0.4) {
    const phGap = soilPh < crop.idealPhMin ? crop.idealPhMin - soilPh : soilPh - crop.idealPhMax;
    sliderNutrient = Math.max(sliderNutrient, clamp01(phGap * 0.42));
  }
  const fertMitigation = Math.min(0.25, fertilizer / 120);
  const nutrientStress = clamp01(
    Math.max(sliderNutrient, Math.max(0, fieldResponse.soilNutrientBias - fertMitigation))
  );

  // 5. Wet sheen & vigor
  const wetnessFactor = clamp01(
    Math.max(rainfall / 75, (moisture - 62) / 35) * (1 - droughtStress * 0.8)
  );

  const weatherPenalty =
    heatStress * 0.28 +
    coldStress * 0.28 +
    Math.max(0, sliderDrought - fieldResponse.soilDroughtBias) * 0.26 +
    Math.max(0, sliderWaterlog - fieldResponse.soilWaterlogBias) * 0.22 +
    (sunlight < 4.5 ? (4.5 - sunlight) * 0.06 : 0);

  const effectiveScore = Math.max(
    18,
    Math.min(98, Math.round(fieldResponse.suitabilityPct - weatherPenalty * 42))
  );

  const { tier, verdictText, shortTag } = getSelectionVerdictFromScore(fieldResponse.suitabilityPct);

  const weatherSizeFactor = Math.max(
    0.54,
    Math.min(
      1.15,
      1.04 -
        heatStress * 0.34 -
        coldStress * 0.36 -
        droughtStress * 0.26 -
        waterlogStress * 0.22 -
        nutrientStress * 0.16 +
        (sunlight >= 7 && droughtStress < 0.2 && heatStress < 0.15 ? 0.08 : 0)
    )
  );

  const weatherFruitFactor = Math.max(
    0.25,
    Math.min(
      1.2,
      1.05 -
        heatStress * 0.48 -
        coldStress * 0.42 -
        droughtStress * 0.42 -
        waterlogStress * 0.35 -
        nutrientStress * 0.26
    )
  );

  const vigorFactor = clamp01(
    (effectiveScore / 100) * (1 - Math.max(droughtStress, heatStress, coldStress, waterlogStress) * 0.45)
  );

  // Short Colour Description (2-4 words)
  let colourText = 'Deep lush green';
  const isGrainRipening =
    (crop.morphology === 'paddy' ||
      crop.morphology === 'wheat' ||
      crop.morphology === 'millet' ||
      crop.morphology === 'soybean') &&
    growthProgress >= 82;

  if (droughtStress >= 0.52) {
    colourText = 'Yellow-brown parched';
  } else if (heatStress >= 0.45) {
    colourText = 'Scorched amber-yellow';
  } else if (coldStress >= 0.42) {
    colourText = 'Dull bluish-green';
  } else if (waterlogStress >= 0.45) {
    colourText = 'Pale washed yellow';
  } else if (nutrientStress >= 0.42) {
    colourText = 'Yellow-veined pale green';
  } else if (isGrainRipening) {
    colourText = 'Golden harvest tone';
  } else if (tier === 'not-good' || droughtStress >= 0.28 || nutrientStress >= 0.25) {
    colourText = 'Light olive-yellow';
  } else if (tier === 'can-grow') {
    colourText = 'Medium soft green';
  } else if (wetnessFactor > 0.45) {
    colourText = 'Rich wet emerald';
  }

  // Short Size Description (2-4 words)
  let sizeText = 'Full tall canopy';
  const combinedSize = fieldResponse.canopyHeightFactor * weatherSizeFactor;
  if (combinedSize < 0.58 || tier === 'not-good') {
    sizeText = 'Small, stunted & sparse';
  } else if (coldStress >= 0.4) {
    sizeText = 'Short, slow growth';
  } else if (droughtStress >= 0.48 || heatStress >= 0.45) {
    sizeText = 'Shrunk, thin leaves';
  } else if (combinedSize < 0.85 || tier === 'can-grow') {
    sizeText = 'Medium, uneven height';
  } else if (combinedSize >= 1.04) {
    sizeText = 'Tall, broad & dense';
  }

  // Short Texture Description (2-4 words)
  let textureText = 'Smooth & waxy';
  if (droughtStress >= 0.5 || heatStress >= 0.45) {
    textureText = 'Dry, crisp & curled';
  } else if (waterlogStress >= 0.45) {
    textureText = 'Soft, limp & drooping';
  } else if (coldStress >= 0.4) {
    textureText = 'Thick, stiff & dull';
  } else if (wetnessFactor >= 0.45) {
    textureText = 'Wet glossy sheen';
  } else if (nutrientStress >= 0.35 || tier === 'not-good') {
    textureText = 'Rough, dry & dull';
  } else if (tier === 'can-grow' || droughtStress >= 0.22) {
    textureText = 'Slightly rough, matte';
  }

  return {
    tier,
    verdictText,
    shortTag,
    colourText,
    sizeText,
    textureText,
    weatherSizeFactor: Number(weatherSizeFactor.toFixed(2)),
    weatherFruitFactor: Number(weatherFruitFactor.toFixed(2)),
    coldStress: Number(coldStress.toFixed(2)),
    heatStress: Number(heatStress.toFixed(2)),
    droughtStress: Number(droughtStress.toFixed(2)),
    nutrientStress: Number(nutrientStress.toFixed(2)),
    waterlogStress: Number(waterlogStress.toFixed(2)),
    wetnessFactor: Number(wetnessFactor.toFixed(2)),
    vigorFactor: Number(vigorFactor.toFixed(2)),
  };
}

const OPTIMAL_YIELD_BY_CROP_ID: Record<
  string,
  { amountPerAcre: number; unit: 'qtl' | 'tons' | 'nuts' }
> = {
  'rice-basmati': { amountPerAcre: 20, unit: 'qtl' },
  'rice-indrayani': { amountPerAcre: 24, unit: 'qtl' },
  'rice-sona-masuri': { amountPerAcre: 26, unit: 'qtl' },
  'wheat-sharbati': { amountPerAcre: 19, unit: 'qtl' },
  'wheat-lokwan': { amountPerAcre: 21, unit: 'qtl' },
  'millet-bajra': { amountPerAcre: 13, unit: 'qtl' },
  'millet-ragi': { amountPerAcre: 14, unit: 'qtl' },
  'millet-jowar': { amountPerAcre: 15, unit: 'qtl' },
  'pulse-tur': { amountPerAcre: 8.5, unit: 'qtl' },
  'pulse-moong': { amountPerAcre: 6, unit: 'qtl' },
  'pulse-chana': { amountPerAcre: 9.5, unit: 'qtl' },
  'pulse-urad': { amountPerAcre: 6.5, unit: 'qtl' },
  'oilseed-groundnut': { amountPerAcre: 12, unit: 'qtl' },
  'oilseed-mustard': { amountPerAcre: 9, unit: 'qtl' },
  'oilseed-soybean': { amountPerAcre: 11, unit: 'qtl' },
  'cash-cotton': { amountPerAcre: 11, unit: 'qtl' },
  'cash-sugarcane': { amountPerAcre: 45, unit: 'tons' },
  'other-maize': { amountPerAcre: 26, unit: 'qtl' },
  'other-turmeric': { amountPerAcre: 22, unit: 'qtl' },
  'other-potato': { amountPerAcre: 110, unit: 'qtl' },
  'other-tomato': { amountPerAcre: 150, unit: 'qtl' },
  'veg-onion': { amountPerAcre: 115, unit: 'qtl' },
  'veg-brinjal': { amountPerAcre: 125, unit: 'qtl' },
  'tree-mango': { amountPerAcre: 4.5, unit: 'tons' },
  'tree-coconut': { amountPerAcre: 5800, unit: 'nuts' },
  'tree-neem': { amountPerAcre: 2.8, unit: 'tons' },
  'tree-moringa': { amountPerAcre: 14, unit: 'tons' },
};

/**
 * Estimates realistic crop yield per acre/hectare and total farm harvest
 * under exact selected soil, live/custom weather, irrigation, and nutrient conditions.
 */
export function estimateCropYield(params: {
  crop: CropVariety;
  soilChoice: UserSoilChoice;
  irrigation?: IrrigationMethod;
  temperatureC?: number;
  moisturePct?: number;
  rainfallPct?: number;
  sunlightHours?: number;
  soilPh?: number;
  nutrientLevel?: NutrientLevel;
  fertilizerKgPerAcre?: number;
  annualRainfallMm?: number;
  landArea?: number;
  areaUnit?: AreaUnit;
}): CropYieldEstimate {
  const {
    crop,
    soilChoice,
    irrigation = crop.waterDemandLevel === 'Low' ? 'Rainfed' : 'Drip',
    annualRainfallMm = 950,
    landArea = 1,
    areaUnit = 'acres',
  } = params;

  const bench = OPTIMAL_YIELD_BY_CROP_ID[crop.id] ?? { amountPerAcre: 14, unit: 'qtl' as const };
  const fieldResponse = computeSoilCropFieldResponse(crop, soilChoice, irrigation, annualRainfallMm);
  const visual = evaluateCropVisualResponse(params);

  // Combine soil stand & fruit potential with live weather/nutrient fruit factor
  const soilBaseRatio = Math.min(
    1.08,
    (fieldResponse.standSurvivalRatio * 0.45 + fieldResponse.yieldFruitFactor * 0.55) *
      (0.85 + (fieldResponse.suitabilityPct / 100) * 0.18)
  );
  const weatherMult = Math.max(0.24, Math.min(1.08, visual.weatherFruitFactor));
  const combinedRatio = Math.max(0.18, Math.min(1.06, soilBaseRatio * weatherMult));

  const optimalPerAcre = bench.amountPerAcre;
  const estimatedPerAcreRaw = optimalPerAcre * combinedRatio;

  const roundVal = (n: number) =>
    bench.unit === 'nuts' ? Math.round(n / 50) * 50 : Number(n.toFixed(1));

  const estimatedPerAcre = roundVal(estimatedPerAcreRaw);
  const perUnitFactor = areaUnit === 'hectares' ? 2.47105 : 1;
  const estimatedPerUnit = roundVal(estimatedPerAcreRaw * perUnitFactor);
  const optimalPerUnit = roundVal(optimalPerAcre * perUnitFactor);
  const acres = convertAreaToAcres(landArea, areaUnit);
  const totalYield = roundVal(estimatedPerAcreRaw * acres);

  const unitAreaShort = areaUnit === 'hectares' ? 'ha' : 'acre';
  const unitSuffix = `${bench.unit}/${unitAreaShort}`;
  const yieldPercentOfOptimal = Math.max(15, Math.min(106, Math.round(combinedRatio * 100)));

  let mainLimiter = 'Strong soil, moisture, and temperature fit';
  if (visual.droughtStress >= 0.52) {
    mainLimiter = 'Dry soil stress is cutting grain/fruit fill';
  } else if (visual.heatStress >= 0.45) {
    mainLimiter = 'Excess heat slows flowering and yield';
  } else if (visual.coldStress >= 0.42) {
    mainLimiter = 'Low temperature slows plant growth';
  } else if (visual.waterlogStress >= 0.45) {
    mainLimiter = 'Excess water limits root oxygen and yield';
  } else if (visual.nutrientStress >= 0.42) {
    mainLimiter = 'Low nutrients or pH mismatch limits harvest';
  } else if (visual.tier === 'not-good') {
    mainLimiter = fieldResponse.summaryLabel;
  } else if (visual.tier === 'can-grow') {
    mainLimiter = 'Moderate soil fit — organic compost & right watering help';
  }

  return {
    unitName: bench.unit,
    optimalPerAcre,
    estimatedPerAcre,
    estimatedPerUnit,
    optimalPerUnit,
    unitSuffix,
    totalYield,
    yieldPercentOfOptimal,
    formattedPerUnit: `${estimatedPerUnit.toLocaleString()} ${unitSuffix}`,
    formattedTotal: `${totalYield.toLocaleString()} ${bench.unit}`,
    formattedOptimal: `${optimalPerUnit.toLocaleString()} ${unitSuffix}`,
    mainLimiter,
  };
}

export function evaluateCropAcrossSoils(params: {
  crop: CropVariety;
  district: DistrictData;
  weather: WeatherSnapshot;
  irrigation: IrrigationMethod;
}): SoilComparisonOutcome[] {
  const { crop, district, irrigation } = params;
  const isUnderground = UNDERGROUND_OR_POD_CROPS.has(crop.morphology);
  const isPaddy = crop.category === 'Rice';
  const isTree = crop.plantKind === 'Tree';
  const avgDays = Math.round((crop.durationDaysMin + crop.durationDaysMax) / 2);

  // Base ideal root depth for crop
  const baseRootCm = isTree
    ? 148
    : crop.morphology === 'tall_pulse'
    ? 122
    : crop.morphology === 'cotton' || crop.morphology === 'sorghum'
    ? 102
    : crop.morphology === 'sugarcane' || crop.morphology === 'maize' || crop.morphology === 'millet'
    ? 86
    : crop.morphology === 'onion' || crop.morphology === 'paddy'
    ? 48
    : 68;

  const outcomes = COMPARABLE_SOILS.map((soilSpec) => {
    const soilProfile = SOIL_BY_ID[soilSpec.mappedSoilId];
    const suitabilityPct = scoreCropSoilSuitability(
      crop,
      soilSpec,
      irrigation,
      district.annualRainfallMm
    );
    const expectedYieldPct = Math.max(
      28,
      Math.min(99, Math.round(suitabilityPct * 0.96 + (irrigation === 'Drip' && !isPaddy ? 4 : 0)))
    );

    const verdict: SoilComparisonOutcome['verdict'] =
      suitabilityPct >= 82
        ? 'Best Fit'
        : suitabilityPct >= 66
        ? 'Good'
        : suitabilityPct >= 48
        ? 'Needs Care'
        : 'High Risk';

    // Root depth response to compaction/aeration
    const rootDepthFactor =
      soilSpec.soilChoice === 'clay'
        ? isPaddy
          ? 0.95
          : 0.72
        : soilSpec.soilChoice === 'black'
        ? isUnderground
          ? 0.84
          : 1.04
        : soilSpec.soilChoice === 'sandy'
        ? crop.droughtTolerance === 'High'
          ? 1.08
          : 0.82
        : 1.06;

    const rootDepthCm = Math.round(baseRootCm * rootDepthFactor);

    // Watering schedule & extra water percentage
    const baseInterval =
      crop.waterDemandLevel === 'Very High'
        ? 4
        : crop.waterDemandLevel === 'High'
        ? 5
        : crop.waterDemandLevel === 'Moderate'
        ? 6
        : 9;
    const wateringIntervalDays = Math.max(
      2,
      Math.min(14, Math.round(baseInterval * soilSpec.waterHoldingFactor))
    );
    const wateringScheduleLabel =
      wateringIntervalDays <= 3
        ? `Every ${wateringIntervalDays} days (frequent light watering)`
        : wateringIntervalDays >= 9
        ? `Every ${wateringIntervalDays}–${wateringIntervalDays + 2} days`
        : `Every ${wateringIntervalDays} days`;

    const extraWaterPctVsIdeal = Math.round((1 / soilSpec.waterHoldingFactor - 1) * 35);

    // Harvest shift days
    const shiftDays =
      isTree
        ? 0
        : soilSpec.soilChoice === 'clay'
        ? +10
        : soilSpec.soilChoice === 'black' && crop.waterloggingTolerance === 'Low'
        ? +6
        : soilSpec.soilChoice === 'sandy' && crop.waterDemandLevel !== 'Low'
        ? -5
        : 0;
    const harvestDaysEstimate = Math.max(55, avgDays + shiftDays);
    const harvestShiftLabel = isTree
      ? 'Perennial crop'
      : shiftDays > 0
      ? `+${shiftDays} days slower (cooler wet roots)`
      : shiftDays < 0
      ? `${Math.abs(shiftDays)} days earlier (fast-warming soil)`
      : 'Normal schedule';

    // Plain-language drainage, risk, what happens, and fix
    let drainageBehavior = 'Balanced drainage and moisture reserve';
    let mainRisk = 'Low risk under normal watering';
    let whatHappensInSoil = `${crop.varietyName.split(' (')[0]} roots spread evenly through soft ${soilSpec.label.toLowerCase()} with steady water uptake.`;
    let soilFixAction = 'Mix 2 tons/acre compost before sowing to keep topsoil fertile.';

    if (soilSpec.soilChoice === 'sandy') {
      drainageBehavior = 'Drains within hours; washes nitrogen downward quickly';
      if (crop.waterDemandLevel === 'Very High' || crop.waterDemandLevel === 'High') {
        mainRisk = 'Severe drought drying & fast nutrient leaching';
        whatHappensInSoil = `Water drains past the root zone in hours, causing dry-stress leaf wilt, stunted stems, and washed-out nutrients unless irrigated every 2–3 days.`;
        soilFixAction = 'Switch to Drip + heavy straw mulch + compost (or choose Bajra/Moong instead).';
      } else if (crop.morphology === 'groundnut') {
        mainRisk = 'Topsoil dries fast between showers';
        whatHappensInSoil = `Loose sand lets groundnut pegs dig easily for clean pods, though frequent light sprinkler cycles are needed during pod filling.`;
        soilFixAction = 'Add compost before sowing and mulch between rows to hold topsoil moisture.';
      } else {
        mainRisk = 'Low humus and quick moisture evaporation';
        whatHappensInSoil = `Roots spread wide to chase rain, and zero waterlogging helps hardy grains, though leaves yellow fast without organic compost.`;
        soilFixAction = 'Mix farmyard manure + straw mulch and split nitrogen into 2–3 small doses.';
      }
    } else if (soilSpec.soilChoice === 'clay' || soilSpec.soilChoice === 'black') {
      drainageBehavior =
        soilSpec.soilChoice === 'clay'
          ? 'Very slow drainage; sticky when wet, hard clods & surface cracks when dry'
          : 'Holds deep moisture tightly; swells when wet and cracks when dry';
      if (isUnderground) {
        mainRisk = 'Hard soil squeezes tubers/pods & causes rot when wet';
        whatHappensInSoil =
          soilSpec.soilChoice === 'clay'
            ? `Dense sticky clay restricts underground ${crop.morphology === 'groundnut' ? 'peanut pods' : 'tubers/bulbs'}, shrinks yields noticeably, and risks rot after rain.`
            : `Deep dark clay holds great moisture, but can harden around expanding tubers/pods as soil dries.`;
        soilFixAction = 'Build 15–20 cm raised beds mixed with coarse sand and well-rotted compost.';
      } else if (isPaddy) {
        mainRisk = 'Mild puddling needed; cracks if left too dry';
        whatHappensInSoil = `Slow clay percolation keeps standing water cleanly around shallow rice roots, cutting daily irrigation refills compared to sandy land.`;
        soilFixAction = 'Drain briefly every 10 days (Alternate Wetting & Drying) to keep roots oxygenated.';
      } else if (crop.waterloggingTolerance === 'Low') {
        mainRisk =
          soilSpec.soilChoice === 'clay'
            ? 'Root suffocation & fungal wilt in heavy rain'
            : 'Waterlogging in monsoon if flat-planted';
        whatHappensInSoil = `Soil holds moisture up to twice as long as sandy soil (fewer waterings needed), but heavy rain or flood irrigation quickly starves roots of oxygen.`;
        soilFixAction = 'Plant on raised ridges/broad-bed furrows and water gently via Drip every 7–9 days.';
      } else {
        mainRisk = 'Sticky tillage when wet; deep dry-season cracks';
        whatHappensInSoil = `Strong moisture reserve supports deep roots right through dry spells, producing tall, sturdy plants with fewer irrigations.`;
        soilFixAction = 'Use straw mulch to reduce surface cracking and avoid flood irrigation.';
      }
    } else if (soilSpec.soilChoice === 'red') {
      drainageBehavior = 'Porous & well-drained; warms early after sunrise';
      mainRisk = 'Moderate-low water reserve & phosphorus/nitrogen deficiency';
      whatHappensInSoil = `${crop.varietyName.split(' (')[0]} establishes healthy airy roots quickly without waterlogging, though foliage needs regular compost and phosphorus support.`;
      soilFixAction = 'Mix compost + single superphosphate (or rock phosphate) at sowing and mulch rows.';
    } else {
      drainageBehavior = `Balanced ${soilProfile.drainage.toLowerCase()}`;
      mainRisk = 'Low physical risk; slight nitrogen depletion in multi-crop fields';
      whatHappensInSoil = `Soft crumb structure lets roots grow deep (~${rootDepthCm} cm) with balanced air and water pockets — delivering peak plant height and pod/grain fill.`;
      soilFixAction = 'Maintain organic matter with green manure or compost between seasons.';
    }

    return {
      soilChoice: soilSpec.soilChoice,
      label: soilSpec.label,
      mappedSoilId: soilSpec.mappedSoilId,
      suitabilityPct,
      verdict,
      expectedYieldPct,
      rootDepthCm,
      wateringIntervalDays,
      wateringScheduleLabel,
      extraWaterPctVsIdeal,
      harvestDaysEstimate,
      harvestShiftLabel,
      drainageBehavior,
      mainRisk,
      whatHappensInSoil,
      soilFixAction,
    };
  });

  return outcomes;
}

export function buildSoilSwitchDiff(
  crop: CropVariety,
  fromChoice: UserSoilChoice,
  toChoice: UserSoilChoice,
  outcomes: SoilComparisonOutcome[]
): SoilSwitchDiff | null {
  const fromResolved = fromChoice === 'unknown' ? 'loamy' : fromChoice;
  const toResolved = toChoice === 'unknown' ? 'loamy' : toChoice;
  if (fromResolved === toResolved) return null;

  const fromOut = outcomes.find((o) => o.soilChoice === fromResolved);
  const toOut = outcomes.find((o) => o.soilChoice === toResolved);
  if (!fromOut || !toOut) return null;

  const yieldDeltaPct = toOut.expectedYieldPct - fromOut.expectedYieldPct;
  const rootDepthDeltaCm = toOut.rootDepthCm - fromOut.rootDepthCm;
  const intervalDiff = toOut.wateringIntervalDays - fromOut.wateringIntervalDays;

  const wateringChangeLabel =
    intervalDiff < 0
      ? `Water ${Math.abs(intervalDiff)} day(s) MORE often (${toOut.wateringScheduleLabel})`
      : intervalDiff > 0
      ? `Water ${intervalDiff} day(s) LESS often (${toOut.wateringScheduleLabel})`
      : `Similar watering gap (${toOut.wateringScheduleLabel})`;

  const changes: string[] = [];
  if (Math.abs(yieldDeltaPct) >= 4) {
    changes.push(
      yieldDeltaPct > 0
        ? `Expected vigor & yield rises by +${yieldDeltaPct}% (${toOut.expectedYieldPct}% vs ${fromOut.expectedYieldPct}%)`
        : `Expected vigor & yield drops by ${yieldDeltaPct}% (${toOut.expectedYieldPct}% vs ${fromOut.expectedYieldPct}%) due to ${toOut.mainRisk.toLowerCase()}`
    );
  } else {
    changes.push(`Overall suitability stays similar (~${toOut.expectedYieldPct}% yield potential in ${toOut.label})`);
  }

  if (Math.abs(rootDepthDeltaCm) >= 4) {
    changes.push(
      rootDepthDeltaCm > 0
        ? `Roots penetrate ${rootDepthDeltaCm} cm deeper (~${toOut.rootDepthCm} cm vs ${fromOut.rootDepthCm} cm)`
        : `Effective root depth shrinks by ${Math.abs(rootDepthDeltaCm)} cm (~${toOut.rootDepthCm} cm vs ${fromOut.rootDepthCm} cm)`
    );
  }

  changes.push(`Soil drainage & risk shift: ${toOut.drainageBehavior}. Main watchout: ${toOut.mainRisk}.`);
  if (toOut.harvestDaysEstimate !== fromOut.harvestDaysEstimate) {
    changes.push(`Maturity timing shifts to ~${toOut.harvestDaysEstimate} days (${toOut.harvestShiftLabel}) for ${crop.varietyName.split(' (')[0]}.`);
  }

  return {
    fromLabel: fromOut.label,
    toLabel: toOut.label,
    yieldDeltaPct,
    rootDepthDeltaCm,
    wateringChangeLabel,
    harvestShiftLabel: toOut.harvestShiftLabel,
    changes,
    actionTip: toOut.soilFixAction,
  };
}

/**
 * AquaCrop / DSSAT-style 30-day daily soil-water & crop biomass simulation
 * comparing user's selected Irrigation Method against Drip Irrigation.
 */
export function run30DayFieldSimulation(params: {
  crop: CropVariety;
  soilChoice: UserSoilChoice;
  district: DistrictData;
  weather: WeatherSnapshot;
  irrigation: IrrigationMethod;
  landArea: number;
  areaUnit: 'acres' | 'hectares';
}): SeasonSimResult {
  const { crop, soilChoice, district, weather, irrigation, landArea, areaUnit } = params;
  const effectiveChoice = soilChoice === 'unknown' ? 'loamy' : soilChoice;
  const soilSpec = COMPARABLE_SOIL_BY_CHOICE[effectiveChoice] ?? COMPARABLE_SOIL_BY_CHOICE['loamy'];
  const acres = convertAreaToAcres(landArea, areaUnit);

  // Daily baseline crop ET demand (mm/day)
  const midWaterMm = (crop.waterReqMmMin + crop.waterReqMmMax) / 2;
  const avgDuration = Math.max(60, (crop.durationDaysMin + crop.durationDaysMax) / 2);
  const tempFactor = 1 + Math.max(-0.2, (weather.temperatureC - 26) * 0.025);
  const dailyEtcMm = (midWaterMm / avgDuration) * tempFactor;

  // Soil-specific available water capacity (mm in root zone)
  const rootZoneCapacityMm = 95 * soilSpec.waterHoldingFactor;
  const dailyDrainRate = 0.06 * soilSpec.drainageSpeed; // excess above field capacity drains

  let curWaterMm = rootZoneCapacityMm * 0.62;
  let dripWaterMm = rootZoneCapacityMm * 0.62;

  let curBiomass = 15;
  let dripBiomass = 15;

  let totalWaterMmApplied = 0;
  let totalDripMmApplied = 0;
  let irrigationEvents = 0;
  let stressDays = 0;
  let dripStressDays = 0;

  // Deterministic 30-day rainfall pattern seeded from weather forecast + district monsoon norm
  const avgDailyClimateRain = (district.annualRainfallMm / 365) * 1.15;
  const dailySeries: DailySimPoint[] = [];

  for (let day = 1; day <= 30; day++) {
    let rainMm = 0;
    if (day <= weather.forecast.length) {
      rainMm = weather.forecast[day - 1].rainMm;
    } else {
      // Pseudo-realistic storm pulses matching regional rainfall
      const pulse = Math.sin(day * 1.13 + district.annualRainfallMm * 0.01);
      rainMm = pulse > 0.45 ? Number((avgDailyClimateRain * (1.8 + pulse)).toFixed(1)) : 0;
    }

    // Add rainfall (adjusted for sandy runoff vs infiltration)
    const effectiveRain = rainMm * (soilSpec.soilChoice === 'clay' ? 0.78 : 0.9);
    curWaterMm += effectiveRain;
    dripWaterMm += effectiveRain;

    // Evaporation + transpiration loss
    const evapLoss = dailyEtcMm * (irrigation === 'Flood' ? 1.24 : irrigation === 'Sprinkler' ? 1.08 : 1.0);
    const dripLoss = dailyEtcMm * 0.78; // Mulched/localized drip cuts soil surface evaporation

    curWaterMm -= evapLoss;
    dripWaterMm -= dripLoss;

    // Deep percolation drainage when above field capacity
    if (curWaterMm > rootZoneCapacityMm) {
      const excess = curWaterMm - rootZoneCapacityMm;
      curWaterMm -= excess * Math.min(0.92, dailyDrainRate);
    }
    if (dripWaterMm > rootZoneCapacityMm) {
      const excess = dripWaterMm - rootZoneCapacityMm;
      dripWaterMm -= excess * Math.min(0.92, dailyDrainRate);
    }

    // Irrigation scheduling trigger
    const curPct = Math.max(4, Math.min(100, (curWaterMm / rootZoneCapacityMm) * 85));
    if (irrigation !== 'Rainfed' && curPct < 38) {
      const doseMm =
        irrigation === 'Flood'
          ? 58 // Heavy flood dose -> risks temporary saturation & waste
          : irrigation === 'Sprinkler'
          ? 28
          : 18;
      curWaterMm += doseMm * (irrigation === 'Flood' ? 0.75 : 0.92);
      totalWaterMmApplied += doseMm;
      irrigationEvents += 1;
    }

    const dripPct = Math.max(4, Math.min(100, (dripWaterMm / rootZoneCapacityMm) * 85));
    if (dripPct < 48) {
      const dripDose = Math.max(8, dailyEtcMm * 2.2);
      dripWaterMm += dripDose * 0.95;
      totalDripMmApplied += dripDose;
    }

    const finalCurPct = Math.round(Math.max(6, Math.min(100, (curWaterMm / rootZoneCapacityMm) * 85)));
    const finalDripPct = Math.round(Math.max(12, Math.min(96, (dripWaterMm / rootZoneCapacityMm) * 85)));

    // Stress & biomass accumulation
    const dryThresh = soilSpec.soilChoice === 'sandy' ? 34 : 26;
    const isDry = finalCurPct < dryThresh;
    const isWet =
      finalCurPct > soilSpec.waterloggingThresholdPct && crop.waterloggingTolerance !== 'High';

    if (isDry || isWet) {
      stressDays += 1;
      curBiomass += crop.droughtTolerance === 'High' && isDry ? 1.45 : 0.75;
    } else {
      curBiomass += 2.65;
    }

    const isDripDry = finalDripPct < dryThresh;
    const isDripWet =
      finalDripPct > soilSpec.waterloggingThresholdPct && crop.waterloggingTolerance !== 'High';
    if (isDripDry || isDripWet) {
      dripStressDays += 1;
      dripBiomass += 1.25;
    } else {
      dripBiomass += 2.75;
    }

    dailySeries.push({
      day,
      dayLabel: `D${day}`,
      moisturePct: finalCurPct,
      dripMoisturePct: finalDripPct,
      growthPct: Math.min(100, Math.round(curBiomass)),
      dripGrowthPct: Math.min(100, Math.round(dripBiomass)),
      rainMm: Number(rainMm.toFixed(1)),
    });
  }

  // Convert mm across farm area into Liters (1 mm * 1 acre = 4,046.86 L)
  const litersPerMm = 4047 * acres;
  const totalWaterLiters = Math.round(totalWaterMmApplied * litersPerMm);
  const dripWaterLiters = Math.round(totalDripMmApplied * litersPerMm);

  const waterSavedPct =
    totalWaterLiters > 0 && irrigation !== 'Drip'
      ? Math.max(0, Math.round(((totalWaterLiters - dripWaterLiters) / totalWaterLiters) * 100))
      : irrigation === 'Drip'
      ? 38
      : 0;

  const projectedBiomassPct = Math.min(100, Math.round(curBiomass));
  const dripBiomassPct = Math.min(100, Math.round(dripBiomass));

  let takeaway = '';
  if (irrigation === 'Rainfed') {
    takeaway =
      stressDays > 6
        ? `Rainfed ${soilSpec.label.toLowerCase()} shows ${stressDays} dry-stress days over 30 days. Adding Drip cuts stress days down to ${dripStressDays}.`
        : `Recent/seasonal rainfall keeps ${crop.varietyName.split(' (')[0]} growing cleanly with minimal supplemental watering.`;
  } else if (irrigation === 'Flood') {
    takeaway = `Flood irrigation on ${soilSpec.label.toLowerCase()} uses ~${totalWaterLiters.toLocaleString()} L over 30 days. Switching to Drip saves ~${waterSavedPct}% water and cuts ${stressDays} stress days to ${dripStressDays}.`;
  } else if (irrigation === 'Drip') {
    takeaway = `Drip keeps ${soilSpec.label.toLowerCase()} moisture steady in the ideal zone (${dripStressDays} stress days), saving ~38% water vs. open flood channels.`;
  } else {
    takeaway = `Sprinkler watering schedules ${irrigationEvents} cycles over 30 days. Drip could trim water use another ~${waterSavedPct}% on ${soilSpec.label.toLowerCase()}.`;
  }

  return {
    dailySeries,
    totalWaterLiters,
    dripWaterLiters,
    waterSavedPct,
    irrigationEvents,
    stressDays,
    dripStressDays,
    projectedBiomassPct,
    dripBiomassPct,
    takeaway,
  };
}
