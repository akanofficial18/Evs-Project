import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { BHUMI_IMAGES } from '../data/assets';
import { CROP_BY_ID, INDIAN_CROPS } from '../data/crops';
import { USER_SOIL_BY_ID } from '../data/soils';
import {
  AppLanguage,
  CropHealthAnalysis,
  DistrictData,
  FarmProfile,
  NavSectionId,
  SimulatorState,
  WeatherSnapshot,
} from '../types/bhumi';
import {
  BuiltCropCalendar,
  getCropTotalDurationDays,
} from '../utils/cropCalendarEngine';
import { getUiStrings } from '../utils/i18n';
import { formatAreaSummary } from '../utils/recommendationEngine';

interface HomePageProps {
  farm: FarmProfile;
  district: DistrictData;
  weather: WeatherSnapshot;
  simState: SimulatorState;
  calendar: BuiltCropCalendar;
  latestCropHealth: CropHealthAnalysis | null;
  language: AppLanguage;
  onNavigate: (section: NavSectionId) => void;
}

interface TutorialTrack {
  id: 'farm' | 'simulator' | 'health' | 'assistant';
  tabLabel: string;
  title: string;
  summary: string;
  image: string;
  imageAlt: string;
  targetNav: NavSectionId;
  actionLabel: string;
  steps: { number: string; title: string; detail: string }[];
}

