import { CROP_BY_ID } from '../data/crops';
import { ALL_DISTRICTS } from '../data/regions';
import { SOIL_BY_ID, USER_SOIL_BY_ID } from '../data/soils';
import {
  AreaUnit,
  CropVariety,
  DistrictData,
  FarmProfile,
  FarmingRecommendations,
  SimulatorState,
  SoilTestReport,
  WeatherSnapshot,
} from '../types/bhumi';

export function convertAreaToAcres(area: number, unit: AreaUnit): number {
  const safe = Number.isFinite(area) && area > 0 ? area : 1;
  return unit === 'hectares' ? safe * 2.47105 : safe;
}

export function formatAreaSummary(area: number, unit: AreaUnit): string {
  const safe = Number.isFinite(area) && area > 0 ? area : 1;
  const acres = convertAreaToAcres(safe, unit);
  const sqMeters = Math.round(acres * 4046.86);
  return `${safe} ${unit === 'acres' ? (safe === 1 ? 'acre' : 'acres') : safe === 1 ? 'hectare' : 'hectares'} (${sqMeters.toLocaleString()} m²)`;
}

export function findNearestDistrict(lat: number, lng: number): DistrictData {
  let best = ALL_DISTRICTS[0];
  let bestDist = Infinity;
  for (const d of ALL_DISTRICTS) {
    const dist = Math.hypot(d.lat - lat, d.lng - lng);
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best;
}

export function matchLocalDistrictByName(query: string): DistrictData | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const direct = ALL_DISTRICTS.find(
    (d) =>
      d.name.toLowerCase().includes(q) ||
      d.stateId.toLowerCase().includes(q) ||
      q.includes(d.name.split(' ')[0].toLowerCase())
  );
  return direct ?? null;
}

export function parseSoilTestText(content: string, fileName: string): SoilTestReport {
  const report: SoilTestReport = {
    fileName,
    uploadedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };

  try {
    const json = JSON.parse(content);
    if (typeof json === 'object' && json !== null) {
      if (typeof json.ph === 'number') report.ph = json.ph;
      if (typeof json.pH === 'number') report.ph = json.pH;
      if (typeof json.organicCarbon === 'number') report.organicCarbonPct = json.organicCarbon;
      if (typeof json.organic_carbon === 'number') report.organicCarbonPct = json.organic_carbon;
      const norm = (val: unknown): 'Low' | 'Medium' | 'High' | undefined => {
        if (typeof val !== 'string') return undefined;
        const v = val.toLowerCase();
        if (v.includes('low')) return 'Low';
        if (v.includes('high')) return 'High';
        if (v.includes('med') || v.includes('opt')) return 'Medium';
        return undefined;
      };
      report.nitrogenStatus = norm(json.nitrogen ?? json.N ?? json.n);
      report.phosphorusStatus = norm(json.phosphorus ?? json.P ?? json.p);
      report.potassiumStatus = norm(json.potassium ?? json.K ?? json.k);
      if (typeof json.notes === 'string') report.notes = json.notes;
      return report;
    }
  } catch {
    // Fall through to plain-text / CSV key-value regex matching
  }

  const phMatch = content.match(/\bph\b\s*[:=,\s]+\s*(\d+(?:\.\d+)?)/i);
  if (phMatch) {
    const val = parseFloat(phMatch[1]);
    if (val >= 3 && val <= 10.5) report.ph = Number(val.toFixed(1));
  }

  const ocMatch = content.match(/(?:organic\s*carbon|oc)\s*[:=,\s]+\s*(\d+(?:\.\d+)?)/i);
  if (ocMatch) {
    const val = parseFloat(ocMatch[1]);
    if (val >= 0 && val <= 10) report.organicCarbonPct = Number(val.toFixed(2));
  }

  const extractLevel = (regex: RegExp): 'Low' | 'Medium' | 'High' | undefined => {
    const m = content.match(regex);
    if (!m) return undefined;
    const w = m[1].toLowerCase();
    if (w.startsWith('l')) return 'Low';
    if (w.startsWith('h')) return 'High';
    return 'Medium';
  };

  report.nitrogenStatus = extractLevel(/\bnitrogen\b\s*[:=,\s]+\s*(low|medium|moderate|high)/i);
  report.phosphorusStatus = extractLevel(/\bphosphorus\b\s*[:=,\s]+\s*(low|medium|moderate|high)/i);
  report.potassiumStatus = extractLevel(/\bpotassium\b\s*[:=,\s]+\s*(low|medium|moderate|high)/i);

  return report;
}

