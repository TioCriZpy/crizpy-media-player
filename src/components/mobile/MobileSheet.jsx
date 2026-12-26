import { useEffect } from 'react';

export function MobileSheet({ open, title, onClose, className = '', children }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="m-sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className={`m-sheet ${className}`.trim()} onClick={(e) => e.stopPropagation()}>
        <div className="m-sheet-handle" aria-hidden="true" />
        <div className="m-sheet-header">
          <div className="m-sheet-title">{title}</div>
          <button type="button" className="m-sheet-close" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </div>
        <div className="m-sheet-body">{children}</div>
      </div>
    </div>
  );
}
