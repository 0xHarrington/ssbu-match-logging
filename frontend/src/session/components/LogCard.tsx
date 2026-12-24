// LogCard — the match log form, and the first thing on the page at every size.
//
// The two winner buttons double as the scoreboard (fighter + session score).
// The whole card stays short enough to sit above an iPad's on-screen keyboard
// when SmashLog shares the screen with another app; session.css grows the
// stage art only when the window is tall enough. Undo appears in the header
// rather than a bottom toast, which that keyboard would cover.
import { forwardRef, useState } from 'react';
import CharacterPicker from './CharacterPicker';
import CharToken from './CharToken';
import { ACTIVE_STAGES, type LogFormState } from '../useLogForm';
import { STAGE_SHORT_NAMES, stageImages } from '../../lib/stages';
import { PLAYER_COLOR_VAR, PLAYER_HEX, PLAYER_PICK_BG } from '../palette';
import { useViewer } from '../../viewer';
import type { LiveSession } from '../../hooks/useLiveSession';
import type { Player } from '../../types';
import type { CharacterUsage } from '../characterOrder';

const STOCKS = [1, 2, 3];

interface LogCardProps {
  live: LiveSession | null;
  form: LogFormState;
  characters: string[];
  charUsage: CharacterUsage;
  /** Winner of the match just logged, while it can still be undone. */
  undoWinner: Player | null;
  onUndo: () => void;
  onAutoDetect: () => void;
}

const LogCard = forwardRef<HTMLElement, LogCardProps>(function LogCard(
  { live, form, characters, charUsage, undoWinner, onUndo, onAutoDetect },
  ref,
) {
  const { home, away } = useViewer();
  const [pickerFor, setPickerFor] = useState<Player | null>(null);

  // An ended session's score belongs to the last set, not the next match.
  const current = live?.isActive ? live : null;
  const charFor = (p: Player) => (p === 'Shayne' ? form.shayneChar : form.mattChar);
  const scoreFor = (p: Player) => (p === 'Shayne' ? current?.shayneWins : current?.mattWins) ?? 0;
  const setChar = (p: Player) => (p === 'Shayne' ? form.setShayneChar : form.setMattChar);

  return (
    <section ref={ref} className="log-card" aria-label="Log a match">
      <header className="log-card__head">
        <div className="log-card__heading">
          <h2>Log a match</h2>
          <span>{current ? `Game ${current.totalGames + 1}` : 'New session'}</span>
        </div>
        <div role="status">
          {undoWinner && (
            <span className="log-card__undo">
              <span style={{ color: PLAYER_COLOR_VAR[undoWinner] }}>{undoWinner} won</span>
              <button type="button" onClick={onUndo}>Undo</button>
            </span>
          )}
        </div>
        {!undoWinner && (
          <button type="button" className="log-card__auto" onClick={onAutoDetect}>
            ◉ Auto
          </button>
        )}
      </header>

      <div className="log-card__players">
        {[home, away].map((p) => {
          const selected = form.winner === p;
          return (
            <div
              key={p}
              className="log-player"
              style={selected ? { background: PLAYER_PICK_BG[p], borderColor: PLAYER_HEX[p] } : undefined}
            >
              <button
                type="button"
                className="log-player__fighter"
                aria-label={`Change ${p}'s fighter`}
                aria-expanded={pickerFor === p}
                onClick={() => setPickerFor(p)}
              >
                <CharToken character={charFor(p)} player={p} size={38} />
              </button>
              <button
                type="button"
                className="log-player__win"
                aria-label={`${p} won`}
                aria-pressed={selected}
                onClick={() => form.setWinner(p)}
              >
                <span className="log-player__name">
                  <strong>{p}</strong>
                  <small>{charFor(p) || 'Pick fighter'}</small>
                </span>
                <span className="log-player__score" style={{ color: PLAYER_COLOR_VAR[p] }}>
                  {scoreFor(p)}
                </span>
              </button>
            </div>
          );
        })}
        {pickerFor && (
          <CharacterPicker
            key={pickerFor}
            fill
            characters={characters}
            usage={charUsage[pickerFor]}
            current={charFor(pickerFor)}
            accent={PLAYER_HEX[pickerFor]}
            onSelect={setChar(pickerFor)}
            onClose={() => setPickerFor(null)}
          />
        )}
      </div>

      <div className="log-card__stages" role="group" aria-label="Stage">
        {ACTIVE_STAGES.map((stage) => (
          <button
            type="button"
            key={stage}
            className="log-stage"
            title={stage}
            aria-label={stage}
            aria-pressed={form.stage === stage}
            onClick={() => form.setStage(stage)}
          >
            <span className="log-stage__art" style={{ backgroundImage: `url(${stageImages[stage]})` }} />
            <span className="log-stage__name log-stage__name--short">{STAGE_SHORT_NAMES[stage]}</span>
            <span className="log-stage__name log-stage__name--full">{stage}</span>
          </button>
        ))}
      </div>

      {form.error && <div role="alert" className="log-card__error">{form.error}</div>}

      <div className="log-card__finish">
        {STOCKS.map((n) => (
          <button
            type="button"
            key={n}
            className="log-stock"
            aria-label={`${n} stock${n === 1 ? '' : 's'} left`}
            aria-pressed={form.stocks === n}
            onClick={() => form.setStocks(n)}
          >
            {n}
            <small> left</small>
          </button>
        ))}
        <button
          type="button"
          className="log-submit"
          onClick={() => form.submit()}
          disabled={!form.ready || form.submitting}
        >
          {form.submitting ? 'Logging…' : 'Log it'}
        </button>
      </div>
    </section>
  );
});

export default LogCard;