const TUTORIAL_TRACKS: TutorialTrack[] = [
  {
    id: 'farm',
    tabLabel: '01. My Farm and Calendar',
    title: 'Set up your farm profile and crop calendar',
    summary:
      'Enter your real location, land size, soil type, and sowing date once. Your entries stay saved automatically across sessions.',
    image: BHUMI_IMAGES.organicHarvestRows,
    imageAlt: 'Thriving organic vegetable and wheat rows in warm morning light',
    targetNav: 'my-farm',
    actionLabel: 'Open My Farm',
    steps: [
      {
        number: 'Step 1',
        title: 'Enter Location and Land Area',
        detail:
          'Type your village, town, or district to fetch local Open-Meteo weather and set your plot size in acres or hectares.',
      },
      {
        number: 'Step 2',
        title: 'Select Soil Type and Crop',
        detail:
          'Pick your soil texture (or select "I don\'t know" for a quick jar-test guide) and choose your crop from the library.',
      },
      {
        number: 'Step 3',
        title: 'Add Sowing Date and Lab Report (Optional)',
        detail:
          'Enter your sowing date to sync the 10-stage Crop Calendar, and upload a Soil Health Card if you have tested pH or NPK.',
      },
      {
        number: 'Step 4',
        title: 'Track Daily and Upcoming Tasks',
        detail:
          'Mark tasks completed, reschedule dates if weather shifts, and add personal farm reminders.',
      },
    ],
  },
  {
    id: 'simulator',
    tabLabel: '02. 3D Simulator',
    title: 'Explore crop growth, roots, and soil layers in 3D',
    summary:
      'Visualize how different soils, water levels, and temperatures affect plant height, leaf colour, and root depth day by day.',
    image: BHUMI_IMAGES.soilProfileMacro,
    imageAlt: 'Cross-section of natural dark soil layers and root structures',
    targetNav: 'simulator',
    actionLabel: 'Open 3D Farm Simulator',
    steps: [
      {
        number: 'Step 1',
        title: 'Inspect Above and Below Ground',
        detail:
          'Drag across the 3D field to rotate, scroll to zoom, or click camera views (Soil Layers, Roots, Plants) to inspect root depth.',
      },
      {
        number: 'Step 2',
        title: 'Step Through Realistic Crop Days',
        detail:
          'Use Day -1 / +1 buttons, the day slider, or 1d/s and 3d/s speeds to watch germination through harvest maturity.',
      },
      {
        number: 'Step 3',
        title: 'Compare Soils and Stress Scenarios',
        detail:
          'Switch between soil textures or test Drought Stress, Low Nutrients, and Heavy Rain to compare model-estimated outcomes.',
      },
      {
        number: 'Step 4',
        title: 'Open Optional Advanced Sliders',
        detail:
          'Expand Optional Advanced Controls to adjust moisture, temperature, pH, irrigation method, or mixed 4x4 field plots.',
      },
    ],
  },
  {
    id: 'health',
    tabLabel: '03. Crop Health',
    title: 'Screen leaf or pest symptoms with a field photo',
    summary:
      'Upload or capture a clear daylight close-up of affected leaves to see preliminary observations and safe next steps.',
    image: BHUMI_IMAGES.farmerLeafInspection,
    imageAlt: 'Farmer inspecting green crop leaves closely in sunlight',
    targetNav: 'crop-health',
    actionLabel: 'Open Crop Health',
    steps: [
      {
        number: 'Step 1',
        title: 'Photograph One Affected Leaf Clearly',
        detail:
          'Hold the camera 15–25 cm away in natural daylight so spots, curling, or insects are sharp and in focus.',
      },
      {
        number: 'Step 2',
        title: 'Verify Your Crop and Add Notes',
        detail:
          'Your saved crop is pre-selected. Optionally add when symptoms started or if rain recently occurred.',
      },
      {
        number: 'Step 3',
        title: 'Review Preliminary Screening',
        detail:
          'Inspect visible symptoms, possible causes, preventive farm hygiene steps, and safe treatment categories.',
      },
      {
        number: 'Step 4',
        title: 'Confirm Before Spraying',
        detail:
          'Photo analysis is a preliminary screening tool, not a lab diagnosis—always confirm dosages with your local KVK officer.',
      },
    ],
  },
  {
    id: 'assistant',
    tabLabel: '04. Farming Assistant',
    title: 'Ask practical questions in English, Hindi, or Marathi',
    summary:
      'Get tailored guidance grounded in your saved soil, crop stage, live weather, calendar tasks, and latest photo check.',
    image: BHUMI_IMAGES.heritageSeeds,
    imageAlt: 'Bowls of Indian grain and pulse varieties on wooden surface',
    targetNav: 'assistant',
    actionLabel: 'Open Farming Assistant',
    steps: [
      {
        number: 'Step 1',
        title: 'Choose Your Preferred Language',
        detail:
          'Switch between English, हिन्दी, or मराठी anytime in the assistant or website footer.',
      },
      {
        number: 'Step 2',
        title: 'Review Grounded Farm Context',
        detail:
          'The top bar shows the exact farm profile, weather source, and soil report status the advisor uses.',
      },
      {
        number: 'Step 3',
        title: 'Click a Starter Question or Type Your Own',
        detail:
          'Ask whether to irrigate today, why leaves look yellow, or what weekly tasks need priority.',
      },
      {
        number: 'Step 4',
        title: 'Follow Transparent Explanations',
        detail:
          'Every answer separates measured facts from estimates and explains why each action is suggested.',
      },
    ],
  },
];

function formatStageLabel(stage: SimulatorState['growthStage']): string {
  if (stage === 'seed') return 'Germination and Sprouting';
  if (stage === 'vegetative') return 'Vegetative Growth';
  if (stage === 'flowering') return 'Flowering Stage';
  return 'Grain / Fruit Maturity';
}

