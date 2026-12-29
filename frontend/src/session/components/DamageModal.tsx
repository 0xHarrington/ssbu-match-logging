// DamageModal — the damage chart of one logged match, under the logged result.
import { useEffect, useState } from 'react';
import { ErrorState, LoadingState } from '../../components/Feedback';
import { DamageChart } from '../../charts/DamageChart';
import { damageStory, notesFor } from '../../charts/damage';
import { getMatchPercents } from '../../lib/api';
import { useViewer } from '../../viewer';
import { matchTime, stocksLabel } from '../format';
import ModalShell from './ModalShell';
import type { LinkedPercents, Match } from '../../types';

interface DamageModalProps {
  match: Match;
  onClose: () => void;
}

function resultOf({ winner, stocks_remaining }: Match): string {
  const left = stocksLabel(stocks_remaining);
  return left === '–' ? `${winner} won` : `${winner} won, ${left} stock${left === '1' ? '' : 's'} left`;
}

export default function DamageModal({ match, onClose }: DamageModalProps) {
  const { home, away } = useViewer();
  const [percents, setPercents] = useState<LinkedPercents | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const { match_id: matchId } = match;

  useEffect(() => {
    let active = true;
    setPercents(null);
    setError(null);
    getMatchPercents(matchId)
      .then((p) => active && setPercents(p))
      .catch((err) => active && setError(err instanceof Error ? err.message : 'Failed to load the percents'));
    return () => {
      active = false;
    };
  }, [matchId, tries]);

  const fighters = { Matt: match.matt_character, Shayne: match.shayne_character };
  const story = percents && damageStory(percents);
  return (
    <ModalShell
      width={820}
      bodyScroll
      title={`${fighters[home]} vs ${fighters[away]}`}
      subtitle={`${match.stage || 'No Stage'} · ${matchTime(match.datetime)} · ${resultOf(match)}`}
      onClose={onClose}
    >
      <div style={{ padding: '18px 22px 20px' }}>
        {error && <ErrorState message={error} onRetry={() => setTries((n) => n + 1)} />}
        {!error && !story && <LoadingState label="Loading percents…" />}
        {story && percents && (
          <DamageChart story={story} order={[home, away]} fighters={fighters} notes={notesFor(story, percents, match)} />
        )}
      </div>
    </ModalShell>
  );
}
