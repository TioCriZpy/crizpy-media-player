import { useRef } from 'react';

export function MobileControls({
  isPlaying,
  voiceState,
  wakeEnabled,
  wakeLoading,
  hasActiveModeBadge,
  onPlayPause,
  onPrev,
  onSkip,
  onSeekCommit,
  onVoice,
  onWake,
  onOpenSettings,
}) {
  const seekDraggingRef = useRef(false);

  const finishSeek = (el) => {
    if (!seekDraggingRef.current) return;
    seekDraggingRef.current = false;
    if (!el) return;
    el.dataset.isSeeking = '';
    const dur = Number(el.dataset.duration || 0);
    if (dur > 0) {
      onSeekCommit((Number(el.value) / 100) * (dur / 1000));
    }
  };

  return (
    <footer className="m-controls">
      <div className="m-seek-row">
        <span id="time-current" className="m-time">0:00</span>
        <input
          type="range"
          id="seek-slider"
          className="m-seek-slider"
          min="0"
          max="100"
          defaultValue="0"
          onMouseDown={(e) => {
            e.currentTarget.dataset.isSeeking = 'true';
            seekDraggingRef.current = true;
            const el = e.currentTarget;
            window.addEventListener('mouseup', () => finishSeek(el), { once: true });
          }}
          onTouchStart={(e) => {
            e.currentTarget.dataset.isSeeking = 'true';
            seekDraggingRef.current = true;
            const el = e.currentTarget;
            window.addEventListener('touchend', () => finishSeek(el), { once: true });
          }}
          onChange={(e) => {
            e.currentTarget.style.setProperty('--val', `${e.currentTarget.value}%`);
          }}
          onMouseUp={(e) => finishSeek(e.currentTarget)}
          onTouchEnd={(e) => finishSeek(e.currentTarget)}
        />
        <span id="time-total" className="m-time">0:00</span>
      </div>

      <div className="m-btn-row">
        <button type="button" className="m-ctrl-btn" onClick={onPrev} aria-label="Reiniciar canción" title="Reiniciar">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
          </svg>
        </button>

        <button type="button" className="m-ctrl-btn play" onClick={onPlayPause} aria-label={isPlaying ? 'Pausar' : 'Reproducir'}>
          {isPlaying ? (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
            </svg>
          ) : (
            <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </button>

        <button type="button" className="m-ctrl-btn" onClick={onSkip} aria-label="Siguiente canción" title="Siguiente">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
          </svg>
        </button>

        <div className="m-btn-spacer" />

        <button
          type="button"
          className={`m-ctrl-btn voice-btn ${voiceState}`}
          onClick={onVoice}
          disabled={voiceState === 'processing'}
          aria-label="Comando de voz"
          title="Comando de voz"
        >
          {voiceState === 'processing' ? '⏳' : '🎙️'}
        </button>

        <button
          type="button"
          className={`m-ctrl-btn wake-btn ${wakeEnabled ? 'active' : ''} ${wakeLoading ? 'loading' : ''}`}
          onClick={onWake}
          disabled={wakeLoading}
          aria-label='Manos libres "Ok CriZpy"'
          title='Manos libres "Ok CriZpy"'
        >
          {wakeLoading ? '⏳' : '👂'}
        </button>

        <button
          type="button"
          className={`m-ctrl-btn ${hasActiveModeBadge ? 'has-badge' : ''}`}
          onClick={onOpenSettings}
          aria-label="Ajustes de reproducción"
          title="Volumen y modos"
        >
          ⚙️
        </button>
      </div>
    </footer>
  );
}
