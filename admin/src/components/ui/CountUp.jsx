import { useCountUp } from '@/features/reports/insights/insightsHooks';

/** A figure that glides from the number shown before to the new one. `format` writes it (separators, currency). */
export function CountUp({ to, format = String }) {
  const shown = useCountUp(to, 800);
  return format(shown ?? to);
}
