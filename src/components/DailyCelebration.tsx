import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { haptic } from '../lib/fx';
import { Icon } from './Icon';

export function DailyCelebration({ onClose }: { onClose: () => void }) {
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    haptic([30, 70, 30]);
    closeButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return createPortal(
    <div className="daily-celebrate" role="dialog" aria-modal="true" aria-label="Daily checklist complete">
      <div className="daily-confetti" aria-hidden="true">
        {Array.from({ length: 24 }, (_, index) => (
          <i
            key={index}
            style={{
              left: `${(index * 47) % 100}%`,
              animationDelay: `${(index % 8) * -0.23}s`,
            }}
          />
        ))}
      </div>
      <div className="daily-celebrate-card">
        <div className="daily-celebrate-mark">
          <Icon name="trophy" size={34} />
        </div>
        <h2>one day closer, great job!</h2>
        <p>All of today's tasks are complete.</p>
        <button ref={closeButton} className="btn btn-accent btn-block btn-big" onClick={onClose}>
          Continue
        </button>
      </div>
    </div>,
    document.body,
  );
}
