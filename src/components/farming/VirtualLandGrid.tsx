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
          <h3 className="text-sm font-bold text-[#0D1B10]">
            Drag and Drop Crops or Trees onto Your Virtual Land
          </h3>
          <p className="text-xs text-[#4A614E]">
            Drag any plant onto a plot square below (or click a plant, then click a square). Default spacing is applied automatically.
          </p>
        </div>

        <div className="flex items-center gap-1 bg-[#F2F6F0] border border-[#D2DFCE] p-1 rounded-lg">
          {(['All', 'Crop', 'Vegetable', 'Tree'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                kindFilter === k
                  ? 'agrivision-btn-gradient text-white'
                  : 'text-[#384F3C] hover:text-[#0D1B10]'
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
              className={`shrink-0 inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-all cursor-grab active:cursor-grabbing ${
                isBrush
                  ? 'agrivision-btn-gradient text-white border-[#1E6B2B]'
                  : 'bg-white text-[#0D1B10] border-[#C6D5C2] hover:border-[#267B33]'
              }`}
            >
              <GripVertical className={`w-3.5 h-3.5 shrink-0 ${isBrush ? 'text-[#F5C72E]' : 'text-[#6B7F6E]'}`} />
              <Icon className={`w-4 h-4 shrink-0 ${isBrush ? 'text-[#F5C72E]' : 'text-[#1E6B2B]'}`} />
              <div className="min-w-0">
                <div className="text-xs font-semibold whitespace-nowrap">
                  {crop.varietyName.split(' (')[0]}
                </div>
                <div className={`text-[11px] whitespace-nowrap ${isBrush ? 'text-white/90' : 'text-[#4A614E]'}`}>
                  {crop.plantKind} · {crop.spacingLabel}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* 4x4 Interactive Virtual Land Grid */}
      <div className="bg-[#F5F8F3] border border-[#DCE7D7] rounded-xl p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs text-[#384F3C]">
          <span>
            <strong className="text-[#0D1B10]">Virtual Land Plot</strong> · {landAreaLabel} · {soilLabel}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleFillAll}
              className="px-2.5 py-1 rounded-md bg-white border border-[#C6D5C2] hover:border-[#267B33] text-[#0D1B10] text-xs font-semibold cursor-pointer"
            >
              Fill All with {CROP_BY_ID[activeBrushCropId]?.varietyName.split(' (')[0]}
            </button>
            {placedZones.length > 0 && (
              <button
                type="button"
                onClick={handleResetLayout}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-[#C6D5C2] hover:border-[#267B33] text-[#1E3323] text-xs font-medium cursor-pointer"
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
                    ? 'bg-[#FFFBEB] border-[#F59E0B] ring-2 ring-[#F5C72E]/40'
                    : crop.plantKind === 'Tree'
                    ? 'bg-[#ECFDF5] border-[#6EE7B7] hover:border-[#1E6B2B]'
                    : isCustom
                    ? 'bg-[#F0FDF4] border-[#5EAD34]'
                    : 'bg-white border-[#D2DFCE] hover:border-[#267B33]'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px] text-[#4A614E]">
                  <span>Zone {zoneIdx + 1}</span>
                  <Icon className="w-3.5 h-3.5 text-[#1E6B2B]" />
                </div>
                <div className="mt-1">
                  <div className="text-xs font-bold text-[#0D1B10] truncate">
                    {crop.varietyName.split(' (')[0]}
                  </div>
                  <div className="text-[11px] text-[#4A614E] truncate">
                    {crop.spacingLabel}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Summary of planted items */}
        <div className="mt-3 text-xs text-[#4A614E]">
          Currently on your virtual land:{' '}
          <span className="font-bold text-[#1E6B2B]">
            {uniqueCropIds.map((id) => CROP_BY_ID[id]?.varietyName.split(' (')[0]).join(' + ')}
          </span>
        </div>
      </div>
    </div>
  );
};
