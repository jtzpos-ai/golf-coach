import { useMemo } from 'preact/hooks';
import { computeMetrics, type Metrics } from '../../metrics/metrics';
import { clipFrames } from '../../pose/clipFrames';
import type { Swing } from '../../storage/types';
import { useStore } from '../store';

/** Metrics computed live, so a later height or handedness change applies. */
export function useSwingMetrics(swing: Swing | null | undefined): Metrics | null {
  const { users } = useStore();
  const user = swing ? users.find((u) => u.id === swing.userId) : undefined;
  return useMemo(() => {
    if (!swing?.pose || !swing.phases || !user) return null;
    return computeMetrics(clipFrames(swing.pose), swing.phases, {
      angle: swing.angle, handedness: user.handedness, heightCm: user.heightCm, aspect: swing.pose.aspect,
    });
  }, [swing, user?.heightCm, user?.handedness]);
}