export function buildFarmingRecommendations(params: {
  farm: FarmProfile;
  simState: SimulatorState;
  weather: WeatherSnapshot;
  district: DistrictData;
}): FarmingRecommendations {
  const { farm, simState, weather, district } = params;
  const crop: CropVariety = CROP_BY_ID[simState.cropId] ?? CROP_BY_ID[farm.primaryCropId] ?? CROP_BY_ID['rice-indrayani'];
  const effectiveSoilChoice = simState.soilChoice ?? farm.soilChoice;
  const userSoilOpt = USER_SOIL_BY_ID[effectiveSoilChoice] ?? USER_SOIL_BY_ID['unknown'];
  const soilProfile = SOIL_BY_ID[simState.soilId] ?? SOIL_BY_ID[userSoilOpt.mappedSoilId];
  const report = farm.soilTestReport;

  const isUnknownSoil = effectiveSoilChoice === 'unknown';
  const hasLabPh = typeof report?.ph === 'number';
  const effectivePh = hasLabPh ? report!.ph! : simState.soilPh;
  const acres = convertAreaToAcres(farm.landArea, farm.areaUnit);

  // 1. Suitability summary in plain words
  const soilGood = isUnknownSoil ? true : crop.suitableSoils.includes(soilProfile.id);
  const tempGood = weather.temperatureC >= crop.tempMinC - 2 && weather.temperatureC <= crop.tempMaxC + 2;
  const phGood = effectivePh >= crop.idealPhMin - 0.3 && effectivePh <= crop.idealPhMax + 0.3;

  let suitabilitySummary = `${crop.varietyName} is a strong match for ${farm.resolvedLocationName || district.name}`;
  if (isUnknownSoil) {
    suitabilitySummary = `${crop.varietyName} can grow in your region, though checking your exact soil texture will make watering and care much more accurate.`;
  } else if (!soilGood && !phGood) {
    suitabilitySummary = `${crop.varietyName} may face soil and pH stress in ${userSoilOpt.label} unless you add compost and adjust drainage.`;
  } else if (!soilGood) {
    suitabilitySummary = `${crop.varietyName} is not a traditional first match for ${userSoilOpt.label}, so careful watering and organic matter will help.`;
  } else if (!tempGood) {
    suitabilitySummary = `Current weather (${weather.temperatureC}°C) is outside ${crop.varietyName}'s ideal ${crop.tempMinC}–${crop.tempMaxC}°C comfort zone.`;
  }

  // 2. What does my crop need?
  const waterWord =
    crop.waterDemandLevel === 'Low'
      ? 'light, spaced-out watering'
      : crop.waterDemandLevel === 'Moderate'
      ? 'regular moderate watering'
      : 'steady, plentiful moisture';
  const cropNeeds = `${crop.varietyName} prefers ${crop.tempMinC}–${crop.tempMaxC}°C warmth, ${waterWord}, and ${
    crop.plantKind === 'Tree' ? 'wide orchard spacing' : 'well-prepared beds'
  } (${crop.spacingLabel}). ${crop.beginnerTip}`;

  // 3. Does my soil need improvement?
  const soilActions: string[] = [];
  if (isUnknownSoil) {
    soilActions.push('Do a 2-minute jar test (shake soil + water in a clear jar) to see if your land is mostly sandy, clay, or loamy.');
  }
  if (!hasLabPh) {
    soilActions.push('Your exact soil pH is not measured yet — get a basic Soil Health Card or pH strip test before applying lime or gypsum.');
  } else if (effectivePh < crop.idealPhMin) {
    soilActions.push(`Your tested soil pH (${effectivePh.toFixed(1)}) is acidic for ${crop.varietyName}. Mix in agricultural lime and compost to raise it gently.`);
  } else if (effectivePh > crop.idealPhMax) {
    soilActions.push(`Your tested soil pH (${effectivePh.toFixed(1)}) is alkaline for ${crop.varietyName}. Add well-rotted compost or gypsum to help roots absorb nutrients.`);
  }

  if (effectiveSoilChoice === 'sandy' || soilProfile.id === 'desert') {
    soilActions.push('Add farmyard manure, compost, and dry straw mulch so sandy soil holds water longer instead of drying out.');
  } else if (effectiveSoilChoice === 'black' || effectiveSoilChoice === 'clay' || soilProfile.id === 'black') {
    soilActions.push('Make raised beds or shallow drainage furrows so heavy clay does not drown roots during heavy rain.');
  } else if (soilProfile.id === 'red' || soilProfile.id === 'laterite') {
    soilActions.push('Mix in compost or green leaf manure before planting to boost moisture holding and prevent nutrient washout.');
  } else {
    soilActions.push('Mix in 2–3 tons of compost or well-rotted cow dung per acre before sowing to keep topsoil soft and alive.');
  }

  const soilNeeded = isUnknownSoil || !phGood || simState.nutrientLevel === 'low' || !soilGood;
  const soilImprovement = {
    needed: soilNeeded,
    summary: isUnknownSoil
      ? 'Soil type is unknown — add general organic compost first and run a quick texture/pH check.'
      : soilNeeded
      ? `${userSoilOpt.label} will benefit from organic compost and simple bed preparation for ${crop.varietyName}.`
      : `${userSoilOpt.label} is naturally well-suited for ${crop.varietyName}; light organic compost keeps it healthy.`,
    actions: soilActions,
  };

  // 4. How much water is estimated to be required?
  const midSeasonalMm = (crop.waterReqMmMin + crop.waterReqMmMax) / 2;
  const durationDays = Math.max(60, (crop.durationDaysMin + crop.durationDaysMax) / 2);
  const dailyMmNeeded = midSeasonalMm / durationDays;
  // Adjust slightly for recent/forecast rainfall & soil retention
  const forecastRain7d = weather.forecast.reduce((sum, d) => sum + d.rainMm, 0);
  const dailyRainAvg = forecastRain7d / 7;
  const netDailyMm = Math.max(0.8, dailyMmNeeded - dailyRainAvg * 0.65);
  // 1 mm on 1 acre (4046.86 m2) = 4,047 liters
  const dailyLiters = Math.round(netDailyMm * 4047 * acres);
  const weeklyFreq =
    effectiveSoilChoice === 'sandy'
      ? 'Every 3–4 days (sandy soil drains fast)'
      : effectiveSoilChoice === 'black' || effectiveSoilChoice === 'clay'
      ? 'Every 7–10 days (clay holds moisture longer)'
      : 'Every 5–7 days depending on heat';

  const waterEstimate = {
    dailyLitersForFarm: `~${dailyLiters.toLocaleString()} liters/day estimated across ${farm.landArea} ${farm.areaUnit}`,
    weeklySchedule:
      forecastRain7d > 25
        ? `Rain (~${forecastRain7d.toFixed(0)} mm expected over 7 days) will cover most moisture needs — check topsoil before watering.`
        : `${weeklyFreq}. ${simState.moisture < 30 ? 'Soil looks dry right now — water soon.' : simState.moisture > 82 ? 'Soil is very wet — pause watering.' : ''}`.trim(),
    methodTip:
      crop.category === 'Rice'
        ? 'Keep soil moist rather than deeply flooded all week to save ~25% water.'
        : simState.irrigation === 'Drip'
        ? 'Drip lines save 35–45% water compared to open flood channels.'
        : 'Switching to drip or sprinkler irrigation saves water and prevents root waterlogging.',
  };

  // 5. Which fertilizer or nutrients may be needed? (Strict rule: never guess exact chemical kg if missing!)
  const hasLabNpk = Boolean(report?.nitrogenStatus || report?.phosphorusStatus || report?.potassiumStatus);
  const highNeeds: string[] = [];
  if (crop.nutrients.nitrogen === 'High') highNeeds.push('Nitrogen (for leafy growth)');
  if (crop.nutrients.phosphorus === 'High') highNeeds.push('Phosphorus (for strong roots)');
  if (crop.nutrients.potassium === 'High') highNeeds.push('Potassium (for grain/fruit quality)');

  const whatToTest: string[] = [];
  if (!hasLabNpk) whatToTest.push('Available Nitrogen (N), Phosphorus (P), and Potassium (K)');
  if (!hasLabPh) whatToTest.push('Topsoil pH (acidity / alkalinity)');
  if (typeof report?.organicCarbonPct !== 'number') whatToTest.push('Organic Carbon %');
  if (isUnknownSoil) whatToTest.push('Soil Texture (sand / silt / clay balance)');

  const fertilizerGuidance = hasLabNpk
    ? {
        isEstimatedOnly: false,
        summary: `Based on your uploaded soil report (N: ${report?.nitrogenStatus ?? 'unlisted'}, P: ${report?.phosphorusStatus ?? 'unlisted'}, K: ${report?.potassiumStatus ?? 'unlisted'}), focus on ${
          report?.nitrogenStatus === 'Low' && !crop.soilNitrogenFixer
            ? 'adding nitrogen-rich compost or split urea'
            : report?.phosphorusStatus === 'Low'
            ? 'basal phosphorus (DAP/bone meal) near roots'
            : 'balanced organic compost to maintain fertility'
        }.`,
        whatToTest,
      }
    : {
        isEstimatedOnly: true,
        summary: crop.soilNitrogenFixer
          ? `${crop.varietyName} naturally makes its own nitrogen in the roots. Because your actual soil NPK is not tested yet, start with compost rather than guessing chemical fertilizer quantities.`
          : `${crop.varietyName} generally needs ${
              highNeeds.length > 0 ? highNeeds.join(' and ') : 'balanced moderate nutrients'
            }. Because we do not have your soil test report, we cannot give exact fertilizer bag weights — start with organic compost and test your soil before buying chemical fertilizers.`,
        whatToTest,
      };

  // 6. What should I do next?
  const nextSteps: string[] = [];
  if (whatToTest.length > 0) {
    nextSteps.push(
      `Collect a small handful of soil from 4–5 spots in your field for a free/low-cost Krishi Vigyan Kendra (KVK) Soil Health Card test (${whatToTest.slice(0, 2).join(' & ')}).`
    );
  }
  nextSteps.push(
    `Prepare planting layout at ${crop.spacingLabel} and mix compost into the top layer of soil before sowing.`
  );
  if (simState.moisture < 28) {
    nextSteps.push('Lightly pre-water the soil so moisture reaches ~50–65% before planting seeds or saplings.');
  } else if (simState.moisture > 82) {
    nextSteps.push('Open shallow drainage channels so excess water drains away from young roots.');
  } else {
    nextSteps.push(
      `Watch the 7-day forecast (${weather.condition}, ${weather.temperatureC}°C) and test different rainfall or moisture scenarios in the 3D Simulator.`
    );
  }

  // 7. Clear 4-bucket data provenance
  const measured: string[] = [];
  if (report) {
    if (typeof report.ph === 'number') measured.push(`Soil pH: ${report.ph} (from ${report.fileName})`);
    if (report.nitrogenStatus) measured.push(`Nitrogen: ${report.nitrogenStatus} (from ${report.fileName})`);
    if (report.phosphorusStatus) measured.push(`Phosphorus: ${report.phosphorusStatus} (from ${report.fileName})`);
    if (report.potassiumStatus) measured.push(`Potassium: ${report.potassiumStatus} (from ${report.fileName})`);
    if (typeof report.organicCarbonPct === 'number') {
      measured.push(`Organic Carbon: ${report.organicCarbonPct}% (from ${report.fileName})`);
    }
    if (measured.length === 0) {
      measured.push(`Report file attached (${report.fileName}) — no numeric NPK/pH values detected inside file`);
    }
  } else {
    measured.push('No lab soil test report uploaded yet');
  }

  const userSelected = [
    `Location: ${farm.resolvedLocationName || farm.locationQuery}`,
    `Land area: ${formatAreaSummary(farm.landArea, farm.areaUnit)}`,
    `Soil type: ${userSoilOpt.label}`,
    `Selected plant: ${crop.varietyName} (${crop.plantKind})`,
  ];

  const estimated = [
    `Weather (${weather.source === 'live-open-meteo' ? 'Live Open-Meteo API' : 'Seasonal Regional Baseline'}): ${weather.temperatureC}°C, ${weather.humidityPct}% humidity, ${weather.condition}`,
    `Regional climate reference: ${district.name} (~${district.annualRainfallMm} mm/yr avg rainfall)`,
    !hasLabPh ? `Typical soil pH estimate: ~${soilProfile.typicalPh} (${soilProfile.name} reference range, NOT measured)` : `Default moisture retention & drainage profile from ${soilProfile.name}`,
    `Crop spacing & water estimate: ${crop.spacingLabel}, ~${crop.waterReqMmMin}–${crop.waterReqMmMax} mm/season`,
  ];

  const missing: string[] = [];
  if (!hasLabPh) missing.push('Actual field topsoil pH');
  if (!hasLabNpk) missing.push('Actual Nitrogen (N), Phosphorus (P), Potassium (K) levels');
  if (typeof report?.organicCarbonPct !== 'number') missing.push('Actual organic carbon & micronutrients (Zinc, Boron)');
  if (isUnknownSoil) missing.push('Confirmed physical soil texture (Black / Red / Sandy / Clay / Loamy)');

  return {
    suitabilitySummary,
    cropNeeds,
    soilImprovement,
    waterEstimate,
    fertilizerGuidance,
    nextSteps,
    dataProvenance: {
      measured,
      userSelected,
      estimated,
      missing: missing.length > 0 ? missing : ['All core soil & location inputs provided!'],
    },
  };
}
