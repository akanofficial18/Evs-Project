import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileUp,
  MapPin,
  Plus,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { CROP_BY_ID, INDIAN_CROPS } from '../data/crops';
import { SOIL_BY_ID, USER_SOIL_BY_ID, USER_SOIL_OPTIONS } from '../data/soils';
import {
  AppLanguage,
  AreaUnit,
  CropTaskItem,
  DistrictData,
  FarmProfile,
  FarmingRecommendations,
  IrrigationMethod,
  NutrientLevel,
  Season,
  SoilTestReport,
  UserSoilChoice,
  WeatherSnapshot,
} from '../types/bhumi';
import { evaluateCompatibility } from '../utils/compatibilityEngine';
import { BuiltCropCalendar, formatShortDate, getTodayIsoDate } from '../utils/cropCalendarEngine';
import { getUiStrings } from '../utils/i18n';
import { formatAreaSummary, parseSoilTestText } from '../utils/recommendationEngine';
import {
  COMPARABLE_SOIL_BY_CHOICE,
  estimateCropYield,
  evaluateCropVisualResponse,
} from '../utils/soilComparisonEngine';

interface MyFarmPageProps {
  farm: FarmProfile;
  district: DistrictData;
  weather: WeatherSnapshot;
  weatherLoading: boolean;
  recommendations: FarmingRecommendations;
  calendar: BuiltCropCalendar;
  language: AppLanguage;
  onSaveFarm: (nextFarm: FarmProfile, locationSearchNeeded?: boolean) => Promise<void>;
  onRefreshWeather: () => void;
  onStartSimulation: () => void;
  onOpenCropLibrary: () => void;
  onToggleTask: (taskId: string) => void;
  onRescheduleTask: (taskId: string, newDate: string) => void;
  onAddCustomTask: (title: string, scheduledDate: string, description: string) => void;
  onDeleteCustomTask: (taskId: string) => void;
}

const QUICK_LOCATIONS = ['Pune', 'Nashik', 'Ludhiana', 'Jodhpur', 'Mandya', 'Wayanad', 'Varanasi'];

function getCurrentIndianSeason(): Season {
  const m = new Date().getMonth();
  if (m >= 5 && m <= 9) return 'Kharif';
  if (m >= 10 || m <= 2) return 'Rabi';
  return 'Zaid';
}

