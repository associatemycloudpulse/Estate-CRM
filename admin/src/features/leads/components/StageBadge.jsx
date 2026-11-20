import { StatusBadge } from '@/components/ui';
import { stageColor, stageName, stageShortName, toneForCategory } from '@/features/leads/leadFormat';

/** Compact stage pill: short label + stage colour when available. */
export function StageBadge({ stageKey, category, stages, size = 'sm' }) {
  return (
    <StatusBadge
      tone={toneForCategory(category)}
      color={stageColor(stages, stageKey)}
      size={size}
      title={stageName(stages, stageKey)}
    >
      {stageShortName(stages, stageKey)}
    </StatusBadge>
  );
}
