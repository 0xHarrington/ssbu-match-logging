// ModalShell — shared overlay + card chrome for the Session modals. Backdrop
// click and Escape close; the card animates in with popIn.
import { useEffect, type ReactNode } from 'react';

interface ModalShellProps {
  width: number;
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  /** Constrain height and let the caller's content scroll (see-all list). */
  maxHeight?: number;
  bodyScroll?: boolean;
  /** Decoration behind the header and the top of the body, which then run into
   *  each other with no line between. Null for the same look with nothing there. */
  backdrop?: ReactNode;
  children: ReactNode;
}

export default function ModalShell({
  width,
  title,
  subtitle,
  onClose,
  maxHeight,
  bodyScroll = false,
  backdrop,
  children,
}: ModalShellProps) {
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
        zIndex: 200,
        background: 'rgba(12,10,9,0.84)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          width,
          maxWidth: '100%',
          maxHeight: maxHeight ?? '90vh',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--panel)',
          border: '1px solid var(--line)',
          borderRadius: 20,
          boxShadow: '0 30px 70px -20px rgba(0,0,0,0.7)',
          animation: 'popIn 0.3s ease',
          overflow: 'hidden',
        }}
      >
        {backdrop && <div aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>{backdrop}</div>}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: backdrop === undefined ? '20px 22px' : '20px 22px 8px',
            borderBottom: backdrop === undefined ? '1px solid var(--line-2)' : 'none',
            flex: '0 0 auto',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--fg-light)', fontFamily: 'var(--font-display)' }}>{title}</div>
            {subtitle && (
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--gray)', marginTop: 2 }}>{subtitle}</div>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: 'var(--card)',
              border: '1px solid var(--line)',
              color: 'var(--gray)',
              cursor: 'pointer',
              flex: '0 0 auto',
              // index.css pads every button, which leaves no room in one this small.
              padding: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden>
              <path d="M2 2l10 10M12 2L2 12" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div style={{ position: 'relative', flex: bodyScroll ? 1 : '0 0 auto', overflowY: bodyScroll ? 'auto' : 'visible', minHeight: 0 }}>
          {children}
        </div>
      </div>
      <style>{`@keyframes popIn { from { opacity:0; transform:translateY(10px) scale(.97);} to {opacity:1; transform:none;} }`}</style>
    </div>
  );
}
