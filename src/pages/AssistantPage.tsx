import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Loader2,
  Send,
  Trash2,
  User,
} from 'lucide-react';
import { CROP_BY_ID, INDIAN_CROPS } from '../data/crops';
import { USER_SOIL_BY_ID } from '../data/soils';
import {
  AppLanguage,
  AssistantMessage,
  CropHealthAnalysis,
  CropTaskItem,
  DistrictData,
  FarmProfile,
  SimulatorState,
  WeatherSnapshot,
} from '../types/bhumi';
import { BuiltCropCalendar, getCropTotalDurationDays } from '../utils/cropCalendarEngine';
import { getUiStrings, LANGUAGE_LABELS } from '../utils/i18n';
import {
  estimateCropYield,
  evaluateCropVisualResponse,
} from '../utils/soilComparisonEngine';

interface AssistantPageProps {
  farm: FarmProfile;
  district: DistrictData;
  weather: WeatherSnapshot;
  simState: SimulatorState;
  calendar: BuiltCropCalendar;
  latestCropHealth: CropHealthAnalysis | null;
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  messages: AssistantMessage[];
  onChangeMessages: (next: AssistantMessage[]) => void;
  pendingPrompt: string | null;
  onConsumePendingPrompt: () => void;
}

const STARTER_QUESTIONS: { label: string; prompt: string }[] = [
  {
    label: 'Should I irrigate today?',
    prompt: 'Should I irrigate my crop today based on my soil, crop stage, and local weather?',
  },
  {
    label: 'What nutrients does my crop need?',
    prompt: 'What nutrients does my crop need right now, and what should I check before buying fertilizer?',
  },
  {
    label: 'Is my crop suitable for this soil?',
    prompt: 'Is my selected crop a good match for my soil type and current conditions? Explain why.',
  },
  {
    label: 'Why are leaves turning yellow?',
    prompt: 'Why might my crop leaves turn yellow at this stage, and how can I tell waterlogging from nutrient shortage?',
  },
  {
    label: 'What should I do this week?',
    prompt: 'Looking at my crop calendar and current weather, what are the top 3 farm tasks I should do this week?',
  },
  {
    label: 'Weather stress protection',
    prompt: 'How can I protect my crop if there is sudden heat or heavy rainfall this week?',
  },
];

