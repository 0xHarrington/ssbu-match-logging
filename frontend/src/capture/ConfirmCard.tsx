// Bottom sheet that shows a detected match and asks for a yes before logging.
import { useState } from 'react';
import { confirmVisionPending, discardVisionPending } from '../lib/api';
import { ACTIVE_STAGES } from '../lib/stages';
import { StageGrid, StocksPicker, WinnerPicker } from '../session/components/formControls';
import CharacterPicker from '../session/components/CharacterPicker';
import type { CharacterUsage } from '../session/characterOrder';
import { PLAYER_HEX } from '../session/palette';
import type { Player, VisionPendingMatch } from '../types';

const REVIEW_LABELS: Record<string, string> = {
  players: 'who played which fighter',
  fighters: 'the fighters',
  winner: 'the winner',
  stocksRemaining: 'the stocks',
  stage: 'the stage',
};

function percentWarning({
  winner,
  stocksRemaining: stocks,
}: NonNullable<VisionPendingMatch['percentsSay']>): string {
  const left = stocks ? ` with ${stocks} stock${stocks === 1 ? '' : 's'} left` : '';
  return `The damage percents disagree: they say ${winner} won${left}. Check below before you confirm.`;
}

interface ConfirmCardProps {
  item: VisionPendingMatch;
  characters: string[];
  charUsage: CharacterUsage;
  onDone: () => void;
}

export default function ConfirmCard({ item, characters, charUsage, onDone }: ConfirmCardProps) {
  const [shayneChar, setShayneChar] = useState(item.shayneCharacter ?? '');
  const [mattChar, setMattChar] = useState(item.mattCharacter ?? '');
  const [winner, setWinner] = useState<Player | null>(item.winner);
  const [stocks, setStocks] = useState<number | null>(item.stocksRemaining);
  const [stage, setStage] = useState(item.stage ?? '');
  const [pickerFor, setPickerFor] = useState<Player | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stages: string[] =
    item.stage && !ACTIVE_STAGES.includes(item.stage as (typeof ACTIVE_STAGES)[number])
      ? [item.stage, ...ACTIVE_STAGES]
      : [...ACTIVE_STAGES];

  const reviewHints = [...new Set(item.needsReview.map((k) => REVIEW_LABELS[k] ?? k))];
  const ready = Boolean(shayneChar && mattChar && winner && stocks && stage);

  const confirm = async () => {
    if (!ready || !winner || !stocks) return;
    setBusy(true);
    setError(null);
    try {
      await confirmVisionPending(item.id, {
        shayneCharacter: shayneChar,
        mattCharacter: mattChar,
        winner,
        stocksRemaining: stocks,
        stage,
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log match');
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    setBusy(true);
    try {
      await discardVisionPending(item.id);
      onDone();
    } catch {
      onDone(); // already gone (TTL/another device) — refresh either way
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 180,
        background: 'rgba(12,10,9,0.82)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 560,
          maxHeight: '92vh',
          overflowY: 'auto',
          background: 'var(--panel)',
          border: '1px solid var(--border-light)',
          borderRadius: '28px 28px 0 0',
          padding: '20px 18px 28px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--aqua)', boxShadow: '0 0 8px var(--aqua)' }} />
          <span style={{ fontSize: 16, fontWeight: 700, color: 'var(--fg-light)', fontFamily: 'var(--font-display)' }}>
            Match detected
          </span>
          <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)' }}>
            {Math.floor(item.confidence * 100)}% sure
          </span>
        </div>

        {item.frameUrl && (
          <img
            src={item.frameUrl}
            alt="The match just before it ended"
            style={{
              width: '100%',
              borderRadius: 12,
              border: '1px solid var(--line)',
              marginBottom: 12,
              maxHeight: 160,
              objectFit: 'cover',
              objectPosition: 'bottom', // where the damage meters are
            }}
          />
        )}

        {reviewHints.length > 0 && (
          <div style={{ fontSize: 12, color: 'var(--yellow, #fabd2f)', marginBottom: 10 }}>
            Not sure about {reviewHints.join(', ')}. Check below before you confirm.
          </div>
        )}

        {item.percentsSay && (
          <div style={{ fontSize: 12, color: 'var(--yellow, #fabd2f)', marginBottom: 10 }}>
            {percentWarning(item.percentsSay)}
          </div>
        )}

        <div style={{ position: 'relative', marginBottom: 12 }}>
          <WinnerPicker
            shayneChar={shayneChar}
            mattChar={mattChar}
            value={winner}
            onChange={setWinner}
            layout="row"
            onTokenClick={setPickerFor}
          />
          {pickerFor && (
            <CharacterPicker
              characters={characters}
              usage={charUsage[pickerFor]}
              current={pickerFor === 'Matt' ? mattChar : shayneChar}
              accent={PLAYER_HEX[pickerFor]}
              onSelect={(c) => {
                (pickerFor === 'Matt' ? setMattChar : setShayneChar)(c);
                setPickerFor(null);
              }}
              onClose={() => setPickerFor(null)}
            />
          )}
        </div>

        <div style={{ fontSize: 11, color: 'var(--gray)', margin: '0 0 6px 2px', fontFamily: 'var(--font-mono)' }}>
          WINNER'S STOCKS LEFT
        </div>
        <div style={{ marginBottom: 12 }}>
          <StocksPicker value={stocks} onChange={setStocks} padY={10} />
        </div>

        <div style={{ fontSize: 11, color: 'var(--gray)', margin: '0 0 6px 2px', fontFamily: 'var(--font-mono)' }}>
          STAGE
        </div>
        <div style={{ marginBottom: 16 }}>
          <StageGrid stages={stages} value={stage} onChange={setStage} />
        </div>

        {error && (
          <div style={{ fontSize: 12, color: 'var(--red, #fb4934)', marginBottom: 10 }}>{error}</div>
        )}

        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={() => void discard()}
            disabled={busy}
            style={{
              flex: 1,
              background: 'var(--card)',
              border: '1px solid var(--border-light)',
              borderRadius: 14,
              padding: 14,
              color: 'var(--gray)',
              fontWeight: 600,
              fontSize: 14,
              cursor: 'pointer',
              fontFamily: 'var(--font-display)',
            }}
          >
            Discard
          </button>
          <button
            onClick={() => void confirm()}
            disabled={!ready || busy}
            style={{
              flex: 1.6,
              background: ready ? 'var(--aqua)' : 'var(--card)',
              border: ready ? 'none' : '1px solid var(--line)',
              borderRadius: 14,
              padding: 14,
              color: ready ? '#1b1817' : 'var(--gray)',
              fontWeight: 700,
              fontSize: 14,
              cursor: ready ? 'pointer' : 'default',
              fontFamily: 'var(--font-display)',
            }}
          >
            {busy ? 'Logging…' : 'Confirm & log'}
          </button>
        </div>
      </div>
    </div>
  );
}
