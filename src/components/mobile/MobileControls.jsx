import { useRef, useState } from 'react';

function formatPreviewTime(ms) {
  if (!ms || ms < 0) return '0:00';
  const totalSeconds = Math.floor(ms / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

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
  const [seekPreview, setSeekPreview] = useState(null); // { pct, timeMs, dragging } | null

  const updatePreview = (el, dragging) => {
    const dur = Number(el?.dataset?.duration || 0);
    if (dur <= 0) {
      setSeekPreview(null);
      return;
    }
    const pct = Math.max(0, Math.min(100, Number(el.value)));
    setSeekPreview({ pct, timeMs: (pct / 100) * dur, dragging });
  };

  const finishSeek = (el) => {
    if (!seekDraggingRef.current) return;
    seekDraggingRef.current = false;
    setSeekPreview(null);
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
        <div className="seek-wrap">
          {seekPreview && (
            <div
              className={`seek-preview ${seekPreview.dragging ? 'dragging' : ''}`}
              style={{ left: `clamp(26px, ${seekPreview.pct}%, calc(100% - 26px))` }}
            >
              {formatPreviewTime(seekPreview.timeMs)}
            </div>
          )}
          <input
            type="range"
            id="seek-slider"
            className="m-seek-slider"
            min="0"
            max="100"
            step="0.1"
            defaultValue="0"
            onPointerDown={(e) => {
              const el = e.currentTarget;
              el.dataset.isSeeking = 'true';
              seekDraggingRef.current = true;
              try { el.setPointerCapture(e.pointerId); } catch {}
              const dur = Number(el.dataset.duration || 0);
              const rect = el.getBoundingClientRect();
              if (dur > 0 && rect.width > 0) {
                const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                setSeekPreview({ pct, timeMs: (pct / 100) * dur, dragging: true });
              }
            }}
            onPointerMove={(e) => {
              const el = e.currentTarget;
              if (seekDraggingRef.current) {
                updatePreview(el, true);
                return;
              }
              if (e.pointerType !== 'mouse') return;
              const dur = Number(el.dataset.duration || 0);
              if (dur <= 0) {
                setSeekPreview(null);
                return;
              }
              const rect = el.getBoundingClientRect();
              if (rect.width <= 0) return;
              const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
              setSeekPreview({ pct, timeMs: (pct / 100) * dur, dragging: false });
            }}
            onChange={(e) => {
              const el = e.currentTarget;
              el.style.setProperty('--val', `${el.value}%`);
              if (seekDraggingRef.current) updatePreview(el, true);
            }}
            onPointerUp={(e) => {
              const el = e.currentTarget;
              try { el.releasePointerCapture(e.pointerId); } catch {}
              finishSeek(el);
            }}
            onPointerCancel={(e) => {
              const el = e.currentTarget;
              try { el.releasePointerCapture(e.pointerId); } catch {}
              seekDraggingRef.current = false;
              el.dataset.isSeeking = '';
              setSeekPreview(null);
            }}
            onPointerLeave={() => {
              if (!seekDraggingRef.current) setSeekPreview(null);
            }}
          />
        </div>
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
