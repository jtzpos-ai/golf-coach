import { useEffect, useMemo, useState } from 'preact/hooks';
import { deleteSwing, listAllSwings } from '../../storage/db';
import type { Swing } from '../../storage/types';
import { useStore } from '../store';
import { SwingCompare } from './SwingCompare';
import { SwingViewer } from './SwingViewer';

/** One swing's viewer, with comparison and delete wired up. */
export function SwingDetail({ swing, onBack, onDeleted }: { swing: Swing; onBack: () => void; onDeleted: () => void }) {
  const { db, users, saveUser } = useStore();
  const [comparing, setComparing] = useState<Swing[] | null>(null);

  if (comparing) return <SwingCompare swing={swing} candidates={comparing} onBack={() => setComparing(null)} />;
  return (
    <SwingViewer
      swing={swing}
      onBack={onBack}
      onCompare={async () => setComparing(await listAllSwings(db))}
      onDelete={async () => {
        await deleteSwing(db, swing.id);
        // A deleted swing can't stay anyone's benchmark.
        for (const u of users) {
          if (u.bestSwingIds[swing.angle] === swing.id) {
            const bestSwingIds = { ...u.bestSwingIds };
            delete bestSwingIds[swing.angle];
            await saveUser({ ...u, bestSwingIds });
          }
        }
        onDeleted();
      }}
    />
  );
}

export function SwingGrid({ swings, bestIds, onOpen }: { swings: Swing[]; bestIds: Set<string | undefined>; onOpen: (id: string) => void }) {
  const urls = useMemo(
    () => new Map(swings.map((s) => [s.id, s.thumbnail ? URL.createObjectURL(s.thumbnail) : null])),
    [swings],
  );
  useEffect(() => () => urls.forEach((u) => u && URL.revokeObjectURL(u)), [urls]);

  return (
    <div class="thumb-grid">
      {swings.map((s) => (
        <button key={s.id} class="thumb" onClick={() => onOpen(s.id)}>
          {urls.get(s.id) ? <img src={urls.get(s.id)!} alt="" /> : <div class="thumb-empty" />}
          <span class="thumb-time">{bestIds.has(s.id) ? '⭐ ' : ''}{s.club}</span>
        </button>
      ))}
    </div>
  );
}
