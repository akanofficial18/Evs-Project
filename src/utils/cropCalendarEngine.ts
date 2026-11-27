import {
  CropTaskItem,
  CropTaskOverrides,
  CropTaskPhase,
  CropVariety,
  FarmProfile,
  SimulatorState,
  WeatherSnapshot,
} from '../types/bhumi';

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y || 2026, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + Math.round(days));
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
}

export function getCropTotalDurationDays(crop: CropVariety): number {
  if (crop.plantKind === 'Tree') {
    return 365; // Annual orchard fruiting cycle
  }
  const mid = Math.round((crop.durationDaysMin + crop.durationDaysMax) / 2);
  return Math.max(45, mid);
}

export function dayToGrowthProgress(day: number, totalDays: number): number {
  const safeTotal = Math.max(1, totalDays);
  const clamped = Math.max(0, Math.min(safeTotal, day));
  return Math.max(8, Math.min(100, Math.round(8 + (clamped / safeTotal) * 92)));
}

export function growthProgressToDay(progress: number, totalDays: number): number {
  const ratio = Math.max(0, Math.min(1, (progress - 8) / 92));
  return Math.max(1, Math.round(ratio * totalDays));
}

export interface BuiltCropCalendar {
  totalDays: number;
  anchorSowingIso: string;
  usingEstimatedDates: boolean;
  all: CropTaskItem[];
  overdue: CropTaskItem[];
  today: CropTaskItem[];
  upcoming: CropTaskItem[];
  completed: CropTaskItem[];
}

