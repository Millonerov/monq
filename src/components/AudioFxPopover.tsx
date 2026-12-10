import { AudioWaveform } from 'lucide-react';
import { CROSSFADE_OPTIONS, CrossfadeSec } from '../utils/audioFx';

interface CrossfadePanelProps {
  crossfadeSec: CrossfadeSec;
  onChangeCrossfade: (sec: CrossfadeSec) => void;
}

export function CrossfadePanel({
  crossfadeSec,
  onChangeCrossfade,
}: CrossfadePanelProps) {
  return (
    <div className="font-dela space-y-2.5 text-left">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-200">
          <AudioWaveform className="w-3.5 h-3.5 text-sky-400 shrink-0" />
          Кроссфейд треков
        </span>
        <span className="text-[10px] text-zinc-400">
          {crossfadeSec === 0 ? 'Без наложения' : `Плавный переход ${crossfadeSec}с`}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {CROSSFADE_OPTIONS.map((opt) => {
          const active = crossfadeSec === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChangeCrossfade(opt.value)}
              className={`py-1.5 rounded-xl text-[11px] transition-colors ${
                active
                  ? 'bg-white text-zinc-950'
                  : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.14] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
