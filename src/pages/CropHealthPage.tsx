import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileWarning,
  Loader2,
  MessageSquare,
  ScanSearch,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { CROP_BY_ID, INDIAN_CROPS } from '../data/crops';
import { USER_SOIL_BY_ID } from '../data/soils';
import {
  AppLanguage,
  CropHealthAnalysis,
  FarmProfile,
  WeatherSnapshot,
} from '../types/bhumi';
import { getUiStrings } from '../utils/i18n';

interface CropHealthPageProps {
  farm: FarmProfile;
  weather: WeatherSnapshot;
  language: AppLanguage;
  latestAnalysis: CropHealthAnalysis | null;
  onSaveAnalysis: (analysis: CropHealthAnalysis | null) => void;
  onAskAssistant: (prompt?: string) => void;
}

async function prepareImagePayload(
  file: File
): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  const objectUrl = URL.createObjectURL(file);

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1280;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Could not process image in browser.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(outMime, 0.86);
        const base64 = dataUrl.split(',')[1] ?? '';
        URL.revokeObjectURL(objectUrl);
        resolve({ base64, mimeType: outMime, previewUrl: dataUrl });
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Unable to read image file. Please select a valid JPG, PNG, or WEBP photo.'));
    };
    img.src = objectUrl;
  });
}

