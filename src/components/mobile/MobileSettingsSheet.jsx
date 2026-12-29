import { MobileSheet } from './MobileSheet';

export function MobileSettingsSheet({
  open,
  onClose,
  status,
  displayVolume,
  onVolumeChange,
  onVolumeCommit,
  onToggleMute,
  onPreset,
  onShuffle,
  onRepeat,
  onAutoRadio,
  onStop,
  deckMode,
  deckSupported,
  onToggleDeckMode,
  wakeSensitivity,
  onCycleSensitivity,
  onOpenWakeCalibrator,
  voiceFeedback,
  onToggleVoiceFeedback,
  voiceNotifications,
  onToggleNotifications,
  hasSavedQueue,
  onRestoreQueue,
}) {
  const realVol = status?.volume ?? 100;
  const sensLabel = wakeSensitivity === 'alta' ? 'Alta' : wakeSensitivity === 'ruidoso' ? 'Ruidoso' : wakeSensitivity === 'custom' ? 'Custom' : 'Normal';

  return (
    <MobileSheet open={open} title="Controles y ajustes" onClose={onClose}>
      <div className="m-sheet-section">
        <div className="m-vol-header">
          <span className="m-sheet-label">Volumen: {realVol}%</span>
          <button type="button" className="m-chip small" onClick={onToggleMute}>
            {realVol === 0 ? '🔊 Quitar silencio' : '🔇 Silenciar'}
          </button>
        </div>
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
          <button type="button" className={`m-chip ${realVol === 15 ? 'active' : ''}`} onClick={() => onPreset(15, 'Modo Gaming')}>🎮 15%</button>
          <button type="button" className={`m-chip ${realVol === 45 ? 'active' : ''}`} onClick={() => onPreset(45, 'Modo Normal')}>🎧 45%</button>
          <button type="button" className={`m-chip ${realVol === 85 ? 'active' : ''}`} onClick={() => onPreset(85, 'Modo Rumba')}>🔥 85%</button>
        </div>
      </div>

      <div className="m-sheet-divider" />

      <div className="m-sheet-section">
        <div className="m-sheet-label">Reproducción</div>
        <div className="m-preset-row">
          <button type="button" className={`m-chip ${status?.shuffle ? 'active' : ''}`} onClick={onShuffle}>
            🔀 Aleatorio: {status?.shuffle ? 'ON' : 'OFF'}
          </button>
          <button type="button" className={`m-chip ${status?.repeat ? 'active' : ''}`} onClick={onRepeat}>
            🔁 Repetir: {status?.repeat ? 'ON' : 'OFF'}
          </button>
          <button type="button" className={`m-chip ${status?.auto_radio ? 'active' : ''}`} onClick={onAutoRadio}>
            📻 Auto-Radio: {status?.auto_radio ? 'ON' : 'OFF'}
          </button>
        </div>
        <button type="button" className="m-action-row danger" onClick={() => { onClose(); onStop(); }}>
          <span>⏹</span>
          <span>Detener música y limpiar cola</span>
        </button>
        {hasSavedQueue && (
          <button type="button" className="m-action-row" onClick={() => { onClose(); onRestoreQueue(); }}>
            <span>🔄</span>
            <span>Restaurar última cola guardada</span>
          </button>
        )}
      </div>

      <div className="m-sheet-divider" />

      <div className="m-action-list">
        {deckSupported && (
          <button type="button" className="m-action-row" onClick={onToggleDeckMode}>
            <span>📱</span>
            <span>Modo Deck (pantalla encendida): {deckMode ? 'ON' : 'OFF'}</span>
          </button>
        )}
        <button type="button" className="m-action-row" onClick={onCycleSensitivity}>
          <span>🎚️</span>
          <span>Sensibilidad &quot;Ok CriZpy&quot;: {sensLabel}</span>
        </button>
        {onOpenWakeCalibrator && (
          <button type="button" className="m-action-row" onClick={() => { onClose(); onOpenWakeCalibrator(); }}>
            <span>🎛️</span>
            <span>Calibrar &quot;Ok CriZpy&quot; (mic y Whisper)</span>
          </button>
        )}
        <button type="button" className="m-action-row" onClick={onToggleVoiceFeedback}>
          <span>🗣️</span>
          <span>Respuesta hablada (TTS): {voiceFeedback ? 'ON' : 'OFF'}</span>
        </button>
        <button type="button" className="m-action-row" onClick={onToggleNotifications}>
          <span>🔔</span>
          <span>Notificaciones de escritorio: {voiceNotifications ? 'ON' : 'OFF'}</span>
        </button>
      </div>
    </MobileSheet>
  );
}
