// AutoDetectSheet — asks how to log: with the phone's camera, which opens
// /capture, or by hand.
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

interface AutoDetectSheetProps {
  onClose: () => void;
  /** Go to the log card. */
  onLogManually: () => void;
  /** Dock to the bottom as a sheet instead of centering as a card. */
  mobile?: boolean;
}

export default function AutoDetectSheet({ onClose, onLogManually, mobile = false }: AutoDetectSheetProps) {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 180,
        background: 'rgba(12,10,9,0.82)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: mobile ? 'flex-end' : 'center',
        justifyContent: 'center',
        padding: mobile ? 0 : 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: mobile ? '100%' : 440,
          maxWidth: '100%',
          background: 'var(--panel)',
          border: '1px solid var(--border-light)',
          borderRadius: mobile ? '28px 28px 0 0' : 20,
          padding: mobile ? '22px 20px 30px' : 24,
          animation: 'popIn 0.3s ease',
        }}
      >
        {mobile && <div style={{ width: 40, height: 4, background: 'var(--border-light)', borderRadius: 2, margin: '0 auto 18px' }} />}

        <div
          style={{
            position: 'relative',
            height: 132,
            borderRadius: 16,
            overflow: 'hidden',
            marginBottom: 16,
            background: 'var(--deep2)',
            border: '1px solid var(--line)',
          }}
        >
          <div style={{ position: 'absolute', inset: 0, background: 'repeating-linear-gradient(0deg,transparent,transparent 3px,rgba(131,165,152,0.05) 3px,rgba(131,165,152,0.05) 4px)' }} />
          <div style={{ position: 'absolute', left: '6%', right: '6%', height: 2, background: 'linear-gradient(90deg,transparent,#8ec07c,transparent)', animation: 'scan 2.2s ease-in-out infinite alternate' }} />
          <div style={{ position: 'absolute', top: 12, left: 12, fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--aqua)', letterSpacing: 1 }}>
            ◉ CAMERA AUTO-LOG
          </div>
          <div style={{ position: 'absolute', bottom: 12, left: 12, right: 12, fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)' }}>
            Point your phone at the TV, then confirm each match
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--aqua)', boxShadow: '0 0 8px var(--aqua)' }} />
          <span style={{ fontSize: 13, color: 'var(--aqua)', fontFamily: 'var(--font-mono)' }}>Auto capture</span>
        </div>
        <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--fg-light)', marginBottom: 2, fontFamily: 'var(--font-display)' }}>
          Let a phone read the match
        </div>
        <div style={{ fontSize: 13, color: 'var(--gray)', marginBottom: 20 }}>
          Prop a phone or iPad sideways, facing the TV, with the capture page open.
          After each match you get a card to check and confirm.
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={onLogManually}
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
            Log manually
          </button>
          <button
            onClick={() => {
              onClose();
              navigate('/capture');
            }}
            style={{
              flex: 1.6,
              background: 'var(--aqua)',
              border: 'none',
              borderRadius: 14,
              padding: 14,
              color: '#1b1817',
              fontWeight: 700,
              fontSize: 14,
              cursor: 'pointer',
              fontFamily: 'var(--font-display)',
            }}
          >
            Open capture
          </button>
        </div>
        <style>{`
          @keyframes scan { 0%{ top:6%;} 100%{ top:92%;} }
          @keyframes popIn { from { opacity:0; transform:translateY(10px) scale(.97);} to {opacity:1; transform:none;} }
        `}</style>
      </div>
    </div>
  );
}
