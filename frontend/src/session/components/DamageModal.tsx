// DamageModal — the damage chart of one logged match, under the logged result.
import { useEffect, useState } from 'react';
import { ErrorState, LoadingState } from '../../components/Feedback';
import { DamageChart } from '../../charts/DamageChart';
import { damageStory, notesFor } from '../../charts/damage';
import { INK, SANS, shortName } from '../../charts/theme';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { getMatchPercents } from '../../lib/api';
import { stageImages } from '../../lib/stages';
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

/** The stage they played on, fading out down the plot. */
function StageArt({ src }: { src: string }) {
  const fade = 'linear-gradient(180deg, #000 0%, rgba(0,0,0,0.6) 40%, transparent 100%)';
  return (
    <div data-mark="stage" style={{ position: 'relative', height: 'min(320px, 55%)', WebkitMaskImage: fade, maskImage: fade }}>
      <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 40%', display: 'block', opacity: 0.5 }} />
      {/* Darker on the left, under the title. */}
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(20,17,15,0.82), rgba(20,17,15,0.3) 75%)' }} />
    </div>
  );
}

export default function DamageModal({ match, onClose }: DamageModalProps) {
  const { home, away } = useViewer();
  const [percents, setPercents] = useState<LinkedPercents | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const { match_id: matchId } = match;
  const narrow = useMediaQuery('(max-width: 519px)');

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
  const nameOf = (player: 'Matt' | 'Shayne') => (narrow ? shortName(fighters[player]) : fighters[player]);
  const story = percents && damageStory(percents);
  const art = stageImages[match.stage ?? ''];
  return (
    <ModalShell
      width={820}
      bodyScroll
      title={
        <span style={{ fontSize: narrow ? 17 : 20 }}>
          {nameOf(home)} <span style={{ color: INK.text, fontWeight: 500 }}>vs</span> {nameOf(away)}
        </span>
      }
      subtitle={
        <span style={{ fontFamily: SANS, fontSize: 13 }}>
          <span style={{ color: INK.strong }}>{resultOf(match)}</span>
          {narrow ? <br /> : ' · '}
          {`${match.stage || 'No Stage'} · ${matchTime(match.datetime)}`}
        </span>
      }
      backdrop={art ? <StageArt src={art} /> : null}
      onClose={onClose}
    >
      <div style={{ padding: '8px 22px 20px' }}>
        {error && <ErrorState message={error} onRetry={() => setTries((n) => n + 1)} />}
        {!error && !story && <LoadingState label="Loading percents…" />}
        {story && percents && (
          <DamageChart story={story} order={[home, away]} fighters={fighters} notes={notesFor(story, percents, match)} />
        )}
      </div>
    </ModalShell>
  );
}