export const AssistantPage: React.FC<AssistantPageProps> = ({
  farm,
  district,
  weather,
  simState,
  calendar,
  latestCropHealth,
  language,
  onChangeLanguage,
  messages,
  onChangeMessages,
  pendingPrompt,
  onConsumePendingPrompt,
}) => {
  const t = getUiStrings(language);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const activeCrop = CROP_BY_ID[simState.cropId] ?? CROP_BY_ID[farm.primaryCropId] ?? INDIAN_CROPS[0];
  const activeSoil = USER_SOIL_BY_ID[simState.soilChoice] ?? USER_SOIL_BY_ID['unknown'];
  const totalDays = getCropTotalDurationDays(activeCrop);

  const visualSummary = useMemo(
    () =>
      evaluateCropVisualResponse({
        crop: activeCrop,
        soilChoice: simState.soilChoice,
        irrigation: simState.irrigation,
        temperatureC: simState.temperatureC,
        moisturePct: simState.moisture,
        rainfallPct: simState.rainfall,
        sunlightHours: simState.sunlightHours,
        soilPh: simState.soilPh,
        nutrientLevel: simState.nutrientLevel,
        fertilizerKgPerAcre: simState.fertilizerKgPerAcre,
        annualRainfallMm: district.annualRainfallMm,
      }),
    [activeCrop, district.annualRainfallMm, simState]
  );

  const yieldEst = useMemo(
    () =>
      estimateCropYield({
        crop: activeCrop,
        soilChoice: simState.soilChoice,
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
    [activeCrop, district.annualRainfallMm, farm.areaUnit, farm.landArea, simState]
  );

  const farmContext = useMemo(() => {
    const pickTaskSummary = (item: CropTaskItem) =>
      `${item.title} (${item.scheduledDate}${item.isEstimatedDate ? ', estimated' : ''})`;

    return {
      farmerEnteredData: {
        farmConfigured: farm.isConfigured,
        location: farm.resolvedLocationName || farm.locationQuery,
        landArea: `${farm.landArea} ${farm.areaUnit}`,
        soilType: activeSoil.label,
        selectedCrop: activeCrop.varietyName,
        plantKind: activeCrop.plantKind,
        sowingDate: farm.sowingDate || 'Not entered (calendar dates estimated)',
        irrigationMethod: simState.irrigation,
      },
      soilTestMeasurements: farm.soilTestReport
        ? {
            uploaded: true,
            fileName: farm.soilTestReport.fileName,
            ph: farm.soilTestReport.ph ?? 'Not listed',
            nitrogen: farm.soilTestReport.nitrogenStatus ?? 'Not listed',
            phosphorus: farm.soilTestReport.phosphorusStatus ?? 'Not listed',
            potassium: farm.soilTestReport.potassiumStatus ?? 'Not listed',
            organicCarbonPct: farm.soilTestReport.organicCarbonPct ?? 'Not listed',
          }
        : {
            uploaded: false,
            note: 'No lab soil test uploaded — soil pH/NPK values are unmeasured estimates.',
          },
      weatherStatus: {
        source: weather.source,
        sourceLabel: weather.sourceLabel,
        temperatureC: weather.temperatureC,
        humidityPct: weather.humidityPct,
        rainfallMm: weather.rainfallMm,
        condition: weather.condition,
        next3DaysForecast: weather.forecast.slice(0, 3),
      },
      simulatorEstimates: {
        disclaimer: 'Model-generated estimate from simplified educational simulation, not field measurement.',
        simulatedDay: `${simState.simulatedDay} of ${totalDays} days`,
        growthStage: simState.growthStage,
        simulatedSoilMoisturePct: simState.moisture,
        simulatedTempC: simState.temperatureC,
        soilCropVerdict: visualSummary.verdictText,
        estimatedYield: `${yieldEst.formattedPerUnit} (Total ~${yieldEst.formattedTotal}, ${yieldEst.yieldPercentOfOptimal}% of ideal benchmark)`,
        mainLimiter: yieldEst.mainLimiter,
      },
      cropCalendarSummary: {
        overdueTasks: calendar.overdue.slice(0, 3).map(pickTaskSummary),
        todayTasks: calendar.today.slice(0, 3).map(pickTaskSummary),
        upcomingTasks: calendar.upcoming.slice(0, 4).map(pickTaskSummary),
      },
      latestCropHealthScreening: latestCropHealth
        ? {
            disclaimer: latestCropHealth.disclaimer,
            analyzedCrop: latestCropHealth.analyzedCrop,
            possibleCondition: latestCropHealth.possibleCondition,
            category: latestCropHealth.conditionCategory,
            confidence: latestCropHealth.confidenceLevel,
            visibleSymptoms: latestCropHealth.visibleSymptoms,
          }
        : null,
    };
  }, [
    activeCrop.plantKind,
    activeCrop.varietyName,
    activeSoil.label,
    calendar.overdue,
    calendar.today,
    calendar.upcoming,
    farm,
    latestCropHealth,
    simState,
    totalDays,
    visualSummary.verdictText,
    weather,
    yieldEst,
  ]);

  const sendMessage = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || sending) return;

    const userMsg: AssistantMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
      createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    onChangeMessages(nextHistory);
    setInputText('');
    setErrorMsg(null);
    setSending(true);

    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          language,
          farmContext,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data?.reply) {
        setErrorMsg(data?.error || 'Could not reach the Farming Assistant right now.');
        setSending(false);
        return;
      }

      const aiMsg: AssistantMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        text: data.reply,
        createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      onChangeMessages([...nextHistory, aiMsg]);
    } catch {
      setErrorMsg('Network error reaching the Farming Assistant server.');
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (pendingPrompt) {
      const p = pendingPrompt;
      onConsumePendingPrompt();
      sendMessage(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  return (
    <div className="space-y-5 pb-8">
      {/* Header and Grounded Context Strip */}
      <section className="agrivision-hero-gradient text-[#132217] rounded-xl overflow-hidden border border-[#DCE7D7] shadow-sm">
        <div className="h-[3px] w-full agrivision-accent-bar" />
        <div className="p-5 sm:p-7 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs font-bold text-[#9A6B04]">
                Grounded Farming Guidance · English, हिन्दी and मराठी
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#132217] mt-1">
                {t.assistant.heading}
              </h1>
              <p className="text-sm text-[#384F3C] mt-1 max-w-2xl">
                Ask practical questions about irrigation, soil care, weather risks, or symptoms. Every answer uses your saved farm details below.
              </p>
            </div>

            <div className="flex items-center gap-1.5 bg-[#EFF4EC] p-1 rounded-lg border border-[#DCE7D7]">
              {(['en', 'hi', 'mr'] as AppLanguage[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => onChangeLanguage(lang)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all duration-150 cursor-pointer ${
                    language === lang
                      ? 'agrivision-btn-gradient text-white shadow-sm'
                      : 'text-[#384F3C] hover:text-[#132217] hover:bg-white'
                  }`}
                >
                  {LANGUAGE_LABELS[lang]}
                </button>
              ))}
            </div>
          </div>

          {/* Live Context Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-[#DCE7D7] text-xs">
            <div>
              <div className="text-[#4A614E]">Saved Crop and Soil</div>
              <div className="font-bold text-[#132217] mt-0.5 truncate">
                {activeCrop.varietyName.split(' (')[0]} · {activeSoil.label}
              </div>
            </div>
            <div>
              <div className="text-[#4A614E]">Stage and Location</div>
              <div className="font-bold text-[#132217] mt-0.5 truncate">
                Day {simState.simulatedDay}/{totalDays} ({simState.growthStage}) · {farm.resolvedLocationName}
              </div>
            </div>
            <div>
              <div className="text-[#4A614E]">Weather Source</div>
              <div className="font-bold text-[#1E6B2B] mt-0.5 truncate">
                {weather.temperatureC}°C · {weather.source === 'live-open-meteo' ? 'Live Open-Meteo' : weather.sourceLabel}
              </div>
            </div>
            <div>
              <div className="text-[#4A614E]">Soil Report and Health</div>
              <div className="font-bold text-[#9A6B04] mt-0.5 truncate">
                {farm.soilTestReport ? 'Lab test attached' : 'No lab NPK'} ·{' '}
                {latestCropHealth ? latestCropHealth.possibleCondition : 'No recent photo check'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Chat Container (Crisp White Workspace) */}
      <section className="agrivision-white-card rounded-xl flex flex-col overflow-hidden">
        {/* Quick Question Chips */}
        <div className="border-b border-[#DCE7D7] bg-[#F5F8F3] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {STARTER_QUESTIONS.map((q) => (
              <button
                key={q.label}
                type="button"
                disabled={sending}
                onClick={() => sendMessage(q.prompt)}
                className="px-3 py-1.5 rounded-lg bg-white border border-[#C6D5C2] hover:border-[#267B33] text-xs font-semibold text-[#0D1B10] hover:text-[#1E6B2B] transition-all duration-150 cursor-pointer disabled:opacity-50"
              >
                {q.label}
              </button>
            ))}
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => onChangeMessages([])}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#4A614E] hover:text-[#DC2626] transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Chat
            </button>
          )}
        </div>

        {/* Message List */}
        <div className="p-4 sm:p-6 space-y-4 min-h-[360px] max-h-[540px] overflow-y-auto bg-white">
          {messages.length === 0 ? (
            <div className="py-12 text-center max-w-md mx-auto space-y-2.5">
              <Bot className="w-8 h-8 text-[#1E6B2B] mx-auto" />
              <div className="font-display text-base font-bold text-[#0D1B10]">
                Ask anything about your {activeCrop.varietyName.split(' (')[0]} farm
              </div>
              <p className="text-xs text-[#4A614E] leading-relaxed">
                Click one of the starter questions above or write your own question below. Answers clearly distinguish saved data, live weather, and model estimates.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && (
                    <div className="w-8 h-8 rounded-lg bg-[#EAF2E6] border border-[#C6D5C2] text-[#1E6B2B] flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="w-4 h-4" />
                    </div>
                  )}

                  <div
                    className={`max-w-[85%] sm:max-w-[75%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                      isUser
                        ? 'agrivision-btn-gradient text-white'
                        : 'bg-[#F3F7F1] border border-[#D2DFCE] text-[#0D1B10]'
                    }`}
                  >
                    <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                    <div
                      className={`text-[10px] mt-1.5 ${
                        isUser ? 'text-white/85' : 'text-[#4A614E]'
                      }`}
                    >
                      {msg.createdAt}
                    </div>
                  </div>

                  {isUser && (
                    <div className="w-8 h-8 rounded-lg bg-[#EAF2E6] border border-[#C6D5C2] text-[#1E6B2B] flex items-center justify-center shrink-0 mt-0.5">
                      <User className="w-4 h-4" />
                    </div>
                  )}
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex items-center gap-2.5 text-xs font-medium text-[#1E6B2B]">
              <Loader2 className="w-4 h-4 animate-spin text-[#9A6B04]" />
              <span>Checking your farm data and preparing advice...</span>
            </div>
          )}

          <div ref={endRef} />
        </div>

        {errorMsg && (
          <div className="mx-4 mb-3 bg-[#FEF2F2] border border-[#FCA5A5] text-[#991B1B] rounded-lg p-3 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(inputText);
          }}
          className="border-t border-[#DCE7D7] p-3 sm:p-4 bg-[#F5F8F3] flex items-center gap-2.5"
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={t.assistant.placeholder}
            className="flex-1 bg-white border border-[#C6D5C2] rounded-lg px-4 py-2.5 text-sm text-[#0D1B10] placeholder:text-[#6B7F6E] focus:outline-none focus:border-[#267B33]"
          />
          <button
            type="submit"
            disabled={sending || !inputText.trim()}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg agrivision-btn-gradient disabled:opacity-50 text-white text-sm font-semibold shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4 text-[#F5C72E]" />
            {t.assistant.sendBtn}
          </button>
        </form>
      </section>
    </div>
  );
};