export function buildCropCalendar(params: {
  crop: CropVariety;
  farm: FarmProfile;
  simState: SimulatorState;
  weather: WeatherSnapshot;
  overrides: CropTaskOverrides;
  todayIso?: string;
}): BuiltCropCalendar {
  const { crop, farm, simState, weather, overrides } = params;
  const todayIso = params.todayIso ?? getTodayIsoDate();
  const totalDays = getCropTotalDurationDays(crop);

  const hasExplicitSowingDate = Boolean(
    farm.sowingDate && /^\d{4}-\d{2}-\d{2}$/.test(farm.sowingDate)
  );
  const simulatedDay = Math.max(
    1,
    Math.min(
      totalDays,
      simState.simulatedDay || growthProgressToDay(simState.growthProgress, totalDays)
    )
  );

  // If no sowing date is entered, estimate anchor from simulated day so Today/Upcoming stays grounded
  const anchorSowingIso = hasExplicitSowingDate
    ? farm.sowingDate!
    : addDaysIso(todayIso, -simulatedDay);
  const isEstimatedDate = !hasExplicitSowingDate;

  const waterNote =
    weather.source === 'live-open-meteo' &&
    weather.forecast.slice(0, 3).some((d) => d.rainMm >= 8)
      ? 'Rain is forecast in the next 3 days — check topsoil moisture before irrigating.'
      : crop.waterDemandLevel === 'Low'
      ? 'Irrigate lightly only if topsoil is dry at 5 cm depth.'
      : 'Maintain steady root-zone moisture using drip or furrow checks.';

  const hasLabReport = Boolean(
    farm.soilTestReport?.nitrogenStatus || farm.soilTestReport?.ph
  );
  const fertNote = hasLabReport
    ? 'Apply nutrients according to your uploaded soil test report and crop stage.'
    : 'No soil lab test uploaded — apply decomposed farmyard manure / compost and verify NPK before chemical dosing.';

  const baseSteps: {
    idSuffix: string;
    phase: CropTaskPhase;
    title: string;
    description: string;
    dayOffset: number;
    priority: 'high' | 'normal';
  }[] = [
    {
      idSuffix: 'land_preparation',
      phase: 'land_preparation',
      title: 'Land preparation & organic basal mixing',
      description: `Loosen topsoil, remove stubbles, and prepare beds (${crop.spacingLabel}) with well-rotted compost.`,
      dayOffset: -5,
      priority: 'normal',
    },
    {
      idSuffix: 'sowing',
      phase: 'sowing',
      title: crop.plantKind === 'Tree' ? 'Pit planting & sapling staking' : 'Sowing / transplanting',
      description: `Plant ${crop.varietyName.split(' (')[0]} at recommended ${crop.spacingLabel} spacing in moist topsoil.`,
      dayOffset: 0,
      priority: 'high',
    },
    {
      idSuffix: 'germination',
      phase: 'germination',
      title: 'Germination & seedling stand check',
      description: 'Inspect emergence rows for gaps, crusting, or early damping-off; fill gaps if needed.',
      dayOffset: Math.max(5, Math.round(totalDays * 0.08)),
      priority: 'normal',
    },
    {
      idSuffix: 'irrigation',
      phase: 'irrigation',
      title: 'Early root establishment irrigation check',
      description: waterNote,
      dayOffset: Math.max(12, Math.round(totalDays * 0.16)),
      priority: 'high',
    },
    {
      idSuffix: 'weeding',
      phase: 'weeding',
      title: 'First weeding & inter-cultivation',
      description: 'Clear competing weeds around young stems and loosen surface crust for root aeration.',
      dayOffset: Math.max(18, Math.round(totalDays * 0.24)),
      priority: 'normal',
    },
    {
      idSuffix: 'fertilizer',
      phase: 'fertilizer',
      title: 'Vegetative nutrition / compost top-dressing',
      description: fertNote,
      dayOffset: Math.max(24, Math.round(totalDays * 0.32)),
      priority: 'high',
    },
    {
      idSuffix: 'pest_inspection',
      phase: 'pest_inspection',
      title: 'Leaf & stem pest / disease scouting',
      description:
        'Check undersides of 10–15 random leaves for sucking pests, spots, or yellowing. Upload a photo in Crop Health if symptoms appear.',
      dayOffset: Math.max(30, Math.round(totalDays * 0.42)),
      priority: 'high',
    },
    {
      idSuffix: 'flowering',
      phase: 'flowering',
      title: 'Flowering & critical moisture protection',
      description:
        'Avoid severe water stress or heat shock during flowering/bud initiation; inspect pollinators and flower drop.',
      dayOffset: Math.max(40, Math.round(totalDays * 0.6)),
      priority: 'high',
    },
    {
      idSuffix: 'fruit_grain',
      phase: 'fruit_grain',
      title: 'Fruit / grain filling & second inspection',
      description:
        'Monitor pod/grain/fruit development, ensure balanced moisture without waterlogging, and scout late pests.',
      dayOffset: Math.max(50, Math.round(totalDays * 0.78)),
      priority: 'normal',
    },
    {
      idSuffix: 'harvesting',
      phase: 'harvesting',
      title: crop.plantKind === 'Tree' ? 'Harvesting & post-harvest pruning' : 'Harvest maturity check & harvesting',
      description:
        'Check grain hardness, pod colour, or fruit maturity before harvest; dry produce cleanly off bare soil.',
      dayOffset: totalDays,
      priority: 'high',
    },
  ];

  const completedSet = new Set(overrides.completedIds);

  const classifyBucket = (
    scheduledDate: string,
    completed: boolean
  ): CropTaskItem['bucket'] => {
    if (completed) return 'completed';
    if (scheduledDate < todayIso) return 'overdue';
    if (scheduledDate === todayIso) return 'today';
    return 'upcoming';
  };

  const cropTasks: CropTaskItem[] = baseSteps.map((step) => {
    const id = `${crop.id}::${step.idSuffix}`;
    const defaultDate = addDaysIso(anchorSowingIso, step.dayOffset);
    const scheduledDate = overrides.rescheduledDates[id] || defaultDate;
    const completed = completedSet.has(id);
    return {
      id,
      phase: step.phase,
      title: step.title,
      description: step.description,
      scheduledDate,
      dayOffset: step.dayOffset,
      isEstimatedDate: isEstimatedDate && !overrides.rescheduledDates[id],
      completed,
      isCustom: false,
      bucket: classifyBucket(scheduledDate, completed),
      priority: step.priority,
    };
  });

  const personalTasks: CropTaskItem[] = overrides.customTasks.map((t) => {
    const scheduledDate = overrides.rescheduledDates[t.id] || t.scheduledDate;
    const completed = t.completed || completedSet.has(t.id);
    return {
      id: t.id,
      phase: 'personal',
      title: t.title,
      description: t.description,
      scheduledDate,
      dayOffset: 0,
      isEstimatedDate: false,
      completed,
      isCustom: true,
      bucket: classifyBucket(scheduledDate, completed),
      priority: 'normal',
    };
  });

  const all = [...cropTasks, ...personalTasks].sort((a, b) =>
    a.scheduledDate.localeCompare(b.scheduledDate)
  );

  return {
    totalDays,
    anchorSowingIso,
    usingEstimatedDates: isEstimatedDate,
    all,
    overdue: all.filter((t) => t.bucket === 'overdue'),
    today: all.filter((t) => t.bucket === 'today'),
    upcoming: all.filter((t) => t.bucket === 'upcoming'),
    completed: all.filter((t) => t.bucket === 'completed'),
  };
}
