import React, { useMemo, useState } from 'react';
import { GripVertical, RotateCcw, Sprout, TreeDeciduous, Carrot } from 'lucide-react';
import { CROP_BY_ID, INDIAN_CROPS } from '../../data/crops';
import { PlacedPlotItem, PlantKind } from '../../types/bhumi';

interface VirtualLandGridProps {
  primaryCropId: string;
  placedZones: PlacedPlotItem[];
  landAreaLabel: string;
  soilLabel: string;
  onChangePlacedZones: (zones: PlacedPlotItem[]) => void;
  compact?: boolean;
}

export const VirtualLandGrid: React.FC<VirtualLandGridProps> = ({
  primaryCropId,
  placedZones,
  landAreaLabel,
  soilLabel,
  onChangePlacedZones,
  compact = false,
}) => {
  const [kindFilter, setKindFilter] = useState<'All' | PlantKind>('All');
  const [activeBrushCropId, setActiveBrushCropId] = useState<string>(primaryCropId);
  const [dragOverZone, setDragOverZone] = useState<number | null>(null);

  const primaryCrop = CROP_BY_ID[primaryCropId] ?? INDIAN_CROPS[0];

  const paletteCrops = useMemo(() => {
    const filtered = INDIAN_CROPS.filter((c) => kindFilter === 'All' || c.plantKind === kindFilter);
    return filtered;
  }, [kindFilter]);

  const zoneMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const item of placedZones) {
      map.set(item.zoneIndex, item.cropId);
    }
    return map;
  }, [placedZones]);

  const assignZone = (zoneIndex: number, cropId: string) => {
    const next = placedZones.filter((z) => z.zoneIndex !== zoneIndex);
    next.push({ zoneIndex, cropId });
    onChangePlacedZones(next);
  };

  const handleDropOnZone = (e: React.DragEvent, zoneIndex: number) => {
    e.preventDefault();
    setDragOverZone(null);
    const cropId = e.dataTransfer.getData('text/plain') || activeBrushCropId;
    if (CROP_BY_ID[cropId]) {
      assignZone(zoneIndex, cropId);
      setActiveBrushCropId(cropId);
    }
  };

  const handleFillAll = () => {
    const all: PlacedPlotItem[] = Array.from({ length: 16 }, (_, zoneIndex) => ({
      zoneIndex,
      cropId: activeBrushCropId,
    }));
    onChangePlacedZones(all);
  };

  const handleResetLayout = () => {
    onChangePlacedZones([]);
  };

  const uniqueCropIds = useMemo(() => {
    if (placedZones.length === 0) return [primaryCrop.id];
    const ids = new Set<string>();
    for (let i = 0; i < 16; i++) {
      ids.add(zoneMap.get(i) ?? primaryCrop.id);
    }
    return Array.from(ids);
  }, [placedZones, zoneMap, primaryCrop.id]);

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      {/* Palette header + filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#132A1E]">
            Drag & Drop Crops or Trees onto Your Virtual Land
          </h3>
          <p className="text-xs text-[#59655E]">
            Drag any plant onto a plot square below (or click a plant, then click a square). Default spacing is applied automatically.
          </p>
        </div>

        <div className="flex items-center gap-1 bg-[#F2EFE8] p-1 rounded-lg">
          {(['All', 'Crop', 'Vegetable', 'Tree'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                kindFilter === k
                  ? 'bg-[#132A1E] text-white'
                  : 'text-[#4A5750] hover:text-[#132A1E]'
              }`}
            >
              {k === 'All' ? 'All' : `${k}s`}
            </button>
          ))}
        </div>
      </div>

      {/* Draggable Plant Palette */}
      <div className="flex gap-2 overflow-x-auto pb-1.5">
        {paletteCrops.map((crop) => {
          const isBrush = activeBrushCropId === crop.id;
          const Icon =
            crop.plantKind === 'Tree'
              ? TreeDeciduous
              : crop.plantKind === 'Vegetable'
              ? Carrot
              : Sprout;
          return (
            <button
              key={crop.id}
              type="button"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', crop.id);
                e.dataTransfer.effectAllowed = 'copy';
                setActiveBrushCropId(crop.id);
              }}
              onClick={() => setActiveBrushCropId(crop.id)}
              className={`shrink-0 inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-colors cursor-grab active:cursor-grabbing ${
                isBrush
                  ? 'bg-[#1F5137] text-white border-[#1F5137]'
                  : 'bg-white text-[#18221D] border-[#DDD8CC] hover:border-[#1F5137]/50'
              }`}
            >
              <GripVertical className={`w-3.5 h-3.5 shrink-0 ${isBrush ? 'text-[#A3C9A8]' : 'text-[#8B968F]'}`} />
              <Icon className={`w-4 h-4 shrink-0 ${isBrush ? 'text-[#A3C9A8]' : 'text-[#1F5137]'}`} />
              <div className="min-w-0">
                <div className="text-xs font-semibold whitespace-nowrap">
                  {crop.varietyName.split(' (')[0]}
                </div>
                <div className={`text-[11px] whitespace-nowrap ${isBrush ? 'text-[#CBE4D1]' : 'text-[#59655E]'}`}>
                  {crop.plantKind} · {crop.spacingLabel}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* 4x4 Interactive Virtual Land Grid */}
      <div className="bg-[#EFECE3] border border-[#DDD8CC] rounded-2xl p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs text-[#4A5750]">
          <span>
            <strong className="text-[#132A1E]">Virtual Land Plot</strong> · {landAreaLabel} · {soilLabel}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleFillAll}
              className="px-2.5 py-1 rounded-md bg-white border border-[#D4CFC2] hover:border-[#1F5137] text-[#132A1E] text-xs font-medium cursor-pointer"
            >
              Fill All with {CROP_BY_ID[activeBrushCropId]?.varietyName.split(' (')[0]}
            </button>
            {placedZones.length > 0 && (
              <button
                type="button"
                onClick={handleResetLayout}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-[#D4CFC2] hover:border-[#1F5137] text-[#4A5750] text-xs font-medium cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {Array.from({ length: 16 }, (_, zoneIdx) => {
            const cropId = zoneMap.get(zoneIdx) ?? primaryCrop.id;
            const crop = CROP_BY_ID[cropId] ?? primaryCrop;
            const isCustom = zoneMap.has(zoneIdx);
            const isOver = dragOverZone === zoneIdx;
            const Icon =
              crop.plantKind === 'Tree'
                ? TreeDeciduous
                : crop.plantKind === 'Vegetable'
                ? Carrot
                : Sprout;

            return (
              <button
                key={zoneIdx}
                type="button"
                onClick={() => assignZone(zoneIdx, activeBrushCropId)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverZone !== zoneIdx) setDragOverZone(zoneIdx);
                }}
                onDragLeave={() => setDragOverZone(null)}
                onDrop={(e) => handleDropOnZone(e, zoneIdx)}
                className={`group rounded-xl p-2.5 border text-left transition-all cursor-pointer min-h-[70px] flex flex-col justify-between ${
                  isOver
                    ? 'bg-[#D7EBDC] border-[#1F5137] ring-2 ring-[#1F5137]/30'
                    : crop.plantKind === 'Tree'
                    ? 'bg-[#E3EFE6] border-[#96BFA2] hover:border-[#1F5137]'
                    : isCustom
                    ? 'bg-white border-[#1F5137]/60'
                    : 'bg-[#F8F7F3] border-[#DDD8CC] hover:border-[#1F5137]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px] text-[#59655E]">
                  <span>Zone {zoneIdx + 1}</span>
                  <Icon className="w-3.5 h-3.5 text-[#1F5137]" />
                </div>
                <div className="mt-1">
                  <div className="text-xs font-semibold text-[#132A1E] truncate">
                    {crop.varietyName.split(' (')[0]}
                  </div>
                  <div className="text-[11px] text-[#59655E] truncate">
                    {crop.spacingLabel}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Summary of planted items */}
        <div className="mt-3 text-xs text-[#4A5750]">
          Currently on your virtual land:{' '}
          <span className="font-medium text-[#132A1E]">
            {uniqueCropIds.map((id) => CROP_BY_ID[id]?.varietyName.split(' (')[0]).join(' + ')}
          </span>
        </div>
      </div>
    </div>
  );
};
