// SessionPage — top-level orchestrator for the Session experience.
//
// Owns the live-session fetch, the shared log form, modal + undo state, and the
// character roster. Every window size renders the same LogCard + SessionDetails
// pair, so resizing never drops a half-entered match.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorState, LoadingState } from '../components/Feedback';
import { useLiveSession } from '../hooks/useLiveSession';
import { useLinkedPercents } from '../hooks/useLinkedPercents';
import { useLayoutMode } from '../hooks/useMediaQuery';
import { getCharacters, undoLastGame } from '../lib/api';
import { useLogForm, type OnDeckSeed } from './useLogForm';
import { EMPTY_USAGE, type CharacterUsage } from './characterOrder';
import LogCard from './components/LogCard';
import SessionDetails from './SessionDetails';
import SeeAllModal from './components/SeeAllModal';
import EditMatchModal from './components/EditMatchModal';
import DamageModal from './components/DamageModal';
import type { MatchCharts } from './components/ChartButton';
import AutoDetectSheet from './components/AutoDetectSheet';
import type { Match, Player } from '../types';
import './session.css';

const UNDO_MS = 4500;

export default function SessionPage() {
  const { data: live, loading, error, empty, refresh } = useLiveSession();
  const layout = useLayoutMode();
  const [characters, setCharacters] = useState<string[]>([]);
  const [charUsage, setCharUsage] = useState<CharacterUsage>(EMPTY_USAGE);
  const [modal, setModal] = useState<'all' | null>(null);
  const [editMatch, setEditMatch] = useState<Match | null>(null);
  const [chartMatch, setChartMatch] = useState<Match | null>(null);
  const linked = useLinkedPercents(live);
  const charts: MatchCharts = { ids: linked, open: setChartMatch };
  const [showAuto, setShowAuto] = useState(false);
  const [undo, setUndo] = useState<{ winner: Player } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logCardRef = useRef<HTMLElement>(null);

  // Fetched once: the pick counts order each picker's list, and holding them
  // steady for the session means an open popover never reshuffles under the
  // cursor as matches are logged.
  useEffect(() => {
    let active = true;
    getCharacters()
      .then((r) => {
        if (!active) return;
        setCharacters(r.all_characters ?? []);
        setCharUsage({ Shayne: r.shayne ?? {}, Matt: r.matt ?? {} });
      })
      .catch(() => {
        if (!active) return;
        setCharacters([]);
        setCharUsage(EMPTY_USAGE);
      });
    return () => {
      active = false;
    };
  }, []);

  const clearUndoTimer = () => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = null;
  };
  useEffect(() => clearUndoTimer, []);

  const onLogged = useCallback(
    (winner: Player) => {
      refresh();
      setUndo({ winner });
      clearUndoTimer();
      undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
    },
    [refresh],
  );

  // Seeds the form's initial characters/stage from the most recent game.
  const onDeckSeed: OnDeckSeed | null = useMemo(() => {
    if (!live) return null;
    return {
      shayneChar: live.lastFighters.shayneChar,
      mattChar: live.lastFighters.mattChar,
      stage: live.matches[0]?.stage ?? '',
    };
  }, [live]);

  const form = useLogForm(onDeckSeed, onLogged);

  const handleUndo = useCallback(async () => {
    clearUndoTimer();
    setUndo(null);
    try {
      await undoLastGame();
    } finally {
      refresh();
    }
  }, [refresh]);

  const handleEditSaved = useCallback(() => {
    setEditMatch(null);
    refresh();
  }, [refresh]);

  // Full-page states only before the first load; refreshes render over the
  // previous data (stale-while-revalidate in useLiveSession).
  if (loading) return <LoadingState label="Loading session…" />;
  if (error && !live && !empty) return <ErrorState message={error} onRetry={refresh} />;

  const session = empty ? null : live;

  return (
    <>
      <div className="session-page" data-layout={layout}>
        <LogCard
          ref={logCardRef}
          live={session}
          form={form}
          characters={characters}
          charUsage={charUsage}
          undoWinner={undo?.winner ?? null}
          onUndo={handleUndo}
          onAutoDetect={() => setShowAuto(true)}
        />
        <div className="session-details">
          <SessionDetails
            live={session}
            shayneChar={form.shayneChar}
            mattChar={form.mattChar}
            wide={layout === 'wide'}
            onSeeAll={() => setModal('all')}
            onEditMatch={setEditMatch}
            charts={charts}
            onAutoDetect={() => setShowAuto(true)}
          />
        </div>
      </div>

      {modal === 'all' && session && (
        <SeeAllModal
          sessionName={session.displayName}
          matches={session.matches}
          onClose={() => setModal(null)}
          onEdit={(m) => {
            setModal(null);
            setEditMatch(m);
          }}
          charts={{
            ids: linked,
            open: (m) => {
              setModal(null);
              setChartMatch(m);
            },
          }}
        />
      )}

      {chartMatch && <DamageModal match={chartMatch} onClose={() => setChartMatch(null)} />}

      {editMatch && (
        <EditMatchModal
          match={editMatch}
          characters={characters}
          charUsage={charUsage}
          onClose={() => setEditMatch(null)}
          onSaved={handleEditSaved}
          onDeleted={handleEditSaved}
        />
      )}

      {showAuto && (
        <AutoDetectSheet
          mobile={layout === 'compact'}
          onClose={() => setShowAuto(false)}
          onLogManually={() => {
            setShowAuto(false);
            logCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
        />
      )}
    </>
  );
}
