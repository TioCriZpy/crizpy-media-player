export function MobileTabs({ activeSection, queueCount, onSelect }) {
  const tabs = [
    { id: 'search', label: 'Buscar' },
    { id: 'history', label: 'Historial' },
    { id: 'playlists', label: 'Listas' },
    { id: 'queue', label: queueCount > 0 ? `Cola (${queueCount})` : 'Cola' },
  ];

  return (
    <nav className="m-tabs" aria-label="Secciones del reproductor">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className={`m-tab-btn ${activeSection === tab.id ? 'active' : ''}`}
          onClick={() => onSelect(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </nav>
  );
}