export const MyFarmPage: React.FC<MyFarmPageProps> = ({
  farm,
  district,
  weather,
  weatherLoading,
  recommendations,
  calendar,
  language,
  onSaveFarm,
  onRefreshWeather,
  onStartSimulation,
  onOpenCropLibrary,
  onToggleTask,
  onRescheduleTask,
  onAddCustomTask,
  onDeleteCustomTask,
}) => {
  const t = getUiStrings(language);

  // Synced directly from saved farm so user is never nagged after saving
  const [locationInput, setLocationInput] = useState(farm.locationQuery);
  const [landAreaInput, setLandAreaInput] = useState<string>(String(farm.landArea));
  const [areaUnit, setAreaUnit] = useState<AreaUnit>(farm.areaUnit);
  const [soilChoice, setSoilChoice] = useState<UserSoilChoice>(farm.soilChoice);
  const [cropId, setCropId] = useState<string>(farm.primaryCropId);
  const [sowingDate, setSowingDate] = useState<string>(farm.sowingDate ?? '');
  const [customVarietyNote, setCustomVarietyNote] = useState<string>(farm.customVarietyNote ?? '');

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [irrigation, setIrrigation] = useState<IrrigationMethod>(
    farm.irrigation ??
      (CROP_BY_ID[farm.primaryCropId]?.waterDemandLevel === 'Low' ? 'Rainfed' : 'Drip')
  );
  const [soilPh, setSoilPh] = useState<number>(
    farm.soilPh ??
      farm.soilTestReport?.ph ??
      (COMPARABLE_SOIL_BY_CHOICE[farm.soilChoice === 'unknown' ? 'loamy' : farm.soilChoice]
        ?.typicalPh ?? 7.0)
  );
  const [nutrientLevel, setNutrientLevel] = useState<NutrientLevel>(
    farm.nutrientLevel ?? 'optimal'
  );
  const [fertilizerKgPerAcre, setFertilizerKgPerAcre] = useState<number>(
    farm.fertilizerKgPerAcre ?? 25
  );
  const [soilReport, setSoilReport] = useState<SoilTestReport | null>(farm.soilTestReport);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Crop Calendar state
  const [calendarFilter, setCalendarFilter] = useState<
    'active' | 'overdue' | 'today' | 'upcoming' | 'completed'
  >('active');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDate, setNewTaskDate] = useState(getTodayIsoDate());
  const [newTaskNote, setNewTaskNote] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedCrop = CROP_BY_ID[cropId] ?? INDIAN_CROPS[0];
  const numericArea = Math.max(0.1, parseFloat(landAreaInput) || 1);
  const selectedUserSoil = USER_SOIL_BY_ID[soilChoice] ?? USER_SOIL_BY_ID['unknown'];
  const mappedSoilProfile = SOIL_BY_ID[selectedUserSoil.mappedSoilId];

  // Keep crop selection synchronized if user picks a crop from Crop Library modal
  React.useEffect(() => {
    setCropId(farm.primaryCropId);
  }, [farm.primaryCropId]);

  const handleSelectSoil = (nextChoice: UserSoilChoice) => {
    setSoilChoice(nextChoice);
    const spec =
      COMPARABLE_SOIL_BY_CHOICE[nextChoice === 'unknown' ? 'loamy' : nextChoice];
    if (spec) {
      setSoilPh(spec.typicalPh);
    }
  };

  const previewVisual = useMemo(
    () =>
      evaluateCropVisualResponse({
        crop: selectedCrop,
        soilChoice,
        irrigation,
        temperatureC: weather.temperatureC,
        soilPh,
        nutrientLevel,
        fertilizerKgPerAcre,
        annualRainfallMm: district.annualRainfallMm,
      }),
    [
      district.annualRainfallMm,
      fertilizerKgPerAcre,
      irrigation,
      nutrientLevel,
      selectedCrop,
      soilChoice,
      soilPh,
      weather.temperatureC,
    ]
  );

  const previewYield = useMemo(
    () =>
      estimateCropYield({
        crop: selectedCrop,
        soilChoice,
        irrigation,
        temperatureC: weather.temperatureC,
        soilPh,
        nutrientLevel,
        fertilizerKgPerAcre,
        annualRainfallMm: district.annualRainfallMm,
        landArea: numericArea,
        areaUnit,
      }),
    [
      areaUnit,
      district.annualRainfallMm,
      fertilizerKgPerAcre,
      irrigation,
      numericArea,
      nutrientLevel,
      selectedCrop,
      soilChoice,
      soilPh,
      weather.temperatureC,
    ]
  );

  const compatibility = useMemo(
    () =>
      evaluateCompatibility(
        {
          district,
          soilId: mappedSoilProfile.id,
          crop: selectedCrop,
          season: selectedCrop.seasons[0] ?? getCurrentIndianSeason(),
          irrigation,
          overrideTempC: weather.temperatureC,
          overridePh: soilPh,
        },
        true
      ),
    [district, irrigation, mappedSoilProfile.id, selectedCrop, soilPh, weather.temperatureC]
  );

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type.startsWith('image/') || file.name.toLowerCase().endsWith('.pdf')) {
      setSoilReport({
        fileName: file.name,
        uploadedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        notes: 'Attached report file.',
      });
    } else {
      try {
        const text = await file.text();
        const parsed = parseSoilTestText(text, file.name);
        setSoilReport(parsed);
        if (typeof parsed.ph === 'number') setSoilPh(parsed.ph);
        if (parsed.nitrogenStatus === 'Low') setNutrientLevel('low');
        else if (parsed.nitrogenStatus === 'High') setNutrientLevel('rich');
      } catch {
        setSoilReport({
          fileName: file.name,
          uploadedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        });
      }
    }
  };

  const persistProfile = async (goToSim: boolean) => {
    const trimmedLoc = locationInput.trim() || 'Pune';
    setSaving(true);
    setSavedNotice(null);

    await onSaveFarm(
      {
        ...farm,
        isConfigured: true,
        locationQuery: trimmedLoc,
        landArea: numericArea,
        areaUnit,
        soilChoice,
        primaryCropId: cropId,
        soilTestReport: soilReport,
        sowingDate: sowingDate || undefined,
        customVarietyNote: customVarietyNote.trim() || undefined,
        irrigation,
        soilPh,
        nutrientLevel,
        fertilizerKgPerAcre,
      },
      trimmedLoc.toLowerCase() !== farm.locationQuery.toLowerCase()
    );

    setSaving(false);
    setSavedNotice('Farm profile saved.');
    if (goToSim) {
      onStartSimulation();
    }
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newTaskTitle.trim();
    if (!title) return;
    onAddCustomTask(
      title,
      newTaskDate || getTodayIsoDate(),
      newTaskNote.trim() || 'Personal farm reminder'
    );
    setNewTaskTitle('');
    setNewTaskNote('');
  };

  const displayedCalendarTasks: CropTaskItem[] = useMemo(() => {
    if (calendarFilter === 'overdue') return calendar.overdue;
    if (calendarFilter === 'today') return calendar.today;
    if (calendarFilter === 'upcoming') return calendar.upcoming;
    if (calendarFilter === 'completed') return calendar.completed;
    return [...calendar.overdue, ...calendar.today, ...calendar.upcoming];
  }, [calendar, calendarFilter]);

  return (
    <div className="space-y-6 pb-8">
      {/* Header Banner */}
      <section className="bg-[#1B3020] text-white rounded-lg border border-[#2C4731] p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-[#D9BE77]">
            {farm.isConfigured ? 'Saved Farm Profile' : 'Farm Profile Setup'} · Auto-Saved
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white mt-1.5">
            {t.myFarm.heading}
          </h1>
          <p className="text-sm text-[#D8E2D6] mt-1.5 max-w-2xl leading-relaxed">
            Manage your location, land size, soil type, crop, and sowing schedule in one place. Everything is saved automatically across refreshes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenCropLibrary}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-md bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <BookOpen className="w-4 h-4 text-[#D9BE77]" />
            {t.myFarm.browseLibrary}
          </button>
          <button
            type="button"
            onClick={() => persistProfile(true)}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-md bg-[#C89D3C] hover:bg-[#B48A2E] text-[#142217] text-xs font-bold transition-colors cursor-pointer"
          >
            Simulate in 3D
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* Part 1: Simple Farm Form */}
      <section className="bg-white border border-[#E2DDD0] rounded-lg p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DDD0] pb-3">
          <h2 className="font-display text-lg font-semibold text-[#1B3020]">
            Farm Location, Size, Soil &amp; Crop
          </h2>
          <button
            type="button"
            onClick={onRefreshWeather}
            disabled={weatherLoading}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1F5137] hover:underline cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${weatherLoading ? 'animate-spin' : ''}`} />
            {weather.source === 'live-open-meteo'
              ? `Live Weather: ${weather.temperatureC}°C (${weather.condition})`
              : `${weather.sourceLabel}: ${weather.temperatureC}°C`}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {/* Location */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#132A1E]">
              Village, Town, or District
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-[#59655E] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={locationInput}
                onChange={(e) => setLocationInput(e.target.value)}
                placeholder="e.g. Pune, Nashik, Ludhiana..."
                className="w-full pl-9 pr-3 py-2 bg-[#F3EFE6] border border-[#DBD5C7] rounded-md text-sm text-[#1B3020] focus:outline-none focus:border-[#234729]"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {QUICK_LOCATIONS.map((city) => (
                <button
                  key={city}
                  type="button"
                  onClick={() => setLocationInput(city)}
                  className={`px-2 py-0.5 rounded text-[11px] border cursor-pointer ${
                    locationInput.toLowerCase() === city.toLowerCase()
                      ? 'bg-[#1B3020] text-white border-[#1B3020]'
                      : 'bg-[#F3EFE6] text-[#4A5750] border-[#E2DDD0]'
                  }`}
                >
                  {city}
                </button>
              ))}
            </div>
          </div>

          {/* Land Area */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#1B3020]">Land Area</label>
            <div className="flex items-stretch gap-2">
              <input
                type="number"
                min="0.1"
                step="0.1"
                value={landAreaInput}
                onChange={(e) => setLandAreaInput(e.target.value)}
                className="w-full px-3 py-2 bg-[#F3EFE6] border border-[#DBD5C7] rounded-md text-sm font-mono tabular-nums text-[#1B3020] focus:outline-none focus:border-[#234729]"
              />
              <div className="flex bg-[#EFECE3] p-1 rounded-md shrink-0">
                {(['acres', 'hectares'] as AreaUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setAreaUnit(u)}
                    className={`px-3 py-1 rounded text-xs font-semibold capitalize cursor-pointer ${
                      areaUnit === u ? 'bg-[#1B3020] text-white' : 'text-[#4A5750]'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
            <div className="text-[11px] text-[#59655E] tabular-nums">
              {formatAreaSummary(numericArea, areaUnit)}
            </div>
          </div>

          {/* Sowing Date */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#132A1E]">
              Sowing / Planting Date (Optional)
            </label>
            <input
              type="date"
              value={sowingDate}
              onChange={(e) => setSowingDate(e.target.value)}
              className="w-full px-3 py-2 bg-[#F3EFE6] border border-[#DBD5C7] rounded-md text-sm text-[#1B3020] focus:outline-none focus:border-[#234729]"
            />
            <div className="text-[11px] text-[#59655E]">
              {sowingDate
                ? 'Crop calendar tasks follow this exact date.'
                : 'Leave empty to view an estimated schedule.'}
            </div>
          </div>
        </div>

        {/* Soil Type Selector */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-[#1B3020]">
            Soil Type on Your Field
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {USER_SOIL_OPTIONS.map((opt) => {
              const selected = soilChoice === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectSoil(opt.id)}
                  className={`p-2.5 rounded-md border text-left transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#1B3020] text-white border-[#1B3020]'
                      : 'bg-[#F3EFE6] text-[#1B3020] border-[#DDD5C7] hover:border-[#234729]'
                  }`}
                >
                  <div className="text-xs font-bold">{opt.label.replace(' Soil', '')}</div>
                  <div
                    className={`text-[11px] mt-0.5 leading-snug ${
                      selected ? 'text-[#D8E2D6]' : 'text-[#59655E]'
                    }`}
                  >
                    {opt.shortDesc.split('—')[0]}
                  </div>
                </button>
              );
            })}
          </div>
          {soilChoice === 'unknown' && (
            <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl px-3.5 py-2 text-xs text-[#92400E]">
              <strong>Quick Jar Test Tip:</strong> {selectedUserSoil.quickCheckTip}
            </div>
          )}
        </div>

        {/* Crop & Variety Selection + Crop Library Button */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-5 space-y-1.5">
            <label className="block text-xs font-semibold text-[#132A1E]">
              Primary Crop / Vegetable / Tree
            </label>
            <select
              value={cropId}
              onChange={(e) => setCropId(e.target.value)}
              className="w-full px-3 py-2 bg-[#F5F4EE] border border-[#DBD7CB] rounded-xl text-sm font-medium text-[#18221D] focus:outline-none focus:border-[#1F5137]"
            >
              {INDIAN_CROPS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.varietyName} ({c.plantKind})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4 space-y-1.5">
            <label className="block text-xs font-semibold text-[#132A1E]">
              Local Seed Variety / Plot Note (Optional)
            </label>
            <input
              type="text"
              value={customVarietyNote}
              onChange={(e) => setCustomVarietyNote(e.target.value)}
              placeholder="e.g. North Borewell Plot, Local Seed"
              className="w-full px-3 py-2 bg-[#F5F4EE] border border-[#DBD7CB] rounded-xl text-sm text-[#18221D] focus:outline-none focus:border-[#1F5137]"
            />
          </div>

          <div className="md:col-span-3">
            <button
              type="button"
              onClick={onOpenCropLibrary}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#F4F2EC] hover:bg-[#E7E3D9] border border-[#D4CFC2] text-xs font-bold text-[#132A1E] cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-[#1F5137]" />
              Open Crop Library
            </button>
          </div>
        </div>

        {/* Optional Advanced Soil Test & Irrigation Settings */}
        <div className="pt-2 border-t border-[#ECE8DF]">
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            className="flex items-center justify-between w-full text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-[#132A1E]">
              <SlidersHorizontal className="w-4 h-4 text-[#1F5137]" />
              <span>
                Optional: Soil Test Card Upload, Watering Method &amp; pH ({irrigation}, pH{' '}
                {soilPh.toFixed(1)})
              </span>
            </div>
            {advancedOpen ? (
              <ChevronUp className="w-4 h-4 text-[#59655E]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#59655E]" />
            )}
          </button>

          {advancedOpen && (
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 bg-[#FAF9F5] border border-[#E5E1D8] rounded-xl p-4">
              <div>
                <label className="block text-xs font-semibold text-[#132A1E] mb-1.5">
                  Irrigation Method
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['Rainfed', 'Drip', 'Sprinkler', 'Flood'] as IrrigationMethod[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setIrrigation(m)}
                      className={`py-1.5 rounded text-xs font-semibold cursor-pointer ${
                        irrigation === m ? 'bg-[#1B3020] text-white' : 'bg-white text-[#4A5750] border border-[#DDD5C7]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-semibold text-[#1B3020]">Soil pH</span>
                  <span className="font-mono font-bold text-[#234729]">{soilPh.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={4.5}
                  max={9.0}
                  step={0.1}
                  value={soilPh}
                  onChange={(e) => setSoilPh(Number(e.target.value))}
                  className="w-full bhumi-slider-light"
                />
                <div className="text-[11px] text-[#59655E] mt-1">
                  {soilReport?.ph ? 'From uploaded report' : 'Reference estimate (unmeasured)'}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1B3020] mb-1.5">
                  Fertility Estimate
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['low', 'optimal', 'rich'] as NutrientLevel[]).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setNutrientLevel(lvl)}
                      className={`py-1.5 rounded text-xs font-semibold capitalize cursor-pointer ${
                        nutrientLevel === lvl
                          ? 'bg-[#1B3020] text-white'
                          : 'bg-white text-[#4A5750] border border-[#DDD5C7]'
                      }`}
                    >
                      {lvl === 'optimal' ? 'Medium' : lvl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#132A1E] mb-1.5">
                  Soil Health Card / Lab File
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.csv,.txt,.pdf,.png,.jpg,.jpeg"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                {soilReport ? (
                  <div className="flex items-center justify-between gap-2 bg-white border border-[#CFE2D4] rounded-lg px-2.5 py-1.5 text-xs">
                    <span className="truncate font-semibold text-[#132A1E]">
                      {soilReport.fileName}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSoilReport(null)}
                      className="text-[#59655E] hover:text-[#B91C1C] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#D4CFC2] text-xs font-semibold text-[#132A1E] hover:border-[#1F5137] cursor-pointer"
                  >
                    <FileUp className="w-3.5 h-3.5 text-[#1F5137]" />
                    Upload Lab Report
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Save Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#ECE8DF]">
          <div className="text-xs text-[#3F4D45]">
            {savedNotice ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#166534]">
                <CheckCircle2 className="w-4 h-4" />
                {savedNotice}
              </span>
            ) : (
              <span>Changes are stored locally and synced with the server when saved.</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => persistProfile(false)}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-md bg-[#1B3020] hover:bg-[#234729] text-white text-xs font-semibold cursor-pointer"
            >
              <Save className="w-4 h-4 text-[#D9BE77]" />
              {saving ? 'Saving...' : t.myFarm.saveButton}
            </button>
          </div>
        </div>
      </section>

      {/* Part 2: Consolidated Soil Profile, Crop Match & Water/Fertilizer Advisory */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Soil & Crop Match */}
        <div className="lg:col-span-6 bg-white border border-[#E2DDD0] rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-[#E2DDD0] pb-3">
            <div>
              <div className="text-xs font-semibold text-[#59655E]">
                Soil &amp; Crop Suitability (Model Estimate)
              </div>
              <h2 className="font-display text-lg font-semibold text-[#1B3020] mt-0.5">
                {selectedCrop.varietyName.split(' (')[0]} in {selectedUserSoil.label}
              </h2>
            </div>
            <span
              className={`text-xs font-bold px-2.5 py-1 rounded-md ${
                previewVisual.tier === 'perfect'
                  ? 'bg-[#DCFCE7] text-[#166534]'
                  : previewVisual.tier === 'can-grow'
                  ? 'bg-[#FEF3C7] text-[#92400E]'
                  : 'bg-[#FEE2E2] text-[#991B1B]'
              }`}
            >
              {previewVisual.verdictText}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-[#F5F4EE] rounded-xl p-3">
              <div className="text-[#59655E]">Model Yield Estimate</div>
              <div className="font-mono text-base font-bold text-[#1F5137] mt-0.5 tabular-nums">
                {previewYield.formattedPerUnit}
              </div>
              <div className="text-[11px] text-[#4A5750] mt-0.5">
                Total ~{previewYield.formattedTotal} ({previewYield.yieldPercentOfOptimal}% of ideal)
              </div>
            </div>
            <div className="bg-[#F5F4EE] rounded-xl p-3">
              <div className="text-[#59655E]">Soil Water &amp; Drainage</div>
              <div className="font-semibold text-[#132A1E] mt-0.5">
                Retention: {mappedSoilProfile.waterRetention}
              </div>
              <div className="text-[11px] text-[#4A5750] mt-0.5 truncate">
                {mappedSoilProfile.drainage.split(';')[0]}
              </div>
            </div>
          </div>

          <div className="text-xs text-[#3F4D45] space-y-2">
            <p>{recommendations.suitabilitySummary}</p>
            <div className="bg-[#F3F8F4] border border-[#CFE2D4] rounded-xl p-3">
              <strong className="text-[#132A1E]">Soil Care Guidance: </strong>
              {recommendations.soilImprovement.summary}
              <ul className="mt-1.5 space-y-1">
                {recommendations.soilImprovement.actions.slice(0, 2).map((act, i) => (
                  <li key={i}>• {act}</li>
                ))}
              </ul>
            </div>

            {compatibility.alternatives.length > 0 && previewVisual.tier !== 'perfect' && (
              <div className="bg-[#FAF9F5] border border-[#E5E1D8] rounded-xl p-3">
                <strong className="text-[#132A1E]">Stronger Alternative Crops for This Soil: </strong>
                {compatibility.alternatives
                  .map((a) => `${a.crop.varietyName.split(' (')[0]} (${a.score}/100 est.)`)
                  .join(', ')}
              </div>
            )}
          </div>
        </div>

        {/* Irrigation & Fertilizer Guidance (Clear Provenance) */}
        <div className="lg:col-span-6 bg-white border border-[#E2DDD0] rounded-lg p-5 space-y-4">
          <div className="border-b border-[#E2DDD0] pb-3">
            <div className="text-xs font-semibold text-[#59655E]">
              Water, Nutrients &amp; Data Provenance
            </div>
            <h2 className="font-display text-lg font-semibold text-[#1B3020] mt-0.5">
              Practical Irrigation &amp; Nutrient Advice
            </h2>
          </div>

          <div className="space-y-3 text-xs text-[#3F4D45]">
            <div className="bg-[#F3EFE6] rounded-md p-3.5">
              <div className="font-bold text-[#1B3020]">
                Water Estimate (Model-Generated)
              </div>
              <div className="font-mono font-semibold text-[#234729] mt-1">
                {recommendations.waterEstimate.dailyLitersForFarm}
              </div>
              <div className="mt-0.5">{recommendations.waterEstimate.weeklySchedule}</div>
            </div>

            <div
              className={`rounded-md p-3.5 border ${
                recommendations.fertilizerGuidance.isEstimatedOnly
                  ? 'bg-[#FFFBEB] border-[#FDE68A]'
                  : 'bg-[#F3F8F4] border-[#CFE2D4]'
              }`}
            >
              <div className="font-bold text-[#1B3020] flex items-center gap-1.5">
                {recommendations.fertilizerGuidance.isEstimatedOnly && (
                  <AlertTriangle className="w-3.5 h-3.5 text-[#B45309]" />
                )}
                <span>
                  {recommendations.fertilizerGuidance.isEstimatedOnly
                    ? 'General Nutrient Guidance (No Soil Lab Report Uploaded)'
                    : 'Nutrient Guidance (From Uploaded Soil Test)'}
                </span>
              </div>
              <p className="mt-1 leading-relaxed">
                {recommendations.fertilizerGuidance.summary}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
              <div className="bg-[#FAF8F2] border border-[#E2DDD0] rounded-md p-3">
                <div className="font-bold text-[#1B3020]">Measured vs Entered</div>
                <div className="text-[#4A5750] mt-1">
                  {recommendations.dataProvenance.measured[0]}
                </div>
              </div>
              <div className="bg-[#FAF8F2] border border-[#E2DDD0] rounded-md p-3">
                <div className="font-bold text-[#1B3020]">Model Assumptions</div>
                <div className="text-[#4A5750] mt-1">
                  Suitability &amp; yield numbers are simplified model estimates, not field measurements.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Part 3: Full Crop Calendar & Task Reminders */}
      <section className="bg-white border border-[#E2DDD0] rounded-lg p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2DDD0] pb-4">
          <div className="flex items-center gap-2.5">
            <Calendar className="w-5 h-5 text-[#234729]" />
            <div>
              <h2 className="font-display text-lg font-semibold text-[#1B3020]">
                {t.myFarm.calendarTitle}
              </h2>
              <div className="text-xs text-[#59655E]">
                {calendar.usingEstimatedDates
                  ? 'Estimated schedule based on crop duration — enter your Sowing Date above for exact calendar dates.'
                  : `Calculated from sowing date ${farm.sowingDate} (${calendar.totalDays}-day cycle).`}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: 'active', label: `Active (${calendar.overdue.length + calendar.today.length + calendar.upcoming.length})` },
                { id: 'overdue', label: `Overdue (${calendar.overdue.length})` },
                { id: 'today', label: `Today (${calendar.today.length})` },
                { id: 'upcoming', label: `Upcoming (${calendar.upcoming.length})` },
                { id: 'completed', label: `Done (${calendar.completed.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCalendarFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer ${
                  calendarFilter === tab.id
                    ? 'bg-[#1B3020] text-white'
                    : 'bg-[#F3EFE6] text-[#4A5750] hover:bg-[#E7E2D6]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Add Personal Task Form */}
        <form
          onSubmit={handleAddTask}
          className="bg-[#FAF9F5] border border-[#E5E1D8] rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
        >
          <div className="sm:col-span-5">
            <label className="block text-[11px] font-semibold text-[#132A1E] mb-1">
              Add Personal Reminder / Task
            </label>
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="e.g. Check drip filter, Buy compost bags"
              className="w-full px-3 py-1.5 bg-white border border-[#DBD7CB] rounded-lg text-xs text-[#18221D]"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-semibold text-[#132A1E] mb-1">Date</label>
            <input
              type="date"
              value={newTaskDate}
              onChange={(e) => setNewTaskDate(e.target.value)}
              className="w-full px-3 py-1.5 bg-white border border-[#DBD7CB] rounded-lg text-xs text-[#18221D]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-[#132A1E] mb-1">Note</label>
            <input
              type="text"
              value={newTaskNote}
              onChange={(e) => setNewTaskNote(e.target.value)}
              placeholder="Optional"
              className="w-full px-3 py-1.5 bg-white border border-[#DBD7CB] rounded-lg text-xs text-[#18221D]"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#1F5137] hover:bg-[#132A1E] text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Task
            </button>
          </div>
        </form>

        {/* Task List */}
        {displayedCalendarTasks.length === 0 ? (
          <div className="text-center py-6 text-xs text-[#59655E]">
            No tasks in this view.
          </div>
        ) : (
          <div className="space-y-2.5">
            {displayedCalendarTasks.map((task) => (
              <div
                key={task.id}
                className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  task.completed
                    ? 'bg-[#FAF9F5] border-[#E5E1D8] opacity-75'
                    : task.bucket === 'overdue'
                    ? 'bg-[#FEF2F2] border-[#FECACA]'
                    : task.bucket === 'today'
                    ? 'bg-[#F3F8F4] border-[#CFE2D4]'
                    : 'bg-white border-[#E5E1D8]'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span
                      className={`px-2 py-0.5 rounded font-bold uppercase ${
                        task.completed
                          ? 'bg-[#E5E7EB] text-[#374151]'
                          : task.bucket === 'overdue'
                          ? 'bg-[#FEE2E2] text-[#991B1B]'
                          : task.bucket === 'today'
                          ? 'bg-[#DCFCE7] text-[#166534]'
                          : 'bg-[#F4F2EC] text-[#4A5750]'
                      }`}
                    >
                      {task.completed ? 'Done' : task.bucket}
                    </span>
                    <span className="font-mono font-semibold text-[#132A1E]">
                      {formatShortDate(task.scheduledDate)}
                      {task.isEstimatedDate ? ' (Estimated)' : ''}
                    </span>
                    {task.isCustom && (
                      <span className="text-[#1F5137] font-semibold">· Personal</span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-[#132A1E]">{task.title}</div>
                  <div className="text-xs text-[#4A5750]">{task.description}</div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    type="date"
                    aria-label={`Reschedule ${task.title}`}
                    value={task.scheduledDate}
                    onChange={(e) => {
                      if (e.target.value) onRescheduleTask(task.id, e.target.value);
                    }}
                    className="px-2 py-1 bg-[#F5F4EE] border border-[#DBD7CB] rounded-lg text-[11px] text-[#18221D]"
                  />
                  <button
                    type="button"
                    onClick={() => onToggleTask(task.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                      task.completed
                        ? 'bg-[#EFECE3] text-[#3F4D45]'
                        : 'bg-[#1B3020] text-white hover:bg-[#234729]'
                    }`}
                  >
                    {task.completed ? 'Undo' : 'Complete'}
                  </button>
                  {task.isCustom && (
                    <button
                      type="button"
                      onClick={() => onDeleteCustomTask(task.id)}
                      className="p-1.5 text-[#59655E] hover:text-[#B91C1C] cursor-pointer"
                      aria-label="Delete personal task"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
