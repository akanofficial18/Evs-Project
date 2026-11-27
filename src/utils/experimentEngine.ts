import {
  CropVariety,
  DistrictData,
  IrrigationMethod,
  Season,
  SoilId,
} from '../types/bhumi';
import { evaluateCompatibility } from './compatibilityEngine';
import { analyzeEnvironmentalImpact } from './environmentalEngine';

export type ExperimentId = 'exp-a' | 'exp-b' | 'exp-c' | 'exp-d' | 'exp-e';

export interface ExperimentDefinition {
  id: ExperimentId;
  code: string;
  title: string;
  question: string;
  perturbationLabel: string;
  summary: string;
}

export interface ExperimentOutcome {
  id: ExperimentId;
  baselineSuitability: number;
  scenarioSuitability: number;
  suitabilityDelta: number;
  baselinePlantHealth: number;
  scenarioPlantHealth: number;
  plantHealthDelta: number;
  baselineWaterNeedMm: number;
  scenarioWaterNeedMm: number;
  waterNeedDeltaPct: number;
  baselineSustainability: number;
  scenarioSustainability: number;
  sustainabilityDelta: number;
  keyObservations: string[];
  mitigationSteps: string[];
  simulatorPatch: {
    moisture: number;
    rainfall: number;
    irrigation: IrrigationMethod;
    temperatureC: number;
    nutrientLevel: 'low' | 'optimal' | 'rich';
  };
  chartComparison: {
    indicator: string;
    Baseline: number;
    Scenario: number;
  }[];
}

export const EXPERIMENTS: ExperimentDefinition[] = [
  {
    id: 'exp-a',
    code: 'Experiment A',
    title: 'Monsoon Deficit Simulation',
    question: 'What happens when rainfall decreases by 20%?',
    perturbationLabel: 'Rainfall −20% · Evapotranspiration +8%',
    summary:
      'Models a weak Indian monsoon year with 20% lower seasonal precipitation and elevated topsoil moisture draw-down.',
  },
  {
    id: 'exp-b',
    code: 'Experiment B',
    title: 'Climate Warming Stress Test',
    question: 'What happens when temperature increases by 2°C?',
    perturbationLabel: 'Mean Temperature +2.0°C · Moisture −10%',
    summary:
      'Evaluates crop thermal ceiling exceedance, accelerated crop evaporation, and heat stress during flowering stages.',
  },
  {
    id: 'exp-c',
    code: 'Experiment C',
    title: 'Soil Moisture Depletion',
    question: 'What happens when soil moisture decreases significantly?',
    perturbationLabel: 'Root-Zone Moisture −30% · Drought Stress',
    summary:
      'Simulates extended dry spells between showers or delayed canal release on root vigor and nutrient mobility.',
  },
  {
    id: 'exp-d',
    code: 'Experiment D',
    title: 'Excessive Irrigation & Waterlogging',
    question: 'What happens when excessive flood irrigation is applied?',
    perturbationLabel: 'Flood Over-Irrigation · Moisture 94% · Runoff +',
    summary:
      'Examines root hypoxia, nutrient leaching, groundwater stress, and secondary salinity caused by over-watering.',
  },
  {
    id: 'exp-e',
    code: 'Experiment E',
    title: 'Sustainable Legume Crop Rotation',
    question: 'What happens when crop rotation & organic mulching are introduced?',
    perturbationLabel: 'Legume Rotation + Organic Mulch + Drip Efficiency',
    summary:
      'Models regenerative EVS farming practices integrating nitrogen-fixing pulses, compost, and precision moisture retention.',
  },
];

