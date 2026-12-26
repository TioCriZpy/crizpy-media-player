import { useState, useEffect } from 'react';
import { MobileSheet } from './MobileSheet';

export function MobileHeader({
  connected,
  botInVoice,
  autoRadio,
  user,
  theme,
  closeSignal,
  onSetTheme,
  onOpenActivity,
  onSummon,
  onDisconnect,
  onImportYoutube,
  onSaveQueue,
  onRequestLogout,
  onGoLogin,
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [closeSignal]);

  const avatarSrc = user?.avatar
    ? user.avatar.startsWith('http')
      ? user.avatar
      : `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png`
    : 'https://cdn.discordapp.com/embed/avatars/0.png';

  return (
    <>
      <header className="m-header">
        <div className="m-header-brand">
          <span
            className={`dot ${connected ? 'connected' : 'disconnected'}`}
            title={connected ? 'Conectado al bot' : 'Desconectado'}
          />
          <span className="m-header-title">CriZpy Player</span>
          {autoRadio && <span className="m-header-badge" title="Auto-Radio activa">📻</span>}
        </div>
        <div className="m-header-actions">
          <button
            type="button"
            className="m-header-icon-btn"
            onClick={() => setMenuOpen(true)}
            aria-label="Abrir menú"
            title="Menú"
          >
            ☰
          </button>
          <button
            type="button"
            className="m-header-avatar-btn"
            onClick={onGoLogin}
            aria-label={user ? user.name : 'Iniciar sesión'}
            title={user ? user.name : 'Iniciar sesión'}
          >
            {user ? (
              <img
                src={avatarSrc}
                alt={user.name}
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = 'https://cdn.discordapp.com/embed/avatars/0.png';
                }}
              />
            ) : (
              <span>👤</span>
            )}
          </button>
        </div>
      </header>

      {user && !botInVoice && (
        <button type="button" className="m-summon-banner" onClick={onSummon}>
          <span>🔊 Bot desconectado — Toca para unirlo a tu canal</span>
        </button>
      )}

      <MobileSheet open={menuOpen} title="Menú — Radio CriZpy" onClose={() => setMenuOpen(false)}>
        <div className="m-action-list">
          <button type="button" className="m-action-row" onClick={() => { setMenuOpen(false); onOpenActivity(); }}>
            <span>📁</span>
            <span>Registro de actividad (48h)</span>
          </button>
          <button type="button" className="m-action-row" onClick={() => { onSetTheme(theme === 'oscuro' ? 'default' : 'oscuro'); }}>
            <span>🎨</span>
            <span>Tema: {theme === 'oscuro' ? 'Oscuro (cambiar a Clásico)' : 'Clásico (cambiar a Oscuro)'}</span>
          </button>
          <div className="m-sheet-divider" />
          <button type="button" className="m-action-row" onClick={() => { setMenuOpen(false); onSummon(); }}>
            <span>🔊</span>
            <span>Unirse a mi canal de voz</span>
          </button>
          <button type="button" className="m-action-row" onClick={() => { setMenuOpen(false); onDisconnect(); }}>
            <span>🔌</span>
            <span>Desconectar bot del canal</span>
          </button>
          <div className="m-sheet-divider" />
          <button type="button" className="m-action-row" onClick={() => { setMenuOpen(false); onImportYoutube(); }}>
            <span>📥</span>
            <span>Importar Playlist de YouTube</span>
          </button>
          <button type="button" className="m-action-row" onClick={() => { setMenuOpen(false); onSaveQueue(); }}>
            <span>💾</span>
            <span>Guardar cola como Playlist</span>
          </button>
          <div className="m-sheet-divider" />
          <button type="button" className="m-action-row" onClick={() => { setMenuOpen(false); onGoLogin(); }}>
            <span>👥</span>
            <span>{user ? 'Cambiar cuenta / Inicio' : 'Iniciar sesión con Discord'}</span>
          </button>
          {user && (
            <button type="button" className="m-action-row danger" onClick={() => { setMenuOpen(false); onRequestLogout(); }}>
              <span>🚪</span>
              <span>Cerrar sesión</span>
            </button>
          )}
        </div>
      </MobileSheet>
    </>
  );
}