export const HomePage: React.FC<HomePageProps> = ({
  farm,
  weather,
  simState,
  calendar,
  latestCropHealth,
  language,
  onNavigate,
}) => {
  const t = getUiStrings(language);
  const [activeTutorialId, setActiveTutorialId] = useState<TutorialTrack['id']>('farm');

  const activeCrop =
    CROP_BY_ID[simState.cropId] ?? CROP_BY_ID[farm.primaryCropId] ?? INDIAN_CROPS[0];
  const activeSoil = USER_SOIL_BY_ID[simState.soilChoice] ?? USER_SOIL_BY_ID['unknown'];
  const totalDays = getCropTotalDurationDays(activeCrop);

  const activeTutorial =
    TUTORIAL_TRACKS.find((item) => item.id === activeTutorialId) ?? TUTORIAL_TRACKS[0];

  return (
    <div className="space-y-0">
      {/* 1. Sunlit Daylight Editorial Hero (Matches Original Light Design + Logo Sun/Sprout Accents) */}
      <section className="relative bg-white text-[#132217] overflow-hidden border-b border-[#DCE7D7]">
        <img
          src={BHUMI_IMAGES.heroFarmland}
          alt="Sunlit cultivated farm rows across natural landscape"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-45"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(100deg, rgba(255, 255, 255, 0.96) 0%, rgba(247, 250, 244, 0.90) 48%, rgba(252, 249, 236, 0.55) 85%, rgba(245, 199, 46, 0.16) 100%)',
          }}
        />

        <div className="relative z-10 max-w-[1320px] mx-auto px-4 sm:px-8 pt-12 pb-16 sm:pt-16 sm:pb-20">
          <div className="max-w-2xl space-y-5">
            <div className="flex items-center gap-2.5 text-xs font-bold tracking-wide text-[#1E6B2B]">
              <span className="inline-flex items-center justify-center w-7 h-7 bg-white rounded-lg p-0.5 shrink-0 ring-1 ring-[#DCE7D7] shadow-sm">
                <img
                  src="/assets/aistudio/image_98e911e5.png"
                  alt="AgriVision logo"
                  className="w-full h-full object-contain"
                />
              </span>
              <span>AgriVision · Practical Farm Management, Soil, Weather and 3D Crop Planning</span>
            </div>

            <h1
              className="font-display font-bold text-[#132217] leading-[1.08] tracking-tight text-balance"
              style={{ fontSize: 'clamp(2.25rem, 4.2vw, 3.75rem)' }}
            >
              Clear Soil, Crop and Daily Care Guidance for Your Farm.
            </h1>

            <p className="text-base text-[#384F3C] leading-relaxed max-w-xl">
              Manage your plot details and crop calendar, explore root growth in 3D, check leaf photos for visible symptoms, and ask grounded questions in your own language.
            </p>

            <div className="flex flex-wrap items-center gap-5 pt-2">
              <button
                type="button"
                onClick={() => onNavigate(farm.isConfigured ? 'simulator' : 'my-farm')}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg agrivision-btn-gradient text-white text-sm font-bold cursor-pointer"
              >
                {farm.isConfigured ? t.home.openSimulator : 'Set Up My Farm'}
                <ArrowRight className="w-4 h-4 text-[#F5C72E]" />
              </button>

              <a
                href="#tutorials"
                className="text-sm font-semibold text-[#1E6B2B] hover:text-[#132217] underline underline-offset-4 transition-colors duration-150"
              >
                Read Step-by-Step Tutorials
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Saved Farm and Today's Status Strip */}
      <section className="max-w-[1320px] mx-auto px-4 sm:px-8 pt-8 pb-10">
        <div className="agrivision-white-card rounded-xl overflow-hidden">
          <div className="h-[3px] w-full agrivision-accent-bar" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#DCE7D7]">
            <div className="p-5 space-y-1.5 hover:bg-[#F7FAF4] transition-colors duration-150">
              <div className="text-xs font-medium text-[#4A614E]">Saved Farm and Crop</div>
              <div className="font-display text-base font-bold text-[#132217] truncate">
                {activeCrop.varietyName.split(' (')[0]}
              </div>
              <div className="text-xs text-[#384F3C] truncate">
                {farm.resolvedLocationName || farm.locationQuery} ·{' '}
                {formatAreaSummary(farm.landArea, farm.areaUnit)} · {activeSoil.label}
              </div>
            </div>

            <div className="p-5 space-y-1.5 hover:bg-[#F7FAF4] transition-colors duration-150">
              <div className="text-xs font-medium text-[#4A614E]">Growth Stage and Calendar</div>
              <div className="font-display text-base font-bold text-[#1E6B2B]">
                {formatStageLabel(simState.growthStage)}
              </div>
              <div className="text-xs text-[#384F3C] font-mono tabular-nums">
                Day {simState.simulatedDay} of {totalDays} · {calendar.overdue.length + calendar.today.length} tasks due
              </div>
            </div>

            <div className="p-5 space-y-1.5 hover:bg-[#F7FAF4] transition-colors duration-150">
              <div className="text-xs font-medium text-[#4A614E]">
                {weather.source === 'live-open-meteo'
                  ? 'Live Local Weather (Open-Meteo)'
                  : weather.source === 'illustrative-baseline'
                  ? 'Estimated Seasonal Baseline'
                  : 'Weather Unavailable'}
              </div>
              <div className="font-display text-base font-bold text-[#9A6B04] font-mono tabular-nums">
                {weather.source === 'unavailable'
                  ? 'Unavailable'
                  : `${weather.temperatureC}°C · ${weather.humidityPct}% Humidity`}
              </div>
              <div className="text-xs text-[#384F3C] truncate">
                {weather.source === 'illustrative-baseline'
                  ? 'Not a live forecast (monthly avg)'
                  : weather.condition}
              </div>
            </div>

            <div className="p-5 space-y-1.5 hover:bg-[#F7FAF4] transition-colors duration-150">
              <div className="text-xs font-medium text-[#4A614E]">Latest Leaf Health Check</div>
              <div className="font-display text-base font-bold text-[#132217] truncate">
                {latestCropHealth ? latestCropHealth.possibleCondition : 'No photo checked yet'}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('crop-health')}
                className="text-xs font-bold text-[#1E6B2B] hover:text-[#3E912C] hover:underline transition-colors cursor-pointer"
              >
                {latestCropHealth ? 'View screening details' : 'Upload a leaf photo'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Website Overview — Clean White Cards on Bright Botanical Canvas */}
      <section className="max-w-[1320px] mx-auto px-4 sm:px-8 py-10 border-t border-[#DCE7D7]">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-5 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <div className="text-xs font-bold text-[#9A6B04] tracking-wide">
                Website Overview
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#132217] leading-tight text-balance">
                Four connected tools built around one saved farm profile.
              </h2>
              <p className="text-sm text-[#384F3C] leading-relaxed">
                Every tab works independently while sharing your saved soil, crop, sowing date, and local weather so you never have to re-enter your farm details.
              </p>
            </div>

            <div className="relative rounded-xl overflow-hidden border border-[#DCE7D7] aspect-[4/3] bg-white shadow-sm group">
              <img
                src={BHUMI_IMAGES.farmerLeafInspection}
                alt="Farmer checking green crop leaves in morning light"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
              />
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  background:
                    'linear-gradient(180deg, transparent 52%, rgba(19, 34, 23, 0.78) 100%)',
                }}
              />
              <div className="absolute bottom-4 left-4 right-4 text-xs font-medium text-white">
                Built for field clarity — live local weather, realistic crop cycles, and visual root depth checks.
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              {
                num: '01.',
                title: 'My Farm and Crop Calendar',
                nav: 'my-farm' as NavSectionId,
                cta: 'Manage My Farm',
                desc: 'Save your location, plot size, soil type, crop variety, and sowing date. Review soil suitability, fertilizer provenance, and your 10-stage seasonal task calendar.',
              },
              {
                num: '02.',
                title: '3D Farm Simulator',
                nav: 'simulator' as NavSectionId,
                cta: 'Open 3D Simulator',
                desc: 'Step through realistic day-by-day crop growth from seed to harvest. Inspect root penetration, underground soil layers, and stress responses as you switch soils or weather.',
              },
              {
                num: '03.',
                title: 'Crop Health Photo Check',
                nav: 'crop-health' as NavSectionId,
                cta: 'Check Leaf Health',
                desc: 'Upload or capture a close-up leaf photo to receive preliminary visual screening, visible symptom notes, preventive practices, and safe treatment categories.',
              },
              {
                num: '04.',
                title: 'Farming Assistant',
                nav: 'assistant' as NavSectionId,
                cta: 'Ask Assistant',
                desc: 'Ask practical questions about today’s irrigation, yellowing leaves, or weekly care in English, Hindi, or Marathi—grounded directly in your saved farm data.',
              },
            ].map((item) => (
              <button
                key={item.num}
                type="button"
                onClick={() => onNavigate(item.nav)}
                className="agrivision-white-interactive-card rounded-xl p-6 text-left flex flex-col justify-between gap-5 group cursor-pointer"
              >
                <div className="space-y-2.5">
                  <div className="font-mono text-xs font-bold text-[#9A6B04]">
                    {item.num}
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#132217] group-hover:text-[#1E6B2B] transition-colors">
                    {item.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#384F3C] leading-relaxed">
                    {item.desc}
                  </p>
                </div>

                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1E6B2B] group-hover:text-[#267B33] transition-colors">
                  <span>{item.cta}</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-1" />
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Interactive Step-by-Step Website Tutorials */}
      <section
        id="tutorials"
        className="agrivision-surface-gradient border-y border-[#DCE7D7] py-14 sm:py-16"
      >
        <div className="max-w-[1320px] mx-auto px-4 sm:px-8 space-y-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <div className="text-xs font-bold text-[#9A6B04] tracking-wide">
                Step-by-Step Tutorials
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#132217] text-balance">
                How to use each part of AgriVision on your farm.
              </h2>
            </div>

            {/* Clean Interactive Tutorial Switcher */}
            <div className="flex flex-wrap gap-1.5 bg-white p-1.5 rounded-xl border border-[#DCE7D7] shadow-sm">
              {TUTORIAL_TRACKS.map((track) => {
                const isSelected = track.id === activeTutorialId;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => setActiveTutorialId(track.id)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? 'agrivision-btn-gradient text-white shadow-sm'
                        : 'text-[#384F3C] hover:text-[#132217] hover:bg-[#F5F8F3]'
                    }`}
                  >
                    {track.tabLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            key={activeTutorial.id}
            className="agrivision-white-card agrivision-panel-enter rounded-xl grid grid-cols-1 lg:grid-cols-12 overflow-hidden"
          >
            <div className="lg:col-span-5 relative bg-[#F5F8F3] min-h-[260px] overflow-hidden">
              <img
                src={activeTutorial.image}
                alt={activeTutorial.imageAlt}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <div>
                  <h3 className="font-display text-xl sm:text-2xl font-bold text-[#132217]">
                    {activeTutorial.title}
                  </h3>
                  <p className="text-sm text-[#384F3C] mt-1.5 leading-relaxed">
                    {activeTutorial.summary}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  {activeTutorial.steps.map((step) => (
                    <div
                      key={step.number}
                      className="border-t border-[#DCE7D7] pt-3 space-y-1"
                    >
                      <div className="font-mono text-xs font-bold text-[#1E6B2B]">
                        {step.number}
                      </div>
                      <div className="text-sm font-bold text-[#132217]">{step.title}</div>
                      <p className="text-xs text-[#384F3C] leading-relaxed">{step.detail}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-[#DCE7D7] flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[#4A614E]">
                  Your progress and saved crop remain active when switching tabs.
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate(activeTutorial.targetNav)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg agrivision-btn-gradient text-white text-xs font-semibold cursor-pointer"
                >
                  {activeTutorial.actionLabel}
                  <ArrowRight className="w-3.5 h-3.5 text-[#F5C72E]" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
