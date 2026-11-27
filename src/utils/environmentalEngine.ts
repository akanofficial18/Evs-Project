import { SOIL_BY_ID } from '../data/soils';
import {
  CropVariety,
  DistrictData,
  EnvironmentalMetrics,
  IrrigationMethod,
  SoilId,
} from '../types/bhumi';

export function analyzeEnvironmentalImpact(params: {
  district: DistrictData;
  soilId: SoilId;
  crop: CropVariety;
  irrigation: IrrigationMethod;
  practices?: {
    cropRotation?: boolean;
    organicCompost?: boolean;
    mulching?: boolean;
    coverCrops?: boolean;
  };
}): EnvironmentalMetrics {
  const { district, soilId, crop, irrigation } = params;
  const practices = params.practices ?? {};
  const soil = SOIL_BY_ID[soilId];

  const avgWaterMm = (crop.waterReqMmMin + crop.waterReqMmMax) / 2;

  // Water Consumption (higher score = worse consumption)
  let waterLoad = Math.min(98, Math.round((avgWaterMm / 2000) * 85));
  if (irrigation === 'Flood') waterLoad = Math.min(98, waterLoad + 16);
  if (irrigation === 'Drip') waterLoad = Math.max(12, waterLoad - 26);
  if (irrigation === 'Sprinkler') waterLoad = Math.max(18, waterLoad - 14);
  if (practices.mulching) waterLoad = Math.max(10, waterLoad - 10);

  // Groundwater Dependency
  const gwBase =
    district.groundwaterStatus === 'Over-Exploited'
      ? 86
      : district.groundwaterStatus === 'Critical'
      ? 72
      : district.groundwaterStatus === 'Semi-Critical'
      ? 52
      : 28;
  let gwDep = gwBase;
  if (irrigation === 'Rainfed') gwDep = Math.max(10, gwDep - 35);
  if (irrigation === 'Drip') gwDep = Math.max(15, gwDep - 18);
  if (crop.waterDemandLevel === 'Very High') gwDep = Math.min(98, gwDep + 14);
  if (crop.waterDemandLevel === 'Low') gwDep = Math.max(12, gwDep - 16);

  // Soil Erosion Risk
  let erosion =
    soilId === 'mountain'
      ? 76
      : soilId === 'desert'
      ? 72
      : soilId === 'laterite'
      ? 64
      : soilId === 'red'
      ? 52
      : 38;
  if (irrigation === 'Flood') erosion = Math.min(95, erosion + 14);
  if (practices.mulching) erosion = Math.max(12, erosion - 18);
  if (practices.coverCrops) erosion = Math.max(10, erosion - 16);

  // Fertilizer Demand
  const nutrientWeight =
    (crop.nutrients.nitrogen === 'High' ? 34 : crop.nutrients.nitrogen === 'Moderate' ? 22 : 10) +
    (crop.nutrients.phosphorus === 'High' ? 28 : crop.nutrients.phosphorus === 'Moderate' ? 18 : 10) +
    (crop.nutrients.potassium === 'High' ? 24 : crop.nutrients.potassium === 'Moderate' ? 15 : 8);
  let fertDemand = crop.soilNitrogenFixer ? Math.max(18, nutrientWeight - 22) : nutrientWeight;
  if (practices.organicCompost) fertDemand = Math.max(12, fertDemand - 18);
  if (practices.cropRotation) fertDemand = Math.max(12, fertDemand - 12);

  // Soil Fertility Trajectory (higher = better)
  let fertility = Math.round(soil.organicCarbonValue * 35 + 42);
  if (crop.soilNitrogenFixer) fertility = Math.min(96, fertility + 16);
  if (crop.waterDemandLevel === 'Very High' && irrigation === 'Flood') fertility = Math.max(25, fertility - 16);
  if (practices.organicCompost) fertility = Math.min(98, fertility + 14);
  if (practices.cropRotation) fertility = Math.min(98, fertility + 10);

  // Crop Diversity Potential (higher = better)
  let diversity = crop.seasons.length >= 2 ? 78 : 64;
  if (crop.durationDaysMax > 250) diversity = 42; // annual monocrop reduces seasonal rotation slots
  if (practices.cropRotation) diversity = Math.min(96, diversity + 18);
  if (practices.coverCrops) diversity = Math.min(96, diversity + 10);

  // Soil Degradation Risk (higher = worse)
  const degradation = Math.min(
    95,
    Math.max(12, Math.round((erosion * 0.35 + waterLoad * 0.25 + fertDemand * 0.25 + (100 - fertility) * 0.15)))
  );

  // Composite Sustainability Score (0-100, higher = more sustainable)
  const sustainabilityScore = Math.min(
    98,
    Math.max(
      18,
      Math.round(
        (100 - waterLoad) * 0.24 +
          (100 - gwDep) * 0.2 +
          (100 - erosion) * 0.16 +
          fertility * 0.16 +
          (100 - fertDemand) * 0.12 +
          diversity * 0.12
      )
    )
  );

  const riskLevel = (val: number): 'Low' | 'Moderate' | 'High' =>
    val >= 65 ? 'High' : val >= 40 ? 'Moderate' : 'Low';

  const comparisonSeries = [
    {
      metric: 'Water Efficiency',
      conventional: Math.max(18, 100 - Math.min(95, waterLoad + 22)),
      sustainable: Math.min(95, 100 - Math.max(12, waterLoad - 24)),
    },
    {
      metric: 'Soil Organic Carbon',
      conventional: Math.max(25, fertility - 18),
      sustainable: Math.min(96, fertility + 18),
    },
    {
      metric: 'Aquifer Protection',
      conventional: Math.max(15, 100 - Math.min(96, gwDep + 16)),
      sustainable: Math.min(94, 100 - Math.max(14, gwDep - 22)),
    },
    {
      metric: 'Erosion Control',
      conventional: Math.max(20, 100 - Math.min(92, erosion + 14)),
      sustainable: Math.min(95, 100 - Math.max(10, erosion - 24)),
    },
    {
      metric: 'Low Synthetic Input',
      conventional: Math.max(20, 100 - Math.min(94, fertDemand + 18)),
      sustainable: Math.min(94, 100 - Math.max(14, fertDemand - 22)),
    },
    {
      metric: 'Biodiversity Index',
      conventional: Math.max(24, diversity - 20),
      sustainable: Math.min(95, diversity + 18),
    },
  ];

  const recommendations = [
    {
      title: 'Legume-Cereal Crop Rotation',
      category: 'Soil Fertility',
      impact: '+14–22% biological nitrogen & pest break',
      action: `Follow ${crop.varietyName} with short-duration Moong, Urad, or Chana to rebuild soil nitrogen naturally.`,
    },
    {
      title: 'Precision Drip Irrigation & Scheduling',
      category: 'Water Conservation',
      impact: '35–50% water savings vs. flood furrows',
      action: `Deliver root-zone moisture directly in ${soil.name} to curb evaporation and protect ${district.name} groundwater (${district.groundwaterStatus}).`,
    },
    {
      title: 'Organic Compost & Vermicompost',
      category: 'Carbon Sequestration',
      impact: '+0.2–0.4% topsoil organic carbon over 3 cycles',
      action: 'Incorporate farmyard manure and decomposed crop residue instead of burning stubble.',
    },
    {
      title: 'Surface Mulching (Straw / Bio-Mulch)',
      category: 'Microclimate Buffer',
      impact: '-25% surface evaporation & cooler root zone',
      action: 'Maintain 5–7 cm organic mulch between rows to suppress weeds and cushion monsoon raindrop splash.',
    },
    {
      title: 'Seasonal Cover Crops (Dhaincha / Cowpea)',
      category: 'Erosion Prevention',
      impact: 'Up to 60% reduction in topsoil runoff',
      action: 'Keep bare soil shielded during pre-monsoon and summer fallow periods.',
    },
    {
      title: 'Contour Bunding & Farm Ponds',
      category: 'Soil Conservation',
      impact: 'Captures peak storm runoff for dry-spell recharge',
      action: `Install field bunds and percolation trenches tailored to ${soil.name} drainage (${soil.drainage.split(';')[0]}).`,
    },
  ];

  return {
    sustainabilityScore,
    erosionRisk: {
      level: riskLevel(erosion),
      score: erosion,
      reason: `${soil.name} slope/texture exposure under ${irrigation} water management.`,
    },
    waterConsumption: {
      level: riskLevel(waterLoad),
      litersPerKgIndex: waterLoad,
      reason: `${crop.varietyName} requires ~${crop.waterReqMmMin}–${crop.waterReqMmMax} mm seasonal moisture.`,
    },
    groundwaterDependency: {
      level: riskLevel(gwDep),
      score: gwDep,
      reason: `${district.name} aquifer baseline is classified as ${district.groundwaterStatus}.`,
    },
    soilFertility: {
      level: fertility >= 70 ? 'Strong' : fertility >= 48 ? 'Balanced' : 'Depleting',
      score: fertility,
      reason: crop.soilNitrogenFixer
        ? `${crop.varietyName} actively fixes nitrogen and supports long-term humus balance.`
        : `Requires organic carbon replenishment on ${soil.name} (${soil.organicCarbonPercent} OC).`,
    },
    fertilizerDemand: {
      level: riskLevel(fertDemand),
      score: fertDemand,
      reason: crop.nutrients.summary,
    },
    cropDiversityPotential: {
      level: diversity >= 72 ? 'High' : diversity >= 52 ? 'Moderate' : 'Low',
      score: diversity,
      reason: `${crop.durationDaysMin}–${crop.durationDaysMax} day crop cycle across ${crop.seasons.join(' / ')} windows.`,
    },
    degradationRisk: {
      level: riskLevel(degradation),
      score: degradation,
      reason: 'Composite of erosion exposure, nutrient extraction, and waterlogging/salinity pressure.',
    },
    comparisonSeries,
    recommendations,
    assumptions: [
      'Sustainability index weights: Water efficiency (24%), Aquifer protection (20%), Erosion control (16%), Soil fertility (16%), Low synthetic input (12%), Crop diversity (12%).',
      'Conventional baseline assumes open furrow/flood irrigation, monocropping, and mineral-only NPK dosing.',
      'Sustainable scenario models micro-irrigation, legume rotation, compost amendment, and organic surface mulch.',
      'All indicators represent transparent EVS scenario modeling rather than measured farm carbon audits.',
    ],
  };
}
