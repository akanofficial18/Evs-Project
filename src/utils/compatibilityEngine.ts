import { INDIAN_CROPS } from '../data/crops';
import { SOIL_BY_ID } from '../data/soils';
import {
  CompatibilityFactor,
  CompatibilityResult,
  CropVariety,
  DistrictData,
  IrrigationMethod,
  Season,
  SoilId,
} from '../types/bhumi';

export interface CompatibilityInput {
  district: DistrictData;
  soilId: SoilId;
  crop: CropVariety;
  season: Season;
  irrigation: IrrigationMethod;
  overrideTempC?: number;
  overrideRainfallMm?: number;
  overrideMoisturePct?: number;
  overridePh?: number;
  cropRotationBonus?: boolean;
}

const IRRIGATION_BONUS_MM: Record<IrrigationMethod, number> = {
  Rainfed: 0,
  Drip: 650,
  Sprinkler: 520,
  Flood: 1050,
};

function getSeasonTempOffset(season: Season): number {
  if (season === 'Rabi') return -4.5;
  if (season === 'Zaid') return 4.2;
  return 0.8; // Kharif
}

function getSeasonRainfallShare(season: Season): number {
  if (season === 'Kharif') return 0.78;
  if (season === 'Rabi') return 0.14;
  return 0.08;
}

function scoreStatus(score: number): CompatibilityFactor['status'] {
  if (score >= 80) return 'Optimal';
  if (score >= 60) return 'Acceptable';
  if (score >= 40) return 'Caution';
  return 'Mismatch';
}

