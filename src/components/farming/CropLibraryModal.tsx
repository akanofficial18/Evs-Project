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
      className="fixed inset-0 z-50 bg-[#0E1811]/70 flex items-center justify-center p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Crop Library"
      onClick={onClose}
    >
      <div
        className="bg-[#FAF8F2] border border-[#D4CFC2] rounded-lg w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="bg-[#1B3020] text-white px-5 py-4 flex items-center justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold text-[#D9BE77]">
              {INDIAN_CROPS.length} Indian Crops, Vegetables &amp; Trees · Showing reference for {activeSoilLabel}
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-white">
              Crop Library &amp; Side-by-Side Comparison
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-md text-[#DCE2D7] hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Close Crop Library"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="bg-white border-b border-[#E2DDD0] px-5 py-3.5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#6B7670] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search rice, tomato, mango, wheat, onion..."
                className="w-full pl-9 pr-3 py-2 bg-[#F3EFE6] border border-[#DBD5C7] rounded-md text-sm text-[#1B3020] placeholder:text-[#7A857E] focus:outline-none focus:border-[#234729]"
              />
            </div>

            <select
              value={soilFilter}
              onChange={(e) => setSoilFilter(e.target.value as 'All' | SoilId)}
              className="bg-[#F3EFE6] border border-[#DBD5C7] rounded-md px-3 py-2 text-sm text-[#1B3020] focus:outline-none focus:border-[#234729]"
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
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    kindFilter === tab
                      ? 'bg-[#1B3020] text-white'
                      : 'bg-[#F3EFE6] text-[#4A5750] hover:bg-[#E7E2D6]'
                  }`}
                >
                  {tab === 'All' ? 'All Plants' : `${tab}s`}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setCompareOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#F3EFE6] hover:bg-[#E7E2D6] text-[#1B3020] text-xs font-semibold cursor-pointer"
            >
              <Scale className="w-3.5 h-3.5 text-[#234729]" />
              Compare Two Crops
              {compareOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {compareOpen && (
            <div className="bg-white border border-[#E2DDD0] rounded-lg p-4 space-y-3">
              <div className="text-xs font-bold text-[#1B3020]">
                Side-by-Side Plant Comparison (Reference Data)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[
                  { label: 'Plant A', value: compareA, onChange: setCompareA, item: itemA },
                  { label: 'Plant B', value: compareB, onChange: setCompareB, item: itemB },
                ].map((slot) => (
                  <div key={slot.label} className="bg-[#FAF8F2] rounded-md p-3.5 border border-[#E2DDD0] space-y-2">
                    <select
                      value={slot.value}
                      onChange={(e) => slot.onChange(e.target.value)}
                      className="w-full bg-white border border-[#DBD5C7] rounded-md px-3 py-1.5 text-sm font-medium text-[#1B3020]"
                    >
                      {INDIAN_CROPS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.varietyName} ({c.plantKind})
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-[#59655E]">Water Need:</span>{' '}
                        <strong className="text-[#1B3020]">{slot.item.waterDemandLevel}</strong>
                      </div>
                      <div>
                        <span className="text-[#59655E]">Drought Tol.:</span>{' '}
                        <strong className="text-[#1B3020]">{slot.item.droughtTolerance}</strong>
                      </div>
                      <div>
                        <span className="text-[#59655E]">Spacing:</span>{' '}
                        <strong className="text-[#1B3020]">{slot.item.spacingLabel}</strong>
                      </div>
                      <div>
                        <span className="text-[#59655E]">Seasons:</span>{' '}
                        <strong className="text-[#1B3020]">{slot.item.seasons.join(', ')}</strong>
                      </div>
                    </div>
                    <p className="text-xs text-[#3F4D45]">{slot.item.beginnerTip}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="text-[11px] text-[#59655E] bg-white border border-[#E2DDD0] rounded-md px-3 py-2">
            Reference guide values &amp; model-estimated yields for planning. Actual field harvest depends on seed quality, weather, pest pressure, and management.
          </div>

          {filteredCrops.length === 0 ? (
            <div className="bg-white border border-[#E2DDD0] rounded-lg p-8 text-center">
              <p className="text-sm font-medium text-[#1B3020]">No plants match your filter.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setKindFilter('All');
                  setSoilFilter('All');
                }}
                className="mt-3 px-4 py-2 rounded-md bg-[#234729] text-white text-xs font-semibold cursor-pointer"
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
                    className={`bg-white rounded-lg p-4 border flex flex-col justify-between ${
                      isSelected
                        ? 'border-[#1B3020] ring-1 ring-[#1B3020]/25'
                        : 'border-[#E2DDD0]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-[#59655E]">
                        <span>
                          {crop.plantKind} · {crop.seasons.join(' / ')}
                        </span>
                        <span
                          className={`font-bold ${
                            visual.tier === 'perfect'
                              ? 'text-[#166534]'
                              : visual.tier === 'can-grow'
                              ? 'text-[#B45309]'
                              : 'text-[#B91C1C]'
                          }`}
                        >
                          {visual.shortTag}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-1">
                        <h3 className="font-display text-base font-semibold text-[#1B3020]">
                          {crop.varietyName}
                        </h3>
                        {isSelected && <CheckCircle2 className="w-4 h-4 text-[#234729] shrink-0" />}
                      </div>

                      <p className="text-xs text-[#3F4D45] mt-1 leading-relaxed">
                        {crop.beginnerTip}
                      </p>

                      <div className="mt-3 pt-2.5 border-t border-[#ECE8DF] grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <div className="text-[#59655E]">Model Est. Yield</div>
                          <div className="font-mono font-bold text-[#1F5137] tabular-nums">
                            {yieldEst.formattedPerUnit}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#59655E]">Water Need</div>
                          <div className="font-semibold text-[#18221D]">{crop.waterDemandLevel}</div>
                        </div>
                        <div>
                          <div className="text-[#59655E]">Ideal Temp</div>
                          <div className="font-mono font-semibold text-[#18221D] tabular-nums">
                            {crop.tempMinC}–{crop.tempMaxC}°C
                          </div>
                        </div>
                        <div>
                          <div className="text-[#59655E]">Cycle</div>
                          <div className="font-mono font-semibold text-[#18221D] tabular-nums">
                            {crop.plantKind === 'Tree'
                              ? 'Perennial'
                              : `${crop.durationDaysMin}–${crop.durationDaysMax}d`}
                          </div>
                        </div>
                      </div>

                      <div className="mt-2.5 text-[11px] text-[#4A5750]">
                        <span className="text-[#59655E]">Best soils: </span>
                        <span className="font-medium text-[#18221D]">
                          {crop.suitableSoils
                            .map((sid) => SOIL_BY_ID[sid].name.replace(' Soil', ''))
                            .join(', ')}
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-[#ECE8DF] flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectForFarm(crop.id);
                          onClose();
                        }}
                        className="text-xs font-semibold text-[#1F5137] hover:underline cursor-pointer"
                      >
                        Use in My Farm
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectAndSimulate(crop.id);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#132A1E] hover:text-[#1F5137] cursor-pointer"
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
