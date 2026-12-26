import { useState, useEffect } from 'react';
import { MobileSheet } from './MobileSheet';

export function MobileNowPlaying({
  nowPlaying,
  isPlaying,
  status,
  listeners,
  channelName,
  user,
  closeSignal,
  displayVolume,
  onVolumeChange,
  onVolumeCommit,
  onPreset,
  onPlayPause,
  onPrev,
  onSkip,
  onStop,
  onShuffle,
  onRepeat,
  onAutoRadio,
  onFavorite,
}) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setExpanded(false);
  }, [closeSignal]);

  const listenerCount = listeners?.length || 0;
  const metaParts = [];
  metaParts.push(nowPlaying ? nowPlaying.author || 'YouTube' : 'Toca Buscar para empezar');
  if (listenerCount > 0) {
    metaParts.push(`🔊 ${channelName || 'Voz'} (${listenerCount})`);
  }

  return (
    <>
      <section className="m-now-card" onClick={() => setExpanded(true)}>
        <div className="m-now-art">
          {nowPlaying?.thumbnail ? (
            <img src={nowPlaying.thumbnail} alt="" />
          ) : (
            <span className="m-now-art-fallback" aria-hidden="true">🎵</span>
          )}
        </div>
        <div className="m-now-info">
          <div className="m-now-title">{nowPlaying ? nowPlaying.title : 'Nada sonando'}</div>
          <div className="m-now-meta">{metaParts.join(' · ')}</div>
        </div>
        {nowPlaying && user && (
          <button
            type="button"
            className="m-now-fav-btn"
            aria-label="Guardar en Favoritos"
            title="Guardar en Favoritos"
            onClick={(e) => {
              e.stopPropagation();
              onFavorite();
            }}
          >
            ❤️
          </button>
        )}
        <span className="m-now-expand" aria-hidden="true">⌃</span>
      </section>

      <MobileSheet
        open={expanded}
        title="Reproducción en curso"
        onClose={() => setExpanded(false)}
        className="m-sheet-player"
      >
        <div className="m-expanded-player">
          <div className="m-expanded-art">
            {nowPlaying?.thumbnail ? (
              <img src={nowPlaying.thumbnail} alt={nowPlaying.title} />
            ) : (
              <span className="m-expanded-art-fallback">🎧</span>
            )}
          </div>

          <div className="m-expanded-meta">
            <div className="m-expanded-title">{nowPlaying ? nowPlaying.title : 'No hay nada sonando'}</div>
            <div className="m-expanded-artist">{nowPlaying ? nowPlaying.author : 'CriZpy Media Player'}</div>
            {nowPlaying?.requester && (
              <div className="m-expanded-req">Pedido por: {nowPlaying.requester}</div>
            )}
          </div>

          {listenerCount > 0 && (
            <div className="m-expanded-listeners">
              <span>🔊 {channelName || 'Canal de voz'} ({listenerCount})</span>
              <div className="m-expanded-avatars">
                {listeners.map((l) => (
                  <img
                    key={l.id}
                    src={l.avatar || 'https://cdn.discordapp.com/embed/avatars/0.png'}
                    alt={l.name}
                    title={l.name}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="m-expanded-transport">
            <button type="button" className="m-exp-btn" onClick={onStop} aria-label="Detener">⏹</button>
            <button type="button" className="m-exp-btn" onClick={onPrev} aria-label="Reiniciar">⏮</button>
            <button type="button" className="m-exp-btn primary" onClick={onPlayPause} aria-label={isPlaying ? 'Pausar' : 'Reproducir'}>
              {isPlaying ? '⏸' : '▶'}
            </button>
            <button type="button" className="m-exp-btn" onClick={onSkip} aria-label="Siguiente">⏭</button>
            {nowPlaying && user && (
              <button type="button" className="m-exp-btn" onClick={onFavorite} aria-label="Guardar en Favoritos">❤️</button>
            )}
          </div>

          <div className="m-sheet-section">
            <div className="m-sheet-label">Volumen: {status?.volume ?? 100}%</div>
            <input
              type="range"
              className="m-range-vol"
              min="0"
              max="100"
              value={displayVolume}
              onChange={(e) => onVolumeChange(e.target.value)}
              onMouseUp={(e) => onVolumeCommit(e.target.value)}
              onTouchEnd={(e) => onVolumeCommit(e.target.value)}
              style={{ '--val': `${displayVolume}%` }}
            />
            <div className="m-preset-row">
              <button type="button" className={`m-chip ${(status?.volume ?? 0) === 15 ? 'active' : ''}`} onClick={() => onPreset(15, 'Modo Gaming')}>🎮 15%</button>
              <button type="button" className={`m-chip ${(status?.volume ?? 0) === 45 ? 'active' : ''}`} onClick={() => onPreset(45, 'Modo Normal')}>🎧 45%</button>
              <button type="button" className={`m-chip ${(status?.volume ?? 0) === 85 ? 'active' : ''}`} onClick={() => onPreset(85, 'Modo Rumba')}>🔥 85%</button>
            </div>
          </div>

          <div className="m-preset-row">
            <button type="button" className={`m-chip ${status?.shuffle ? 'active' : ''}`} onClick={onShuffle}>🔀 Aleatorio</button>
            <button type="button" className={`m-chip ${status?.repeat ? 'active' : ''}`} onClick={onRepeat}>🔁 Repetir</button>
            <button type="button" className={`m-chip ${status?.auto_radio ? 'active' : ''}`} onClick={onAutoRadio}>📻 Auto-Radio</button>
          </div>
        </div>
      </MobileSheet>
    </>
  );
}