export function evaluateCompatibility(input: CompatibilityInput, includeAlternatives = true): CompatibilityResult {
  const { district, soilId, crop, season, irrigation } = input;
  const soil = SOIL_BY_ID[soilId];

  const effectivePh = input.overridePh ?? soil.typicalPh;
  const effectiveTempC =
    input.overrideTempC !== undefined
      ? input.overrideTempC
      : Number((district.avgTempC + getSeasonTempOffset(season)).toFixed(1));
  const annualRain = input.overrideRainfallMm ?? district.annualRainfallMm;
  const seasonalRain = Math.round(annualRain * getSeasonRainfallShare(season));
  const effectiveWaterMm = seasonalRain + IRRIGATION_BONUS_MM[irrigation];
  const moisturePct = input.overrideMoisturePct ?? district.soilMoistureBaseline;

  // 1. Soil Type Match (Weight 25%)
  const isDirectSoilMatch = crop.suitableSoils.includes(soilId);
  const soilIndex = crop.suitableSoils.indexOf(soilId);
  let soilScore = 30;
  let soilDetail = `${soil.name} is outside the typical suitability range for ${crop.varietyName}.`;
  if (isDirectSoilMatch) {
    soilScore = soilIndex === 0 ? 96 : soilIndex === 1 ? 86 : 78;
    soilDetail = `${soil.name} (${soil.texture}) aligns directly with ${crop.varietyName} rooting and moisture traits.`;
  } else if (soil.id === 'alluvial' && crop.suitableSoils.includes('black')) {
    soilScore = 62;
    soilDetail = `${soil.name} can support ${crop.varietyName} with organic matter and tailored moisture scheduling.`;
  }

  // Drainage / waterlogging adjustment on heavy soils
  if (soilId === 'black' && irrigation === 'Flood' && crop.waterloggingTolerance === 'Low') {
    soilScore = Math.max(25, soilScore - 22);
    soilDetail += ' Heavy clay + flood irrigation elevates root waterlogging stress.';
  }

  // 2. Soil pH Alignment (Weight 15%)
  let phScore = 100;
  let phDetail = `Typical soil pH (${effectivePh.toFixed(1)}) sits squarely inside ${crop.idealPhMin}–${crop.idealPhMax}.`;
  if (effectivePh < crop.idealPhMin) {
    const gap = crop.idealPhMin - effectivePh;
    phScore = Math.max(15, Math.round(100 - gap * 42));
    phDetail = `Soil pH (${effectivePh.toFixed(1)}) is ${gap.toFixed(1)} units more acidic than ideal (${crop.idealPhMin}–${crop.idealPhMax}).`;
  } else if (effectivePh > crop.idealPhMax) {
    const gap = effectivePh - crop.idealPhMax;
    phScore = Math.max(15, Math.round(100 - gap * 42));
    phDetail = `Soil pH (${effectivePh.toFixed(1)}) is ${gap.toFixed(1)} units more alkaline than ideal (${crop.idealPhMin}–${crop.idealPhMax}).`;
  }

  // 3. Water, Moisture & Irrigation Alignment (Weight 20%)
  const targetMidWater = (crop.waterReqMmMin + crop.waterReqMmMax) / 2;
  let waterScore = 92;
  let waterDetail = `Seasonal rainfall (~${seasonalRain} mm) + ${irrigation} irrigation meets the ${crop.waterReqMmMin}–${crop.waterReqMmMax} mm crop demand.`;

  if (effectiveWaterMm < crop.waterReqMmMin) {
    const deficitRatio = (crop.waterReqMmMin - effectiveWaterMm) / crop.waterReqMmMin;
    const droughtBuffer = crop.droughtTolerance === 'High' ? 0.65 : crop.droughtTolerance === 'Moderate' ? 0.85 : 1.05;
    waterScore = Math.max(12, Math.round(95 - deficitRatio * 100 * droughtBuffer));
    waterDetail = `Water deficit: ~${effectiveWaterMm} mm effective supply vs. ${crop.waterReqMmMin} mm minimum requirement.`;
  } else if (effectiveWaterMm > crop.waterReqMmMax * 1.45) {
    const excessRatio = (effectiveWaterMm - crop.waterReqMmMax * 1.3) / crop.waterReqMmMax;
    const toleranceFactor = crop.waterloggingTolerance === 'High' ? 0.2 : crop.waterloggingTolerance === 'Moderate' ? 0.55 : 0.9;
    waterScore = Math.max(24, Math.round(94 - excessRatio * 75 * toleranceFactor));
    waterDetail = `Excess moisture risk: ~${effectiveWaterMm} mm effective water may cause waterlogging for ${crop.varietyName}.`;
  }

  // Account for extreme soil moisture override (from experiments / simulator)
  if (moisturePct < 30 && crop.droughtTolerance !== 'High') {
    waterScore = Math.max(15, waterScore - 20);
    waterDetail += ` Low topsoil moisture (${moisturePct}%) stresses establishment.`;
  } else if (moisturePct > 85 && crop.waterloggingTolerance === 'Low') {
    waterScore = Math.max(20, waterScore - 22);
    waterDetail += ` Saturated soil (${moisturePct}%) restricts root oxygen.`;
  }

  // Drip bonus for non-paddy crops
  if (irrigation === 'Drip' && crop.category !== 'Rice') {
    waterScore = Math.min(100, waterScore + 7);
  }
  // Penalty if Flood on Desert soil
  if (irrigation === 'Flood' && soilId === 'desert') {
    waterScore = Math.max(20, waterScore - 18);
    waterDetail += ' Flood irrigation on sandy desert soil causes severe percolation & evaporation waste.';
  }

  // 4. Temperature Compatibility (Weight 15%)
  let tempScore = 96;
  let tempDetail = `Estimated ${season} mean temperature (${effectiveTempC}°C) is within ${crop.tempMinC}–${crop.tempMaxC}°C.`;
  if (effectiveTempC < crop.tempMinC) {
    const gap = crop.tempMinC - effectiveTempC;
    tempScore = Math.max(15, Math.round(95 - gap * 10));
    tempDetail = `Cooler than optimal (${effectiveTempC}°C vs. ${crop.tempMinC}°C min), slowing germination and vegetative growth.`;
  } else if (effectiveTempC > crop.tempMaxC) {
    const gap = effectiveTempC - crop.tempMaxC;
    tempScore = Math.max(12, Math.round(95 - gap * 11));
    tempDetail = `Heat stress risk (${effectiveTempC}°C exceeds ${crop.tempMaxC}°C upper bound), risking pollen sterility.`;
  }

  // 5. Growing Season Alignment (Weight 15%)
  const seasonMatch = crop.seasons.includes(season);
  const seasonScore = seasonMatch ? 98 : 28;
  const seasonDetail = seasonMatch
    ? `${crop.varietyName} is traditionally cultivated during the Indian ${season} cycle (${crop.durationDaysMin}–${crop.durationDaysMax} days).`
    : `${season} is outside the recommended sowing window (${crop.seasons.join(' / ')}) for ${crop.varietyName}.`;

  // 6. Nutrient & Organic Carbon Baseline (Weight 10%)
  const demandVal = (lvl: 'Low' | 'Moderate' | 'High') => (lvl === 'High' ? 75 : lvl === 'Moderate' ? 52 : 30);
  const nGap = Math.max(0, demandVal(crop.nutrients.nitrogen) - soil.npk.nScore);
  const pGap = Math.max(0, demandVal(crop.nutrients.phosphorus) - soil.npk.pScore);
  const kGap = Math.max(0, demandVal(crop.nutrients.potassium) - soil.npk.kScore);
  let nutrientScore = Math.max(30, Math.round(96 - (nGap * 0.45 + pGap * 0.35 + kGap * 0.25)));
  if (crop.soilNitrogenFixer) {
    nutrientScore = Math.min(100, nutrientScore + 12);
  }
  if (input.cropRotationBonus) {
    nutrientScore = Math.min(100, nutrientScore + 14);
  }
  const nutrientDetail = crop.soilNitrogenFixer
    ? `Leguminous nitrogen fixation offsets ${soil.name}'s ${soil.npk.nitrogen.toLowerCase()} baseline nitrogen.`
    : `${soil.name} NPK baseline (N: ${soil.npk.nitrogen}, P: ${soil.npk.phosphorus}, K: ${soil.npk.potassium}) vs. ${crop.varietyName} needs.`;

  const factors: CompatibilityFactor[] = [
    {
      key: 'soil',
      label: 'Soil Type & Structure',
      weight: 25,
      rawScore: soilScore,
      weightedPoints: Number(((soilScore * 25) / 100).toFixed(1)),
      status: scoreStatus(soilScore),
      detail: soilDetail,
    },
    {
      key: 'water',
      label: 'Water & Irrigation Fit',
      weight: 20,
      rawScore: waterScore,
      weightedPoints: Number(((waterScore * 20) / 100).toFixed(1)),
      status: scoreStatus(waterScore),
      detail: waterDetail,
    },
    {
      key: 'ph',
      label: 'Soil pH Alignment',
      weight: 15,
      rawScore: phScore,
      weightedPoints: Number(((phScore * 15) / 100).toFixed(1)),
      status: scoreStatus(phScore),
      detail: phDetail,
    },
    {
      key: 'temp',
      label: 'Thermal Regime',
      weight: 15,
      rawScore: tempScore,
      weightedPoints: Number(((tempScore * 15) / 100).toFixed(1)),
      status: scoreStatus(tempScore),
      detail: tempDetail,
    },
    {
      key: 'season',
      label: 'Sowing Season Fit',
      weight: 15,
      rawScore: seasonScore,
      weightedPoints: Number(((seasonScore * 15) / 100).toFixed(1)),
      status: scoreStatus(seasonScore),
      detail: seasonDetail,
    },
    {
      key: 'nutrients',
      label: 'Nutrient & Humus Baseline',
      weight: 10,
      rawScore: nutrientScore,
      weightedPoints: Number(((nutrientScore * 10) / 100).toFixed(1)),
      status: scoreStatus(nutrientScore),
      detail: nutrientDetail,
    },
  ];

  const totalScore = Math.min(
    100,
    Math.max(0, Math.round(factors.reduce((sum, f) => sum + f.weightedPoints, 0)))
  );

  let category: CompatibilityResult['category'] = 'Not Recommended';
  if (totalScore >= 80) category = 'Highly Suitable';
  else if (totalScore >= 63) category = 'Moderately Suitable';
  else if (totalScore >= 46) category = 'Marginally Suitable';

  const reasons: string[] = [];
  const problems: string[] = [];
  factors.forEach((f) => {
    if (f.rawScore >= 75) reasons.push(`${f.label}: ${f.detail}`);
    else if (f.rawScore < 60) problems.push(`${f.label}: ${f.detail}`);
  });
  if (reasons.length === 0) {
    reasons.push(`Selected parameters show limited natural alignment; targeted soil and irrigation amendments are required.`);
  }
  if (problems.length === 0) {
    problems.push('No major agronomic mismatches detected under illustrative regional baselines. Verify plot pH via local Soil Health Card.');
  }

  // Recommended soil improvements
  const soilImprovements: string[] = [];
  if (effectivePh < crop.idealPhMin) {
    soilImprovements.push(`Apply agricultural lime (dolomite) at soil-test rates to raise pH from ${effectivePh.toFixed(1)} toward ${crop.idealPhMin}.`);
  } else if (effectivePh > crop.idealPhMax) {
    soilImprovements.push(`Incorporate gypsum and well-rotted FYM/compost to buffer alkaline pH (${effectivePh.toFixed(1)}) and improve micronutrient uptake.`);
  }
  if (soil.npk.nScore < 50 && !crop.soilNitrogenFixer) {
    soilImprovements.push('Add green manure (Dhaincha/Sunhemp) or vermicompost to build organic nitrogen and microbial biomass.');
  }
  if (soilId === 'black') {
    soilImprovements.push('Adopt Broad-Bed Furrow (BBF) geometry to drain excess monsoon moisture from heavy Regur clay.');
  }
  if (soilId === 'desert' || soilId === 'red') {
    soilImprovements.push('Apply 5–8 t/ha organic compost and crop-residue mulching to increase moisture holding capacity.');
  }
  if (soilId === 'laterite' || soilId === 'mountain') {
    soilImprovements.push('Maintain contour bunds and leaf-litter mulch to arrest monsoon nutrient leaching and slope erosion.');
  }
  if (soilImprovements.length < 3) {
    soilImprovements.push('Rotate with a short-duration legume (Moong, Urad, or Chana) every alternate season to sustain organic carbon.');
  }

  // Irrigation recommendation
  let irrigationRecommendation = '';
  if (crop.category === 'Rice') {
    irrigationRecommendation =
      'Adopt Alternate Wetting and Drying (AWD) or System of Rice Intensification (SRI) rather than continuous deep flooding to cut water demand by ~25–30% and lower methane emissions.';
  } else if (irrigation === 'Flood') {
    irrigationRecommendation = `Transition from Flood to Drip or Sprinkler irrigation for ${crop.varietyName} in ${district.name} to cut evaporation waste by 35–45% and avoid root waterlogging.`;
  } else if (irrigation === 'Rainfed' && effectiveWaterMm < crop.waterReqMmMin) {
    irrigationRecommendation = `Rainfed rainfall (~${seasonalRain} mm) falls short of ${crop.varietyName} demand (${Math.round(targetMidWater)} mm avg). Add farm-pond supplemental drip or sprinkler irrigation at flowering.`;
  } else if (irrigation === 'Drip') {
    irrigationRecommendation = `Drip irrigation is well-matched for ${crop.varietyName} on ${soil.name}. Pair with straw mulching and morning scheduling for peak water-use efficiency.`;
  } else {
    irrigationRecommendation = `${irrigation} irrigation provides balanced coverage for ${crop.varietyName}. Monitor topsoil moisture at 15 cm depth before each cycle to prevent over-watering.`;
  }

  // Compute ranked alternative crops dynamically
  let alternatives: CompatibilityResult['alternatives'] = [];
  if (includeAlternatives) {
    alternatives = INDIAN_CROPS.filter((c) => c.id !== crop.id)
      .map((alt) => {
        const altEval = evaluateCompatibility(
          {
            ...input,
            crop: alt,
          },
          false
        );
        const topFactor = [...altEval.factors].sort((a, b) => b.rawScore - a.rawScore)[0];
        return {
          crop: alt,
          score: altEval.score,
          reason: `Strong ${topFactor.label.toLowerCase()} (${alt.waterDemandLevel.toLowerCase()} water demand, ${alt.seasons.join('/')}).`,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
  }

  return {
    score: totalScore,
    category,
    factors,
    reasons,
    problems,
    soilImprovements,
    irrigationRecommendation,
    alternatives,
    methodologyNote:
      'Transparent weighted model (Soil 25% + Water 20% + pH 15% + Temperature 15% + Season 15% + Nutrients 10%) using illustrative ICAR/regional baseline ranges. Intended for EVS educational decision analysis, not a substitute for plot-level lab soil tests.',
  };
}
