import { MobileSheet } from './MobileSheet';

export function MobileQueueActionSheet({
  open,
  track,
  index,
  onClose,
  onPlayNow,
  onMoveTop,
  onOpenSavePlaylist,
  onRemove,
}) {
  const title = track?.title || 'Canción';
  return (
    <MobileSheet open={open} title={title} onClose={onClose}>
      <div className="m-action-list">
        <button type="button" className="m-action-row" onClick={() => { onClose(); onPlayNow(index); }}>
          <span>▶️</span>
          <span>Reproducir ahora</span>
        </button>
        {index > 0 && (
          <button type="button" className="m-action-row" onClick={() => { onClose(); onMoveTop(index); }}>
            <span>⬆️</span>
            <span>Mover al tope de la cola</span>
          </button>
        )}
        <button type="button" className="m-action-row" onClick={() => { onClose(); onOpenSavePlaylist(track); }}>
          <span>⭐</span>
          <span>Guardar en Playlist…</span>
        </button>
        <div className="m-sheet-divider" />
        <button type="button" className="m-action-row danger" onClick={() => { onClose(); onRemove(index); }}>
          <span>❌</span>
          <span>Quitar de la cola</span>
        </button>
      </div>
    </MobileSheet>
  );
}

export function MobileSavePlaylistSheet({
  open,
  track,
  playlistNames,
  onClose,
  onSelectPlaylist,
  onCreateNew,
}) {
  const title = track?.title ? `Guardar: ${track.title}` : 'Guardar en Playlist';
  return (
    <MobileSheet open={open} title={title} onClose={onClose}>
      <div className="m-action-list">
        {playlistNames.length === 0 ? (
          <div className="m-sheet-empty">No tienes playlists todavía.</div>
        ) : (
          playlistNames.map((name) => (
            <button
              key={name}
              type="button"
              className="m-action-row"
              onClick={() => {
                onSelectPlaylist(name, track);
                onClose();
              }}
            >
              <span>📁</span>
              <span>{name}</span>
            </button>
          ))
        )}
        <div className="m-sheet-divider" />
        <button
          type="button"
          className="m-action-row accent"
          onClick={() => {
            onClose();
            onCreateNew(track);
          }}
        >
          <span>➕</span>
          <span>Nueva Playlist</span>
        </button>
      </div>
    </MobileSheet>
  );
}