export const CropHealthPage: React.FC<CropHealthPageProps> = ({
  farm,
  weather,
  language,
  latestAnalysis,
  onSaveAnalysis,
  onAskAssistant,
}) => {
  const t = getUiStrings(language);
  const [selectedCropId, setSelectedCropId] = useState(farm.primaryCropId);
  const [farmerNotes, setFarmerNotes] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('image/jpeg');
  const [dragActive, setDragActive] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const activeCrop = CROP_BY_ID[selectedCropId] ?? INDIAN_CROPS[0];
  const activeSoilLabel = (USER_SOIL_BY_ID[farm.soilChoice] ?? USER_SOIL_BY_ID['unknown']).label;

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select an image file (JPG, PNG, or WEBP).');
      return;
    }
    try {
      const prepared = await prepareImagePayload(file);
      setPreviewUrl(prepared.previewUrl);
      setImageBase64(prepared.base64);
      setMimeType(prepared.mimeType);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load image.');
    }
  };

  const handleAnalyze = async () => {
    if (!imageBase64) {
      setErrorMsg('Please upload or capture a clear photo of the affected leaf, stem, or plant.');
      return;
    }

    setAnalyzing(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/crop-health/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType,
          cropName: activeCrop.cropName,
          varietyName: activeCrop.varietyName,
          soilLabel: activeSoilLabel,
          locationName: farm.resolvedLocationName || farm.locationQuery,
          weatherSummary: `${weather.temperatureC}°C, ${weather.humidityPct}% humidity, ${weather.condition} (${weather.sourceLabel})`,
          farmerNotes,
          language,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(
          data?.error || 'Could not analyze photo right now. Please try again.'
        );
        setAnalyzing(false);
        return;
      }

      if (data?.analysis) {
        onSaveAnalysis(data.analysis as CropHealthAnalysis);
      }
    } catch {
      setErrorMsg('Network error reaching the AI screening server. Please try again.');
    } finally {
      setAnalyzing(false);
    }
  };

  const clearPhoto = () => {
    setPreviewUrl(null);
    setImageBase64(null);
    setErrorMsg(null);
  };

  const confidenceBadgeClass = (level: string) => {
    const l = level.toLowerCase();
    if (l.includes('high')) return 'bg-[#ECFDF5] border border-[#6EE7B7] text-[#065F46]';
    if (l.includes('moderate')) return 'bg-[#FFFBEB] border border-[#FCD34D] text-[#92400E]';
    return 'bg-[#FEF2F2] border border-[#FCA5A5] text-[#991B1B]';
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header Banner */}
      <section className="agrivision-hero-gradient text-[#132217] rounded-xl border border-[#DCE7D7] overflow-hidden shadow-sm">
        <div className="h-[3px] w-full agrivision-accent-bar" />
        <div className="p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-bold tracking-wide text-[#9A6B04]">
              Photo Screening · Preliminary Aid Only
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#132217] mt-1.5">
              {t.cropHealth.heading}
            </h1>
            <p className="text-sm text-[#384F3C] mt-1.5 max-w-2xl leading-relaxed">
              Upload or snap a close-up photo of spotted, curled, or yellowing leaves. We compare symptoms against your selected crop, soil, and weather to suggest safe preventive steps.
            </p>
          </div>

          <div className="bg-white border border-[#DCE7D7] rounded-lg px-4 py-2.5 text-xs shadow-xs">
            <div className="text-[#4A614E]">Active Crop on Farm</div>
            <div className="font-bold text-[#132217] mt-0.5">
              {activeCrop.varietyName.split(' (')[0]}
            </div>
            <div className="text-[#1E6B2B] font-semibold mt-0.5">{activeSoilLabel}</div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Upload and Context Panel (Crisp White Card) */}
        <section className="lg:col-span-5 agrivision-white-card rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-[#DCE7D7] pb-3">
            <h2 className="font-display text-lg font-bold text-[#0D1B10]">
              1. Photo and Crop Details
            </h2>
            <span className="text-xs font-medium text-[#4A614E]">JPG / PNG / WEBP</span>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E3323] mb-1.5">
              Crop Being Checked (auto-filled from My Farm)
            </label>
            <select
              value={selectedCropId}
              onChange={(e) => setSelectedCropId(e.target.value)}
              className="agrivision-light-select w-full bg-white border border-[#C6D5C2] rounded-lg px-3 py-2 text-sm text-[#0D1B10] focus:outline-none focus:border-[#267B33]"
            >
              {INDIAN_CROPS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.varietyName} ({c.plantKind})
                </option>
              ))}
            </select>
          </div>

          {/* Drag and Drop + Preview Box */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              handleFilePicked(e.dataTransfer.files?.[0]);
            }}
            className={`border-2 border-dashed rounded-xl p-4 text-center transition-all ${
              dragActive
                ? 'border-[#267B33] bg-[#EAF5E8]'
                : 'border-[#9AB895] bg-[#F5F8F3] hover:border-[#267B33]'
            }`}
          >
            {previewUrl ? (
              <div className="space-y-3">
                <div className="relative rounded-lg overflow-hidden bg-[#EFF4EC] border border-[#DCE7D7] max-h-64 flex items-center justify-center">
                  <img
                    src={previewUrl}
                    alt="Uploaded crop symptom preview"
                    className="max-h-64 w-auto object-contain"
                  />
                  <button
                    type="button"
                    onClick={clearPhoto}
                    className="absolute top-2 right-2 p-1.5 rounded-md bg-black/80 text-white hover:bg-black cursor-pointer"
                    aria-label="Remove photo"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="text-xs text-[#4A614E]">
                  Make sure leaves or spots are clearly in focus before analyzing.
                </div>
              </div>
            ) : (
              <div className="py-6 space-y-3">
                <Upload className="w-8 h-8 text-[#1E6B2B] mx-auto" />
                <div>
                  <div className="text-sm font-bold text-[#0D1B10]">
                    {t.cropHealth.uploadPrompt}
                  </div>
                  <p className="text-xs text-[#4A614E] mt-1">
                    Drag and drop a photo here, choose a file, or use your phone camera in bright daylight.
                  </p>
                </div>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => handleFilePicked(e.target.files?.[0])}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => handleFilePicked(e.target.files?.[0])}
              className="hidden"
            />

            <div className="flex flex-wrap items-center justify-center gap-2 mt-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-[#C6D5C2] hover:border-[#267B33] text-xs font-semibold text-[#0D1B10] transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[#1E6B2B]" />
                Choose Photo
              </button>
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-[#C6D5C2] hover:border-[#267B33] text-xs font-semibold text-[#0D1B10] transition-colors cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-[#9A6B04]" />
                Use Camera
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E3323] mb-1.5">
              Optional Notes (since when, spreading fast, insects seen?)
            </label>
            <textarea
              rows={2}
              value={farmerNotes}
              onChange={(e) => setFarmerNotes(e.target.value)}
              placeholder="e.g., Yellow spots started 3 days ago on lower leaves after rain..."
              className="w-full bg-white border border-[#C6D5C2] rounded-lg px-3 py-2 text-sm text-[#0D1B10] placeholder:text-[#6B7F6E] focus:outline-none focus:border-[#267B33]"
            />
          </div>

          {errorMsg && (
            <div className="bg-[#FEF2F2] border border-[#FCA5A5] text-[#991B1B] rounded-lg p-3 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleAnalyze}
            disabled={analyzing || !imageBase64}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg agrivision-btn-gradient disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
          >
            {analyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Inspecting Crop Photo...
              </>
            ) : (
              <>
                <ScanSearch className="w-4 h-4 text-[#F5C72E]" />
                {t.cropHealth.analyzeBtn}
              </>
            )}
          </button>
        </section>

        {/* Screening Result Panel (Crisp White Card) */}
        <section className="lg:col-span-7 space-y-4">
          {!latestAnalysis ? (
            <div className="agrivision-white-card rounded-xl p-6 sm:p-8 space-y-4">
              <h2 className="font-display text-lg font-bold text-[#0D1B10]">
                How to Take a Useful Leaf / Crop Photo
              </h2>
              <ul className="space-y-3 text-sm text-[#2B402F]">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#1E6B2B] shrink-0 mt-0.5" />
                  <span>Hold your camera 15–25 cm away from one affected leaf, stem, or pod in daylight.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#1E6B2B] shrink-0 mt-0.5" />
                  <span>Avoid strong shadows or blurry motion—tap the leaf on your screen to focus first.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#1E6B2B] shrink-0 mt-0.5" />
                  <span>If you see aphids or whiteflies under leaves, take a close-up of the underside too.</span>
                </li>
              </ul>

              <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-lg p-4 text-xs text-[#78350F]">
                <strong className="text-[#92400E]">Honest Safety Notice:</strong> AI photo analysis is a preliminary screening aid—not a guaranteed diagnosis. Always verify before spraying chemical pesticides or mixing inputs.
              </div>
            </div>
          ) : !latestAnalysis.imageClear ? (
            <div className="bg-[#FFFBEB] border border-[#F59E0B] rounded-xl p-6 space-y-3">
              <div className="flex items-center gap-2 text-[#92400E] font-bold text-sm">
                <FileWarning className="w-5 h-5" />
                Clearer Photo Needed
              </div>
              <p className="text-sm text-[#0D1B10]">{latestAnalysis.clarityNote}</p>
              <p className="text-xs text-[#78350F]">
                Try capturing a sharp daylight close-up showing the affected leaves or insects clearly, then run the check again.
              </p>
            </div>
          ) : (
            <div className="agrivision-white-card rounded-xl p-5 sm:p-6 space-y-5">
              {/* Top Result Summary */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCE7D7] pb-4">
                <div>
                  <div className="text-xs font-medium text-[#4A614E]">
                    Screened for {latestAnalysis.analyzedCrop}
                  </div>
                  <h2 className="font-display text-xl font-bold text-[#0D1B10] mt-0.5">
                    {latestAnalysis.possibleCondition}
                  </h2>
                  <div className="text-xs text-[#384F3C] mt-1">
                    {latestAnalysis.clarityNote}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-md bg-[#F5F8F3] border border-[#D2DFCE] text-[#0D1B10] text-xs font-semibold">
                    {latestAnalysis.conditionCategory}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-md text-xs font-bold ${confidenceBadgeClass(
                      latestAnalysis.confidenceLevel
                    )}`}
                  >
                    Confidence: {latestAnalysis.confidenceLevel}
                  </span>
                </div>
              </div>

              {/* Symptoms and Causes */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-4 space-y-2">
                  <div className="text-xs font-bold text-[#0D1B10]">
                    Visible Symptoms Observed
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#2B402F]">
                    {latestAnalysis.visibleSymptoms.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="text-[#1E6B2B] font-bold">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-4 space-y-2">
                  <div className="text-xs font-bold text-[#0D1B10]">Possible Causes</div>
                  <ul className="space-y-1.5 text-xs text-[#2B402F]">
                    {latestAnalysis.possibleCauses.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="text-[#9A6B04] font-bold">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Preventive and Safe Treatment Categories */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#F2F8F1] border border-[#CBE0C7] rounded-xl p-4 space-y-2">
                  <div className="text-xs font-bold text-[#1E6B2B]">
                    Preventive Farm Steps
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#1E3323]">
                    {latestAnalysis.preventiveMeasures.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="font-mono font-bold text-[#1E6B2B]">{idx + 1}.</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-xl p-4 space-y-2">
                  <div className="text-xs font-bold text-[#92400E]">
                    Safe Treatment Categories (Verify Local Rate)
                  </div>
                  <ul className="space-y-1.5 text-xs text-[#78350F]">
                    {latestAnalysis.treatmentCategories.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span>•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* When to Consult Expert */}
              <div className="bg-[#FEF2F2] border border-[#FCA5A5] rounded-xl p-4 flex items-start gap-2.5 text-xs text-[#991B1B]">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
                <div>
                  <strong className="text-[#7F1D1D]">When to Consult KVK / Agriculture Officer: </strong>
                  {latestAnalysis.whenToConsultExpert}
                </div>
              </div>

              {/* Disclaimer and Follow-up Action */}
              <div className="pt-2 border-t border-[#DCE7D7] flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] text-[#4A614E]">
                  {latestAnalysis.disclaimer}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onAskAssistant(
                      `My Crop Health photo check suggested "${latestAnalysis.possibleCondition}" (${latestAnalysis.confidenceLevel} confidence). Based on my farm weather and crop stage, what safe steps should I take this week?`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg agrivision-btn-gradient text-white text-xs font-semibold cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-[#F5C72E]" />
                  Discuss with Farming Assistant
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