export function runExperimentScenario(params: {
  experimentId: ExperimentId;
  district: DistrictData;
  soilId: SoilId;
  crop: CropVariety;
  season: Season;
  irrigation: IrrigationMethod;
}): ExperimentOutcome {
  const { experimentId, district, soilId, crop, season, irrigation } = params;

  const baseEval = evaluateCompatibility(
    { district, soilId, crop, season, irrigation },
    false
  );
  const baseEnv = analyzeEnvironmentalImpact({
    district,
    soilId,
    crop,
    irrigation,
  });

  const baseWaterNeed = Math.round((crop.waterReqMmMin + crop.waterReqMmMax) / 2);
  const baseHealth = Math.min(98, Math.max(25, Math.round(baseEval.score * 0.92 + 6)));
  const baseMoisture = district.soilMoistureBaseline;
  const baseTemp = Number((district.avgTempC + (season === 'Rabi' ? -4.5 : season === 'Zaid' ? 4.2 : 0.8)).toFixed(1));

  let scenEval = baseEval;
  let scenEnv = baseEnv;
  let scenWaterNeed = baseWaterNeed;
  let scenHealth = baseHealth;
  let keyObservations: string[] = [];
  let mitigationSteps: string[] = [];
  let simulatorPatch: ExperimentOutcome['simulatorPatch'] = {
    moisture: baseMoisture,
    rainfall: 48,
    irrigation,
    temperatureC: baseTemp,
    nutrientLevel: 'optimal',
  };

  if (experimentId === 'exp-a') {
    const reducedRain = Math.round(district.annualRainfallMm * 0.8);
    const reducedMoisture = Math.max(15, baseMoisture - 16);
    scenEval = evaluateCompatibility(
      {
        district,
        soilId,
        crop,
        season,
        irrigation,
        overrideRainfallMm: reducedRain,
        overrideMoisturePct: reducedMoisture,
      },
      false
    );
    scenWaterNeed = Math.round(baseWaterNeed * 1.12);
    const droughtPenalty = crop.droughtTolerance === 'High' ? 6 : crop.droughtTolerance === 'Moderate' ? 14 : 24;
    scenHealth = Math.max(18, baseHealth - droughtPenalty);
    scenEnv = analyzeEnvironmentalImpact({
      district: { ...district, annualRainfallMm: reducedRain },
      soilId,
      crop,
      irrigation,
    });
    keyObservations = [
      `Effective annual rainfall drops from ${district.annualRainfallMm} mm to ${reducedRain} mm (−20%).`,
      `${crop.varietyName} has ${crop.droughtTolerance.toLowerCase()} drought tolerance, shifting simulated vigor to ${scenHealth}%.`,
      'Supplemental irrigation demand rises by ~12% to offset drier topsoil and higher evaporative draw.',
    ];
    mitigationSteps = [
      'Switch to drip irrigation paired with 5 cm organic straw mulch to cut evaporation.',
      'Harvest early monsoon runoff into on-farm lined ponds for flowering-stage life-saving irrigation.',
      'Consider drought-resilient millets (Bajra/Jowar) or short-duration pulses in deficit seasons.',
    ];
    simulatorPatch = {
      moisture: reducedMoisture,
      rainfall: 18,
      irrigation,
      temperatureC: baseTemp + 0.8,
      nutrientLevel: 'optimal',
    };
  } else if (experimentId === 'exp-b') {
    const hotterTemp = Number((baseTemp + 2.0).toFixed(1));
    const drierMoisture = Math.max(18, baseMoisture - 10);
    scenEval = evaluateCompatibility(
      {
        district,
        soilId,
        crop,
        season,
        irrigation,
        overrideTempC: hotterTemp,
        overrideMoisturePct: drierMoisture,
      },
      false
    );
    scenWaterNeed = Math.round(baseWaterNeed * 1.16);
    const overCeiling = hotterTemp > crop.tempMaxC;
    scenHealth = Math.max(18, baseHealth - (overCeiling ? 22 : 9));
    scenEnv = analyzeEnvironmentalImpact({
      district,
      soilId,
      crop,
      irrigation,
    });
    keyObservations = [
      `Seasonal mean temperature climbs from ${baseTemp}°C to ${hotterTemp}°C (crop upper limit: ${crop.tempMaxC}°C).`,
      overCeiling
        ? `Exceeding ${crop.tempMaxC}°C triggers modelled flowering heat stress and pollen viability loss.`
        : `While still inside the thermal ceiling, higher vapor pressure deficit elevates evapotranspiration by ~16%.`,
      'Organic carbon decomposition speeds up in warmer bare soils unless insulated with mulch.',
    ];
    mitigationSteps = [
      'Advance sowing window by 10–14 days so grain filling finishes before peak terminal heat.',
      'Use living cover crops or residue mulching to reduce topsoil temperature by 2–4°C.',
      'Select heat-tolerant indigenous varieties (Lokwan wheat, Maldandi jowar, or Bajra).',
    ];
    simulatorPatch = {
      moisture: drierMoisture,
      rainfall: 25,
      irrigation,
      temperatureC: hotterTemp,
      nutrientLevel: 'optimal',
    };
  } else if (experimentId === 'exp-c') {
    const lowMoisture = Math.max(12, baseMoisture - 30);
    scenEval = evaluateCompatibility(
      {
        district,
        soilId,
        crop,
        season,
        irrigation,
        overrideMoisturePct: lowMoisture,
      },
      false
    );
    scenWaterNeed = Math.round(baseWaterNeed * 1.24);
    const stressDrop = crop.droughtTolerance === 'High' ? 12 : 28;
    scenHealth = Math.max(15, baseHealth - stressDrop);
    scenEnv = analyzeEnvironmentalImpact({
      district,
      soilId,
      crop,
      irrigation,
    });
    keyObservations = [
      `Topsoil available moisture plunges from ${baseMoisture}% to ${lowMoisture}%, approaching permanent wilting thresholds for shallow roots.`,
      'Nutrient transport (especially nitrate and potassium diffusion) slows sharply in dry soil pores.',
      `Simulated plant canopy health declines by ${baseHealth - scenHealth} points with visible wilting and leaf rolling.`,
    ];
    mitigationSteps = [
      'Apply compost/FYM to increase soil organic carbon and water-holding sponge capacity.',
      'Implement soil moisture sensing (tensiometer or capacitance probes) before scheduling drip pulses.',
      'Practice zero-tillage residue retention to prevent capillary moisture escape.',
    ];
    simulatorPatch = {
      moisture: lowMoisture,
      rainfall: 5,
      irrigation: 'Rainfed',
      temperatureC: baseTemp + 1.5,
      nutrientLevel: 'low',
    };
  } else if (experimentId === 'exp-d') {
    scenEval = evaluateCompatibility(
      {
        district,
        soilId,
        crop,
        season,
        irrigation: 'Flood',
        overrideMoisturePct: 94,
        overrideRainfallMm: Math.round(district.annualRainfallMm * 1.25),
      },
      false
    );
    scenWaterNeed = Math.round(baseWaterNeed * 1.58);
    const hypoxiaPenalty =
      crop.waterloggingTolerance === 'High' ? 4 : crop.waterloggingTolerance === 'Moderate' ? 16 : 30;
    scenHealth = Math.max(20, baseHealth - hypoxiaPenalty);
    scenEnv = analyzeEnvironmentalImpact({
      district,
      soilId,
      crop,
      irrigation: 'Flood',
    });
    keyObservations = [
      'Excessive flood irrigation pushes soil saturation to ~94%, displacing soil air oxygen from root pores.',
      `Groundwater extraction and runoff waste surge by ~58%, pulling sustainability down to ${scenEnv.sustainabilityScore}/100.`,
      crop.waterloggingTolerance === 'Low'
        ? `${crop.varietyName} is sensitive to standing water, leading to chlorosis, root rot risk, and nitrogen leaching.`
        : `${crop.varietyName} tolerates wet feet better, yet excess flooding still causes nitrate leaching and methane emissions.`,
    ];
    mitigationSteps = [
      'Replace open flood channels with drip or alternate-furrow irrigation immediately.',
      'Construct raised broad-bed furrows (BBF) with perimeter drainage trenches on clay soils.',
      'Adopt Alternate Wetting and Drying (AWD) for paddy plots to prevent anaerobic stagnation.',
    ];
    simulatorPatch = {
      moisture: 94,
      rainfall: 85,
      irrigation: 'Flood',
      temperatureC: baseTemp - 1,
      nutrientLevel: 'low',
    };
  } else {
    // Experiment E: Crop rotation + organic mulch + drip
    const improvedMoisture = Math.min(74, Math.max(58, baseMoisture + 8));
    scenEval = evaluateCompatibility(
      {
        district,
        soilId,
        crop,
        season,
        irrigation: irrigation === 'Flood' ? 'Drip' : irrigation,
        overrideMoisturePct: improvedMoisture,
        cropRotationBonus: true,
      },
      false
    );
    scenWaterNeed = Math.round(baseWaterNeed * 0.78);
    scenHealth = Math.min(98, baseHealth + 11);
    scenEnv = analyzeEnvironmentalImpact({
      district,
      soilId,
      crop,
      irrigation: irrigation === 'Flood' ? 'Drip' : irrigation,
      practices: {
        cropRotation: true,
        organicCompost: true,
        mulching: true,
        coverCrops: true,
      },
    });
    keyObservations = [
      'Integrating legume rotation (Moong/Tur/Chana) with organic mulching raises compatibility and root-zone humus.',
      'Effective water demand drops ~22% through reduced soil evaporation and stronger soil aggregate structure.',
      `Environmental sustainability jumps from ${baseEnv.sustainabilityScore} to ${scenEnv.sustainabilityScore}/100 with lower synthetic urea dependency.`,
    ];
    mitigationSteps = [
      'Alternate cereal or cash crops with nitrogen-fixing Indian pulses every 2nd season.',
      'Return chopped harvest residue as surface mulch alongside 5 t/ha compost.',
      'Pair biological nitrogen fixation with drip fertigation for maximum long-term resilience.',
    ];
    simulatorPatch = {
      moisture: improvedMoisture,
      rainfall: 42,
      irrigation: 'Drip',
      temperatureC: baseTemp,
      nutrientLevel: 'rich',
    };
  }

  return {
    id: experimentId,
    baselineSuitability: baseEval.score,
    scenarioSuitability: scenEval.score,
    suitabilityDelta: scenEval.score - baseEval.score,
    baselinePlantHealth: baseHealth,
    scenarioPlantHealth: scenHealth,
    plantHealthDelta: scenHealth - baseHealth,
    baselineWaterNeedMm: baseWaterNeed,
    scenarioWaterNeedMm: scenWaterNeed,
    waterNeedDeltaPct: Math.round(((scenWaterNeed - baseWaterNeed) / baseWaterNeed) * 100),
    baselineSustainability: baseEnv.sustainabilityScore,
    scenarioSustainability: scenEnv.sustainabilityScore,
    sustainabilityDelta: scenEnv.sustainabilityScore - baseEnv.sustainabilityScore,
    keyObservations,
    mitigationSteps,
    simulatorPatch,
    chartComparison: [
      { indicator: 'Crop Suitability', Baseline: baseEval.score, Scenario: scenEval.score },
      { indicator: 'Simulated Vigor', Baseline: baseHealth, Scenario: scenHealth },
      { indicator: 'Sustainability', Baseline: baseEnv.sustainabilityScore, Scenario: scenEnv.sustainabilityScore },
      {
        indicator: 'Water Efficiency',
        Baseline: Math.max(15, 100 - baseEnv.waterConsumption.litersPerKgIndex),
        Scenario: Math.max(15, 100 - scenEnv.waterConsumption.litersPerKgIndex),
      },
    ],
  };
}
