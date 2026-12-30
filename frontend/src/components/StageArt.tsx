// A stage behind the top of a card, fading out down it. Put it in a box with a
// position of its own and `overflow: hidden`.

interface StageArtProps {
  src: string;
  /** Any CSS height. */
  height: string;
  opacity?: number;
}

const FADE = 'linear-gradient(180deg, #000 0%, rgba(0,0,0,0.6) 40%, transparent 100%)';

export default function StageArt({ src, height, opacity = 0.5 }: StageArtProps) {
  return (
    <div aria-hidden data-mark="stage" style={{ position: 'absolute', inset: '0 0 auto', height, WebkitMaskImage: FADE, maskImage: FADE, pointerEvents: 'none' }}>
      <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 40%', display: 'block', opacity }} />
      {/* Darker on the left, under the title. */}
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(20,17,15,0.82), rgba(20,17,15,0.3) 75%)' }} />
    </div>
  );
}
