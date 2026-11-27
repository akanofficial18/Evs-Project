import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Scale,
  Search,
  X,
} from 'lucide-react';
import { CROP_BY_ID, INDIAN_CROPS } from '../../data/crops';
import { INDIAN_SOILS, SOIL_BY_ID, USER_SOIL_BY_ID } from '../../data/soils';
import {
  DistrictData,
  PlantKind,
  SoilId,
  UserSoilChoice,
  WeatherSnapshot,
} from '../../types/bhumi';
import {
  estimateCropYield,
  evaluateCropVisualResponse,
} from '../../utils/soilComparisonEngine';

interface CropLibraryModalProps {
  open: boolean;
  onClose: () => void;
  selectedCropId: string;
  soilChoice: UserSoilChoice;
  district: DistrictData;
  weather: WeatherSnapshot;
  onSelectForFarm: (cropId: string) => void;
  onSelectAndSimulate: (cropId: string) => void;
}

const KIND_TABS: ('All' | PlantKind)[] = ['All', 'Crop', 'Vegetable', 'Tree'];

export const CropLibraryModal: React.FC<CropLibraryModalProps> = ({
  open,
  onClose,
  selectedCropId,
  soilChoice,
  district,
  weather,
  onSelectForFarm,
  onSelectAndSimulate,
}) => {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'All' | PlantKind>('All');
  const [soilFilter, setSoilFilter] = useState<'All' | SoilId>('All');
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareA, setCompareA] = useState<string>(selectedCropId);
  const [compareB, setCompareB] = useState<string>('millet-bajra');

  useEffect(() => {
    setCompareA(selectedCropId);
  }, [selectedCropId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filteredCrops = useMemo(() => {
    const q = search.trim().toLowerCase();
    return INDIAN_CROPS.filter((c) => {
      if (kindFilter !== 'All' && c.plantKind !== kindFilter) return false;
      if (soilFilter !== 'All' && !c.suitableSoils.includes(soilFilter)) return false;
      if (q) {
        const hay = `${c.cropName} ${c.varietyName} ${c.category} ${c.plantKind} ${c.suitableRegions.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [search, kindFilter, soilFilter]);

  if (!open) return null;

  const activeSoilLabel = (USER_SOIL_BY_ID[soilChoice] ?? USER_SOIL_BY_ID['unknown']).label;
  const itemA = CROP_BY_ID[compareA] ?? INDIAN_CROPS[0];
  const itemB = CROP_BY_ID[compareB] ?? INDIAN_CROPS[1];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Crop Library"
      onClick={onClose}
    >
      <div
        className="bg-white border border-[#DCE7D7] rounded-xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl agrivision-panel-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="agrivision-hero-gradient text-[#132217] border-b border-[#DCE7D7]">
          <div className="h-[3px] w-full agrivision-accent-bar" />
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-[11px] font-bold text-[#9A6B04]">
                {INDIAN_CROPS.length} Indian Crops, Vegetables and Trees · Showing reference for {activeSoilLabel}
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#132217]">
                Crop Library and Side-by-Side Comparison
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-[#4A614E] hover:text-[#132217] hover:bg-[#EFF4EC] transition-colors cursor-pointer"
              aria-label="Close Crop Library"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="bg-[#F5F8F3] border-b border-[#DCE7D7] px-5 py-3.5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#4A614E] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search rice, tomato, mango, wheat, onion..."
                className="w-full pl-9 pr-3 py-2 bg-white border border-[#C6D5C2] rounded-lg text-sm text-[#0D1B10] placeholder:text-[#6B7F6E] focus:outline-none focus:border-[#267B33]"
              />
            </div>

            <select
              value={soilFilter}
              onChange={(e) => setSoilFilter(e.target.value as 'All' | SoilId)}
              className="agrivision-light-select bg-white border border-[#C6D5C2] rounded-lg px-3 py-2 text-sm text-[#0D1B10] focus:outline-none focus:border-[#267B33]"
            >
              <option value="All">All Soil Types</option>
              {INDIAN_SOILS.map((s) => (
                <option key={s.id} value={s.id}>
                  Suitable for {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {KIND_TABS.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setKindFilter(tab)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    kindFilter === tab
                      ? 'agrivision-btn-gradient text-white'
                      : 'bg-white border border-[#C6D5C2] text-[#1E3323] hover:border-[#267B33]'
                  }`}
                >
                  {tab === 'All' ? 'All Plants' : `${tab}s`}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setCompareOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#C6D5C2] hover:border-[#267B33] text-[#0D1B10] text-xs font-semibold transition-colors cursor-pointer"
            >
              <Scale className="w-3.5 h-3.5 text-[#1E6B2B]" />
              Compare Two Crops
              {compareOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#EEF3EC]">
          {compareOpen && (
            <div className="bg-white border border-[#DCE7D7] rounded-xl p-4 space-y-3 shadow-sm">
              <div className="text-xs font-bold text-[#1E6B2B]">
                Side-by-Side Plant Comparison (Reference Data)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[
                  { label: 'Plant A', value: compareA, onChange: setCompareA, item: itemA },
                  { label: 'Plant B', value: compareB, onChange: setCompareB, item: itemB },
                ].map((slot) => (
                  <div key={slot.label} className="bg-[#F5F8F3] rounded-lg p-3.5 border border-[#DCE7D7] space-y-2">
                    <select
                      value={slot.value}
                      onChange={(e) => slot.onChange(e.target.value)}
                      className="agrivision-light-select w-full bg-white border border-[#C6D5C2] rounded-lg px-3 py-1.5 text-sm font-medium text-[#0D1B10]"
                    >
                      {INDIAN_CROPS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.varietyName} ({c.plantKind})
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-[#4A614E]">Water Need:</span>{' '}
                        <strong className="text-[#0D1B10]">{slot.item.waterDemandLevel}</strong>
                      </div>
                      <div>
                        <span className="text-[#4A614E]">Drought Tol.:</span>{' '}
                        <strong className="text-[#0D1B10]">{slot.item.droughtTolerance}</strong>
                      </div>
                      <div>
                        <span className="text-[#4A614E]">Spacing:</span>{' '}
                        <strong className="text-[#0D1B10]">{slot.item.spacingLabel}</strong>
                      </div>
                      <div>
                        <span className="text-[#4A614E]">Seasons:</span>{' '}
                        <strong className="text-[#0D1B10]">{slot.item.seasons.join(', ')}</strong>
                      </div>
                    </div>
                    <p className="text-xs text-[#384F3C]">{slot.item.beginnerTip}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="text-[11px] text-[#384F3C] bg-white border border-[#DCE7D7] rounded-lg px-3.5 py-2">
            Reference guide values and model-estimated yields for planning. Actual field harvest depends on seed quality, weather, pest pressure, and management.
          </div>

          {filteredCrops.length === 0 ? (
            <div className="bg-white border border-[#DCE7D7] rounded-xl p-8 text-center">
              <p className="text-sm font-medium text-[#0D1B10]">No plants match your filter.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setKindFilter('All');
                  setSoilFilter('All');
                }}
                className="mt-3 px-4 py-2 rounded-lg agrivision-btn-gradient text-white text-xs font-semibold cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredCrops.map((crop) => {
                const isSelected = crop.id === selectedCropId;
                const visual = evaluateCropVisualResponse({
                  crop,
                  soilChoice,
                  temperatureC: weather.temperatureC,
                  annualRainfallMm: district.annualRainfallMm,
                });
                const yieldEst = estimateCropYield({
                  crop,
                  soilChoice,
                  temperatureC: weather.temperatureC,
                  annualRainfallMm: district.annualRainfallMm,
                });

                return (
                  <div
                    key={crop.id}
                    className={`agrivision-white-interactive-card rounded-xl p-4 flex flex-col justify-between ${
                      isSelected
                        ? 'border-[#1E6B2B] ring-2 ring-[#5EAD34]/35'
                        : ''
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-[#4A614E]">
                        <span>
                          {crop.plantKind} · {crop.seasons.join(' / ')}
                        </span>
                        <span
                          className={`font-bold ${
                            visual.tier === 'perfect'
                              ? 'text-[#1E6B2B]'
                              : visual.tier === 'can-grow'
                              ? 'text-[#B45309]'
                              : 'text-[#DC2626]'
                          }`}
                        >
                          {visual.shortTag}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-1">
                        <h3 className="font-display text-base font-bold text-[#0D1B10]">
                          {crop.varietyName}
                        </h3>
                        {isSelected && <CheckCircle2 className="w-4 h-4 text-[#1E6B2B] shrink-0" />}
                      </div>

                      <p className="text-xs text-[#384F3C] mt-1 leading-relaxed">
                        {crop.beginnerTip}
                      </p>

                      <div className="mt-3 pt-2.5 border-t border-[#DCE7D7] grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <div className="text-[#4A614E]">Model Est. Yield</div>
                          <div className="font-mono font-bold text-[#9A6B04] tabular-nums">
                            {yieldEst.formattedPerUnit}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#4A614E]">Water Need</div>
                          <div className="font-semibold text-[#0D1B10]">{crop.waterDemandLevel}</div>
                        </div>
                        <div>
                          <div className="text-[#4A614E]">Ideal Temp</div>
                          <div className="font-mono font-semibold text-[#0D1B10] tabular-nums">
                            {crop.tempMinC}–{crop.tempMaxC}°C
                          </div>
                        </div>
                        <div>
                          <div className="text-[#4A614E]">Cycle</div>
                          <div className="font-mono font-semibold text-[#0D1B10] tabular-nums">
                            {crop.plantKind === 'Tree'
                              ? 'Perennial'
                              : `${crop.durationDaysMin}–${crop.durationDaysMax}d`}
                          </div>
                        </div>
                      </div>

                      <div className="mt-2.5 text-[11px] text-[#4A614E]">
                        <span>Best soils: </span>
                        <span className="font-semibold text-[#0D1B10]">
                          {crop.suitableSoils
                            .map((sid) => SOIL_BY_ID[sid].name.replace(' Soil', ''))
                            .join(', ')}
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-[#DCE7D7] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectForFarm(crop.id);
                          onClose();
                        }}
                        className="text-xs font-bold text-[#1E6B2B] hover:underline cursor-pointer"
                      >
                        Use in My Farm
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectAndSimulate(crop.id);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#9A6B04] hover:text-[#0D1B10] transition-colors cursor-pointer"
                      >
                        Simulate in 3D
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
