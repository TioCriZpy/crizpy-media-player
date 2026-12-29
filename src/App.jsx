import { useState, useEffect, useRef } from 'react';

import { usePlayer } from './hooks/usePlayer';

import { useAuth } from './hooks/useAuth';

import { usePlaylists } from './hooks/usePlaylists';

import { useVoiceCommand } from './hooks/useVoiceCommand';

import { useWakeWord } from './hooks/useWakeWord';

import { useIsMobile } from './hooks/useIsMobile';

import { useScreenWakeLock } from './hooks/useScreenWakeLock';

import { MobileHeader } from './components/mobile/MobileHeader';

import { MobileNowPlaying } from './components/mobile/MobileNowPlaying';

import { MobileTabs } from './components/mobile/MobileTabs';

import { MobileControls } from './components/mobile/MobileControls';

import { MobileSettingsSheet } from './components/mobile/MobileSettingsSheet';

import { MobileQueueActionSheet, MobileSavePlaylistSheet } from './components/mobile/MobileTrackActions';

import { WakeCalibratorModal } from './components/WakeCalibratorModal';

import './App.css';



function App() {

  const isMobile = useIsMobile();

  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);

  const [mobileQueueAction, setMobileQueueAction] = useState(null); // { track, index }

  const [mobileSaveTrack, setMobileSaveTrack] = useState(null); // track object

  const [currentView, setCurrentView] = useState('home'); // 'player' or 'home'
  const [mobileView, setMobileView] = useState('lists'); // 'lists' or 'queue'

  const [authMenuOpen, setAuthMenuOpen] = useState(false);

  const [activeTab, setActiveTab] = useState(() => localStorage.getItem('wmp-activeTab') || 'playlists');

  const [contextMenu, setContextMenu] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');

  const [searchResults, setSearchResults] = useState([]);

  const [isSearching, setIsSearching] = useState(false);

  const [theme, setTheme] = useState(localStorage.getItem('wmp-theme') || 'default');

  const [themeMenuOpen, setThemeMenuOpen] = useState(false);

  const [helpMenuOpen, setHelpMenuOpen] = useState(false);

  const [playMenuOpen, setPlayMenuOpen] = useState(false);

  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);



  useEffect(() => {

    document.body.dataset.theme = theme;

    localStorage.setItem('wmp-theme', theme);

  }, [theme]);



  const [vizMode, setVizMode] = useState(() => {
    const saved = parseInt(localStorage.getItem('wmp-vizMode') || '0', 10);
    return Number.isNaN(saved) ? 0 : saved;
  }); // 0-9

  const [showVizLabel, setShowVizLabel] = useState(false);

  const [toast, setToast] = useState(null);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [showActivityModal, setShowActivityModal] = useState(false);
  const [showWakeCalibrator, setShowWakeCalibrator] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState(() => localStorage.getItem('crizpy_voice_tts') === '1');
  const [voiceNotifications, setVoiceNotifications] = useState(() => localStorage.getItem('crizpy_bg_notif') === '1');
  const lastNotifiedUriRef = useRef(null);
  const [activityFilter, setActivityFilter] = useState('');
  const [activitySourceFilter, setActivitySourceFilter] = useState('all');
  const [xpModal, setXpModal] = useState(null);
  const [isMiniMode, setIsMiniMode] = useState(() => localStorage.getItem('wmp-miniMode') === 'true');
  const [searchPlaylistInfo, setSearchPlaylistInfo] = useState(null);
  const [historyFilter, setHistoryFilter] = useState('');
  const [playlistFilter, setPlaylistFilter] = useState('');
  const searchDebounceRef = useRef(null);
  const searchReqIdRef = useRef(0);
  const lastNonZeroVolumeRef = useRef(100);
  const volDraggingRef = useRef(false);
  const volThrottleRef = useRef(0);
  const volPendingTimerRef = useRef(null);
  const seekDraggingRef = useRef(false);
  const [seekPreview, setSeekPreview] = useState(null); // { pct, timeMs, dragging } | null

  const updateSeekPreviewFromValue = (el, dragging) => {
    const dur = Number(el?.dataset?.duration || 0);
    if (dur <= 0) {
      setSeekPreview(null);
      return;
    }
    const pct = Math.max(0, Math.min(100, Number(el.value)));
    setSeekPreview({ pct, timeMs: (pct / 100) * dur, dragging });
  };

  const updateSeekPreviewFromPointer = (e, forceDragging) => {
    const el = e.currentTarget;
    const dur = Number(el?.dataset?.duration || 0);
    if (dur <= 0) {
      setSeekPreview(null);
      return;
    }
    const dragging = forceDragging ?? seekDraggingRef.current;
    if (dragging && forceDragging === undefined) {
      updateSeekPreviewFromValue(el, true);
      return;
    }
    if (!dragging && e.pointerType !== 'mouse') return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    setSeekPreview({ pct, timeMs: (pct / 100) * dur, dragging });
  };

  const finishDesktopSeek = (el) => {
    if (!seekDraggingRef.current) return;
    seekDraggingRef.current = false;
    if (el) {
      el.dataset.isSeeking = '';
      if (auth.user) {
        const dur = Number(el.dataset.duration || 0);
        if (dur > 0) player.seek((Number(el.value) / 100) * (dur / 1000));
      }
    }
    setSeekPreview(null);
  };



  const [localVolume, setLocalVolume] = useState(null);

  // Smooth perceptual volume curve (realistic loudness ramp without squishing upper half)
  const VOL_CURVE = 1.65;
  const displayToRealVolume = (val) => {
    const n = Math.max(0, Math.min(100, Number(val)));
    return Math.round(Math.pow(n / 100, VOL_CURVE) * 100);
  };
  const realToDisplayVolume = (val) => {
    const n = Math.max(0, Math.min(100, Number(val)));
    return Math.round(Math.pow(n / 100, 1 / VOL_CURVE) * 100);
  };

  const commitVolumeThrottled = (realVol) => {
    const now = Date.now();
    if (now - volThrottleRef.current >= 90) {
      volThrottleRef.current = now;
      if (volPendingTimerRef.current) {
        clearTimeout(volPendingTimerRef.current);
        volPendingTimerRef.current = null;
      }
      player.setVolume(realVol);
    } else {
      if (volPendingTimerRef.current) clearTimeout(volPendingTimerRef.current);
      volPendingTimerRef.current = setTimeout(() => {
        volThrottleRef.current = Date.now();
        volPendingTimerRef.current = null;
        player.setVolume(realVol);
      }, 90);
    }
  };

  useEffect(() => {
    return () => {
      if (volPendingTimerRef.current) clearTimeout(volPendingTimerRef.current);
    };
  }, []);



  const [isMiddleCollapsed, setIsMiddleCollapsed] = useState(() => localStorage.getItem('wmp-middleCollapsed') === 'true');

  const [playlistDragIndex, setPlaylistDragIndex] = useState(null);

  const [playlistDragOverIndex, setPlaylistDragOverIndex] = useState(null);

  const [historyPage, setHistoryPage] = useState(0);



  // Resize Handlers

  const [middlePanelWidth, setMiddlePanelWidth] = useState(() => {
    const saved = parseInt(localStorage.getItem('wmp-middleWidth') || '300', 10);
    return Number.isNaN(saved) ? 300 : Math.min(600, Math.max(200, saved));
  });

  const [queuePanelWidth, setQueuePanelWidth] = useState(() => {
    const saved = parseInt(localStorage.getItem('wmp-queueWidth') || '320', 10);
    return Number.isNaN(saved) ? 320 : Math.min(600, Math.max(200, saved));
  });

  useEffect(() => { localStorage.setItem('wmp-activeTab', activeTab); }, [activeTab]);
  useEffect(() => { localStorage.setItem('wmp-vizMode', String(vizMode)); }, [vizMode]);
  useEffect(() => { localStorage.setItem('wmp-miniMode', String(isMiniMode)); }, [isMiniMode]);
  useEffect(() => { localStorage.setItem('wmp-middleCollapsed', String(isMiddleCollapsed)); }, [isMiddleCollapsed]);
  useEffect(() => { localStorage.setItem('wmp-middleWidth', String(middlePanelWidth)); }, [middlePanelWidth]);
  useEffect(() => { localStorage.setItem('wmp-queueWidth', String(queuePanelWidth)); }, [queuePanelWidth]);



  const startResizeMiddle = (e) => {

    e.preventDefault();

    const startX = e.clientX || (e.touches && e.touches[0].clientX);

    const startWidth = middlePanelWidth;

    

    const onMouseMove = (moveEvent) => {

      const currentX = moveEvent.clientX || (moveEvent.touches && moveEvent.touches[0].clientX);

      const diff = startX - currentX; 

      let newWidth = startWidth + diff;

      if (newWidth < 200) newWidth = 200;

      if (newWidth > 600) newWidth = 600;

      setMiddlePanelWidth(newWidth);

    };

    

    const onMouseUp = () => {

      document.removeEventListener('mousemove', onMouseMove);

      document.removeEventListener('touchmove', onMouseMove);

      document.removeEventListener('mouseup', onMouseUp);

      document.removeEventListener('touchend', onMouseUp);

    };

    

    document.addEventListener('mousemove', onMouseMove);

    document.addEventListener('touchmove', onMouseMove);

    document.addEventListener('mouseup', onMouseUp);

    document.addEventListener('touchend', onMouseUp);

  };



  const startResizeQueue = (e) => {

    e.preventDefault();

    const startX = e.clientX || (e.touches && e.touches[0].clientX);

    const startWidth = queuePanelWidth;

    

    const onMouseMove = (moveEvent) => {

      const currentX = moveEvent.clientX || (moveEvent.touches && moveEvent.touches[0].clientX);

      const diff = startX - currentX; 

      let newWidth = startWidth + diff;

      if (newWidth < 200) newWidth = 200;

      if (newWidth > 600) newWidth = 600;

      setQueuePanelWidth(newWidth);

    };

    

    const onMouseUp = () => {

      document.removeEventListener('mousemove', onMouseMove);

      document.removeEventListener('touchmove', onMouseMove);

      document.removeEventListener('mouseup', onMouseUp);

      document.removeEventListener('touchend', onMouseUp);

    };

    

    document.addEventListener('mousemove', onMouseMove);

    document.addEventListener('touchmove', onMouseMove);

    document.addEventListener('mouseup', onMouseUp);

    document.addEventListener('touchend', onMouseUp);

  };

  const [draggedItemIndex, setDraggedItemIndex] = useState(null);

  const [dragOverIndex, setDragOverIndex] = useState(null);

  const modes = [

    "Barras Mágicas", 

    "Osciloscopio", 

    "Carátula de Álbum", 

    "Polvo de Estrellas", 

    "Túnel Hipnótico", 

    "Ondas Neón",

    "Viaje Espacial",

    "Fractal Giratorio",

    "Espectro Radial",

    "Vinilo Girando"

  ];

  

  const player = usePlayer();

  const auth = useAuth();

  const playlists = usePlaylists();

  

  const [newPlaylistName, setNewPlaylistName] = useState('');

  const [showSaveMenu, setShowSaveMenu] = useState(null); // track index or null
  const [saveMenuPos, setSaveMenuPos] = useState(null); // { right, top?, bottom? }
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('wmp-sidebarCollapsed') === 'true');
  const [miniQueueOpen, setMiniQueueOpen] = useState(false);
  useEffect(() => { localStorage.setItem('wmp-sidebarCollapsed', String(sidebarCollapsed)); }, [sidebarCollapsed]);

  

  const audioRef = useRef(null);

  const canvasRef = useRef(null);

  const vinylImgRef = useRef(null);



  useEffect(() => {

    if (player.nowPlaying?.thumbnail) {

      const img = new Image();

      img.crossOrigin = "Anonymous";

      img.src = player.nowPlaying.thumbnail;

      vinylImgRef.current = img;

    }

  }, [player.nowPlaying?.thumbnail]);

  const containerRef = useRef(null);

  const labelTimeoutRef = useRef(null);

  const toastTimeoutRef = useRef(null);



  useEffect(() => {

    const params = new URLSearchParams(window.location.search);

    const code = params.get('code');

    if (code) {

      window.history.replaceState({}, document.title, window.location.pathname);

      auth.handleCallback(code);

    }

  }, []);



  useEffect(() => {

    if (auth.user) {

      playlists.fetchPlaylists();

    }

  }, [auth.user]);



  // Hack para desbloquear el audio fantasma en el primer clic y activar las teclas

  useEffect(() => {

    const unlockAudio = () => {

      if (audioRef.current && audioRef.current.paused) {

        audioRef.current.play().catch(e => console.log("Audio unlock bypass:", e));

      }

    };

    document.addEventListener('click', unlockAudio, { once: true });

    return () => document.removeEventListener('click', unlockAudio);

  }, []);



  // Sincronizar la info de la canción con el menú de Windows (MediaSession)

  useEffect(() => {

    if ('mediaSession' in navigator) {

      if (player.nowPlaying) {

        navigator.mediaSession.metadata = new MediaMetadata({

          title: player.nowPlaying.title,

          artist: player.nowPlaying.author,

          album: 'CriZpy Media Player Web',

          artwork: player.nowPlaying.thumbnail ? [

            { src: player.nowPlaying.thumbnail, sizes: '512x512', type: 'image/jpeg' }

          ] : []

        });

      } else {

        navigator.mediaSession.metadata = null;

      }

    }

  }, [player.nowPlaying]);



  // Actualizar metadata y notificacion opcional en segundo plano al cambiar cancion
  useEffect(() => {
    if (
      voiceNotifications &&
      document.hidden &&
      player.nowPlaying?.uri &&
      player.nowPlaying.uri !== lastNotifiedUriRef.current &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      lastNotifiedUriRef.current = player.nowPlaying.uri;
      try {
        new Notification('Radio CriZpy', {
          body: `${player.nowPlaying.title}${player.nowPlaying.author ? ` — ${player.nowPlaying.author}` : ''}`,
          icon: player.nowPlaying.thumbnail || '/crizpy-icon-192.png',
          silent: true,
        });
      } catch {
        // ignore
      }
    }
  }, [player.nowPlaying, voiceNotifications]);

  // Actualizar el estado de reproducción para decirle a Windows si estamos sonando o en pausa

  useEffect(() => {

    if ('mediaSession' in navigator) {

      const isPlaying = player.nowPlaying && !player.status?.paused;

      navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";

    }

  }, [player.nowPlaying, player.status?.paused]);



  // Capturar las teclas multimedia

  useEffect(() => {

    if ('mediaSession' in navigator) {

      navigator.mediaSession.setActionHandler('play', () => { player.pause(); audioRef.current?.play(); });

      navigator.mediaSession.setActionHandler('pause', () => { player.pause(); });

      navigator.mediaSession.setActionHandler('previoustrack', player.prev);

      navigator.mediaSession.setActionHandler('nexttrack', player.skip);

    }

  }, [player]);



  const isPlaying = player.nowPlaying && !player.status?.paused;

  useEffect(() => {
    if (typeof player.status?.volume === 'number' && player.status.volume > 0) {
      lastNonZeroVolumeRef.current = player.status.volume;
    }
  }, [player.status?.volume]);

  

  const isPlayingRef = useRef(isPlaying);
  const hasThumbnailRef = useRef(false);

  useEffect(() => {

    isPlayingRef.current = isPlaying;

  }, [isPlaying]);

  useEffect(() => {
    hasThumbnailRef.current = !!player.nowPlaying?.thumbnail;
  }, [player.nowPlaying?.thumbnail]);



  // Animación del Canvas (Visualizador)

  useEffect(() => {

    if (!canvasRef.current || !containerRef.current) return;

    const canvas = canvasRef.current;

    const ctx = canvas.getContext('2d');

    let animId;
    let idleTimer;

    let w, h;

    const freqs = new Array(32).fill(0);

    const particles = Array.from({length: 50}, () => ({

      x: Math.random(), 

      y: Math.random(), 

      size: Math.random() * 2 + 1,

      speed: Math.random() * 0.02 + 0.01

    }));

    const stars = Array.from({length: 80}, () => ({

      x: Math.random() * 2 - 1, 

      y: Math.random() * 2 - 1, 

      z: Math.random()

    }));

    let phase = 0;

    let tunnelRadius = 0;



    const resize = () => {

      if(!containerRef.current || !canvas) return;

      const rect = containerRef.current.getBoundingClientRect();

      if (canvas.width !== rect.width || canvas.height !== rect.height) {

        canvas.width = rect.width;

        canvas.height = rect.height;

      }

      w = rect.width;

      h = rect.height;

    };

    

    // Objeto global de la animación

    window._vizObserver?.disconnect();

    window._vizObserver = new ResizeObserver(resize);

    window._vizObserver.observe(containerRef.current);

    resize();



    const loop = () => {

      if (!isPlayingRef.current || document.hidden || (vizMode === 2 && hasThumbnailRef.current)) {

        idleTimer = setTimeout(() => {
          animId = requestAnimationFrame(loop);
        }, 250);

        return;

      }

      

      // Estela / borrado de frame dependiendo del modo

      if (vizMode === 4) {

        ctx.fillStyle = "rgba(0, 0, 0, 0.1)"; // Estela más larga para el túnel

      } else {

        ctx.fillStyle = "rgba(0, 0, 0, 0.3)";

      }

      ctx.fillRect(0, 0, w, h);



      // Generar frecuencias (Compartido por Barras y Espectro Radial) - Más suaves

      for (let i = 0; i < freqs.length; i++) {

        freqs[i] += (Math.random() * 30 - 15); // Antes 50-25

        if (freqs[i] < 0) freqs[i] = 0;

        if (freqs[i] > h * 0.8) freqs[i] = h * 0.8;

        freqs[i] *= 0.92; // Más suavizado

      }



      if (vizMode === 0) {

        // Barras

        const barW = w / freqs.length;

        for (let i = 0; i < freqs.length; i++) {

          const barH = freqs[i];

          const x = i * barW;

          const y = h - barH;

          

          const grad = ctx.createLinearGradient(0, y, 0, h);

          grad.addColorStop(0, "#39b54a");

          grad.addColorStop(1, "#1a4a7a");

          

          ctx.fillStyle = grad;

          ctx.fillRect(x + 1, y, barW - 2, barH);

        }

      } else if (vizMode === 1) {

        // Osciloscopio

        ctx.beginPath();

        ctx.strokeStyle = "#3d8ae0";

        ctx.lineWidth = 2;

        phase += 0.04; // Antes 0.1

        for (let x = 0; x < w; x++) {

          const mod = Math.sin(phase + x * 0.05) * Math.cos(phase * 0.5 + x * 0.01);

          const y = h/2 + (Math.random() * 20 * mod) + (mod * h/4); // Menos locura aleatoria

          if (x === 0) ctx.moveTo(x, y);

          else ctx.lineTo(x, y);

        }

        ctx.stroke();

      } else if (vizMode === 3) {

        // Polvo de Estrellas (Partículas)

        ctx.fillStyle = "#fff";

        phase += 0.02; // Aún más lento

        for (let p of particles) {

          p.y -= p.speed * (Math.random() * 0.6 + 0.2); // Movimiento casi nulo

          p.x += Math.sin(phase + p.y * 10) * 0.0005; // Movimiento lateral muy suave

          if (p.y < 0) {

            p.y = 1.1;

            p.x = Math.random();

          }

          const px = p.x * w;

          const py = p.y * h;

          const pulse = Math.abs(Math.sin(phase * 0.5 + p.x * 10)) * 1.5;

          ctx.beginPath();

          ctx.arc(px, py, p.size + pulse, 0, Math.PI * 2);

          ctx.fill();

        }

      } else if (vizMode === 4) {

        // Túnel Hipnótico - Loop infinito perfecto

        tunnelRadius += 0.15 + Math.random() * 0.15; // Mega lento

        if (tunnelRadius >= 40) tunnelRadius -= 40; // El reinicio debe ser exacto a la separación (40)

        

        ctx.lineWidth = 2;

        for (let i = 0; i < 12; i++) {

          const r = tunnelRadius + i * 40;

          if (r > 0 && r < w) {

            // El color ahora depende del radio exacto para que no cambie de golpe al reiniciar el ciclo

            ctx.strokeStyle = `hsl(${(phase * 50 + r * 0.25) % 360}, 100%, 60%)`;

            ctx.beginPath();

            ctx.arc(w/2, h/2, r, 0, Math.PI * 2);

            ctx.stroke();

          }

        }

        phase += 0.015;

      } else if (vizMode === 5) {

        // Ondas Neón

        ctx.lineWidth = 2;

        phase += 0.03; // Antes 0.08

        const drawWave = (offset, color, mult) => {

          ctx.beginPath();

          ctx.strokeStyle = color;

          for (let x = 0; x < w; x++) {

            const mod = Math.sin(phase * 0.5 + x * 0.01);

            const bump = Math.sin(x * 0.05 + phase * mult) * 40 * mod;

            const y = h/2 + bump + offset;

            if (x === 0) ctx.moveTo(x, y);

            else ctx.lineTo(x, y);

          }

          ctx.stroke();

        };

        drawWave(-20, "rgba(255, 50, 100, 0.8)", 1.1);

        drawWave(0, "rgba(50, 255, 100, 0.8)", 1.3);

        drawWave(20, "rgba(50, 100, 255, 0.8)", 1.5);

      } else if (vizMode === 6) {

        // Viaje Espacial

        ctx.fillStyle = "#fff";

        phase += 0.02; // Aún más lento

        for (let s of stars) {

          s.z -= 0.001 + Math.abs(Math.sin(phase)) * 0.004; // Súper despacito

          if (s.z <= 0) {

            s.x = Math.random() * 2 - 1;

            s.y = Math.random() * 2 - 1;

            s.z = 1;

          }

          const sx = (s.x / s.z) * (w/2) + (w/2);

          const sy = (s.y / s.z) * (h/2) + (h/2);

          const size = (1 - s.z) * 3;

          ctx.beginPath();

          ctx.arc(sx, sy, size, 0, Math.PI*2);

          ctx.fill();

        }

      } else if (vizMode === 7) {

        // Fractal Giratorio

        phase += 0.008; // Antes 0.02

        ctx.save();

        ctx.translate(w/2, h/2);

        ctx.rotate(phase);

        for(let i=0; i<6; i++) {

          ctx.rotate((Math.PI * 2) / 6);

          ctx.strokeStyle = `hsl(${(phase * 100 + i * 20) % 360}, 100%, 60%)`;

          ctx.lineWidth = 2;

          const pulse = Math.abs(Math.sin(phase * 4)) * 15; // Antes 20

          ctx.strokeRect(-20 - pulse, -20 - pulse, 40 + pulse*2, 40 + pulse*2);

          ctx.beginPath();

          ctx.arc(50 + pulse, 50 + pulse, 15, 0, Math.PI*2);

          ctx.stroke();

        }

        ctx.restore();

      } else if (vizMode === 8) {

        // Espectro Radial

        ctx.save();

        ctx.translate(w/2, h/2);

        const numBars = 32;

        const radius = Math.min(w, h) / 4;

        phase += 0.005; // Antes 0.01

        ctx.rotate(phase);

        for(let i=0; i<numBars; i++) {

          const angle = (i / numBars) * Math.PI * 2;

          const barH = freqs[i] * 0.6; 

          ctx.save();

          ctx.rotate(angle);

          ctx.fillStyle = `hsl(${(i/numBars)*360 + phase*100}, 100%, 50%)`;

          ctx.fillRect(-2, radius, 4, barH);

          ctx.restore();

        }

        ctx.restore();

      } else if (vizMode === 9) {

        phase += 0.02; 

        ctx.save();

        ctx.translate(w/2, h/2);

        ctx.rotate(phase);

        

        const radius = Math.min(w, h) * 0.4;

        ctx.beginPath();

        ctx.arc(0, 0, radius, 0, Math.PI * 2);

        ctx.fillStyle = "#111";

        ctx.fill();

        ctx.lineWidth = 2;

        ctx.strokeStyle = "#222";

        ctx.stroke();



        ctx.strokeStyle = "#1a1a1a";

        ctx.lineWidth = 1;

        for(let i=1; i<5; i++) {

          ctx.beginPath();

          ctx.arc(0, 0, radius - (i * 15), 0, Math.PI * 2);

          ctx.stroke();

        }



        const centerR = radius * 0.4;

        ctx.beginPath();

        ctx.arc(0, 0, centerR, 0, Math.PI * 2);

        if (vinylImgRef.current && vinylImgRef.current.complete) {

          ctx.save();

          ctx.clip();

          ctx.drawImage(vinylImgRef.current, -centerR, -centerR, centerR*2, centerR*2);

          ctx.restore();

        } else {

          ctx.fillStyle = "var(--wmp-accent, #4ade80)";

          ctx.fill();

        }

        

        ctx.beginPath();

        ctx.arc(0, 0, 5, 0, Math.PI * 2);

        ctx.fillStyle = "#fff";

        ctx.fill();



        ctx.restore();

      }

      

      animId = requestAnimationFrame(loop);

    };



    animId = requestAnimationFrame(loop);

    

    return () => {

      clearTimeout(idleTimer);
      cancelAnimationFrame(animId);

      window._vizObserver?.disconnect();

    };

  }, [vizMode]);



  const handleVizMode = () => {

    setVizMode((prev) => (prev + 1) % modes.length);

    setShowVizLabel(true);

    clearTimeout(labelTimeoutRef.current);

    labelTimeoutRef.current = setTimeout(() => setShowVizLabel(false), 4000);

  };



  

  const timeAgo = (dateStr) => {

    if (!dateStr) return 'Hace poco';

    const date = new Date(dateStr);

    if (isNaN(date.getTime())) return 'Hace poco';

    const seconds = Math.floor((new Date() - date) / 1000);

    if (seconds < 60) return 'Hace unos segundos';

    let interval = Math.floor(seconds / 86400);

    if (interval >= 1) return `Hace ${interval} día${interval === 1 ? '' : 's'}`;

    interval = Math.floor(seconds / 3600);

    if (interval >= 1) return `Hace ${interval} hora${interval === 1 ? '' : 's'}`;

    interval = Math.floor(seconds / 60);

    if (interval >= 1) return `Hace ${interval} min`;

    return 'Hace poco';

  };



  const formatTime = (ms) => {
    if (!ms) return "0:00";
    const totalSeconds = Math.floor(ms / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const formatTotalDuration = (ms) => {
    if (!ms || ms <= 0) return "0:00";
    const totalSeconds = Math.floor(ms / 1000);
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    if (h > 0) {
      return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const totalQueueDurationMs = (player.queue || []).reduce((acc, t) => acc + (t.duration_ms || 0), 0);
  const currentPlaylistDurationMs = (playlists.currentPlaylist?.tracks || []).reduce((acc, t) => acc + (t.duration_ms || 0), 0);



  const showToast = (message) => {

    clearTimeout(toastTimeoutRef.current);

    setToast(message);

    toastTimeoutRef.current = setTimeout(() => setToast(null), 3500);

  };

  const voice = useVoiceCommand({
    currentVolume: player.status?.volume,
    setVolume: player.setVolume,
    onToast: showToast,
    voiceFeedback,
    voiceNotifications,
  });

  const wake = useWakeWord({
    voiceState: voice.voiceState,
    onWakeDetected: voice.startVoice,
    onToast: showToast,
  });

  const screenWake = useScreenWakeLock({ onToast: showToast });

  useEffect(() => {
    setMobileSettingsOpen(false);
    setMobileQueueAction(null);
    setMobileSaveTrack(null);
  }, [isMobile]);

  const effectiveMiniMode = !isMobile && isMiniMode;
  const effectiveMiddleCollapsed = !isMobile && isMiddleCollapsed;
  const activeMobileSection = mobileView === 'queue' ? 'queue' : activeTab;
  const currentDisplayVolume = localVolume ?? realToDisplayVolume(player.status?.volume ?? 100);
  const mobileVolumeChange = (val) => {
    if (!auth.user) {
      showToast('Inicia sesión con Discord para controlar el reproductor');
      return;
    }
    setLocalVolume(val);
  };
  const mobileVolumeCommit = (val) => {
    if (!auth.user) return;
    player.setVolume(displayToRealVolume(val));
    setLocalVolume(null);
  };
  const mobileToggleMute = () => {
    const cur = player.status?.volume ?? 100;
    player.setVolume(cur > 0 ? 0 : (lastNonZeroVolumeRef.current || 100));
    setLocalVolume(null);
  };

  // Mantener audio fantasma /silence.wav activo cuando suena musica O cuando "Ok CriZpy" esta encendido
  // para evitar que Brave/Chromium suspenda la pestana cuando esta minimizada o detras de un juego.
  useEffect(() => {
    const keepAlive = Boolean(isPlaying || wake.wakeEnabled);
    if (keepAlive && audioRef.current && audioRef.current.paused) {
      audioRef.current.play().catch(() => {});
    }
  }, [isPlaying, wake.wakeEnabled]);

  const toggleVoiceFeedback = () => {
    setVoiceFeedback((prev) => {
      const next = !prev;
      localStorage.setItem('crizpy_voice_tts', next ? '1' : '0');
      showToast(next ? '🗣️ Respuesta hablada en segundo plano: ON' : '🗣️ Respuesta hablada: OFF');
      return next;
    });
  };

  const toggleDesktopNotif = async () => {
    if (!('Notification' in window)) {
      showToast('Este navegador no soporta notificaciones de escritorio');
      return;
    }
    if (voiceNotifications) {
      setVoiceNotifications(false);
      localStorage.setItem('crizpy_bg_notif', '0');
      showToast('🔔 Notificaciones de escritorio: OFF');
      return;
    }
    let perm = Notification.permission;
    if (perm === 'default') {
      perm = await Notification.requestPermission();
    }
    if (perm === 'granted') {
      setVoiceNotifications(true);
      localStorage.setItem('crizpy_bg_notif', '1');
      showToast('🔔 Notificaciones de escritorio: ON');
    } else {
      showToast('Permiso de notificaciones bloqueado en el navegador');
    }
  };

  const handleSaveCurrentFavorite = async () => {
    if (!player.nowPlaying) {
      showToast('No hay ninguna canción sonando');
      return;
    }
    const res = await player.saveCurrentToPlaylist('Favoritos');
    if (res) {
      if (res.already_saved) {
        showToast(`💛 "${res.title}" ya estaba en Favoritos`);
      } else {
        showToast(`❤️ Guardada en Favoritos: ${res.title}`);
        playlists.fetchPlaylists?.();
      }
    }
  };

  const handleToggleAutoRadio = async () => {
    const res = await player.toggleAutoRadio();
    if (res && typeof res.auto_radio === 'boolean') {
      showToast(res.auto_radio ? '📻 Auto-Radio (cola infinita): ON' : '📻 Auto-Radio: OFF');
    }
  };

  const handleRestoreQueue = async () => {
    const res = await player.restoreQueue();
    if (res?.restored) {
      showToast(`🔄 Cola restaurada (${res.restored} canciones)`);
    }
  };

  const applyVolumePreset = (vol, label) => {
    player.setVolume(vol);
    setLocalVolume(null);
    showToast(`🔊 ${label}: ${vol}%`);
  };

  const cycleWakeSensitivity = () => {
    const order = ['alta', 'normal', 'ruidoso'];
    const idx = order.indexOf(wake.wakeSensitivity || 'normal');
    const next = order[(idx + 1) % order.length];
    wake.setWakeSensitivity(next);
  };



  const requireAuth = (fn) => {

    return (...args) => {

      if (!auth.user) {

        showToast('Inicia sesión con Discord para controlar el reproductor');

        return;

      }

      return fn(...args);

    };

  };



  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setXpModal(null);
        setShowActivityModal(false);
        setShowLogoutModal(false);
        setPlayMenuOpen(false);
        setToolsMenuOpen(false);
        setThemeMenuOpen(false);
        setHelpMenuOpen(false);
        setAuthMenuOpen(false);
        setContextMenu(null);
        setShowSaveMenu(null);
        return;
      }

      if (xpModal || showActivityModal || showLogoutModal) return;
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (!auth.user) return; // Requiere sesión

      switch (e.code) {
        case 'Space':
          e.preventDefault();
          player.pause();
          break;
        case 'ArrowLeft': {
          e.preventDefault();
          const { position = 0 } = player.getProgress?.() || {};
          player.seek(Math.max(0, position - 10000) / 1000);
          break;
        }
        case 'ArrowRight': {
          e.preventDefault();
          const { position = 0, duration = 0 } = player.getProgress?.() || {};
          const nextMs = duration > 0 ? Math.min(duration, position + 10000) : position + 10000;
          player.seek(nextMs / 1000);
          break;
        }
        case 'ArrowUp':
          e.preventDefault();
          player.setVolume(displayToRealVolume(Math.min(100, realToDisplayVolume(player.status?.volume ?? 100) + 5)));
          break;
        case 'ArrowDown':
          e.preventDefault();
          player.setVolume(displayToRealVolume(Math.max(0, realToDisplayVolume(player.status?.volume ?? 100) - 5)));
          break;
        case 'KeyM':
          e.preventDefault();
          voice.toggleVoice();
          break;
        case 'KeyF':
          e.preventDefault();
          handleSaveCurrentFavorite();
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [auth.user, player, voice.toggleVoice, xpModal, showActivityModal, showLogoutModal]);







  useEffect(() => {

    window.showToastCallback = showToast;

    

    const handleClickOutside = (e) => {

      setContextMenu(null);

      if (!e.target.closest('.play-menu-container')) {
        setPlayMenuOpen(false);
      }

      if (!e.target.closest('.tools-menu-container')) {
        setToolsMenuOpen(false);
      }

      if (!e.target.closest('.theme-menu-container')) {

        setThemeMenuOpen(false);

      }

      if (!e.target.closest('.help-menu-container')) {

        setHelpMenuOpen(false);

      }

      if (!e.target.closest('.save-menu-container') && !e.target.closest('.queue-star-btn')) {

        setShowSaveMenu(null);

      }

      if (!e.target.closest('.auth-dropdown') && !e.target.closest('.auth-profile-container')) {

        setAuthMenuOpen(false);

      }

    };

    document.addEventListener('click', handleClickOutside);

    

    return () => { 

      window.showToastCallback = null;

      document.removeEventListener('click', handleClickOutside);

    };

  }, []);



  const executeSearch = async (queryText) => {
    const q = (queryText || '').trim();
    const reqId = ++searchReqIdRef.current;
    if (!q) {
      setSearchResults([]);
      setSearchPlaylistInfo(null);
      setIsSearching(false);
      return;
    }
    if (!auth.user) return;
    setIsSearching(true);
    const res = await player.search(q);
    if (reqId !== searchReqIdRef.current) return;
    if (res && res.results) {
      setSearchResults(res.results);
      if (res.is_playlist) {
        setSearchPlaylistInfo({
          name: res.playlist_name || 'Playlist de YouTube',
          url: q,
          count: res.results.length
        });
      } else {
        setSearchPlaylistInfo(null);
      }
    }
    setIsSearching(false);
  };

  useEffect(() => {
    clearTimeout(searchDebounceRef.current);
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearchPlaylistInfo(null);
      setIsSearching(false);
      return;
    }
    if (!auth.user || q.length < 2) return;
    searchDebounceRef.current = setTimeout(() => {
      executeSearch(q);
    }, 420);
    return () => clearTimeout(searchDebounceRef.current);
  }, [searchQuery, auth.user]);

  const handleSearch = async (e) => {
    if (e.key === 'Enter' && searchQuery.trim()) {
      clearTimeout(searchDebounceRef.current);
      if (!auth.user) {
        showToast('Inicia sesión con Discord para buscar canciones');
        return;
      }
      await executeSearch(searchQuery);
    }
  };

  const handlePlayTrack = requireAuth(async (uri, title, index = null) => {
    const res = await player.play(uri, index, false);
    if (res?.is_playlist) {
      showToast(`Playlist agregada: ${res.playlist_name} (${res.queued_count} canciones)`);
    }
    setSearchQuery('');
    setSearchResults([]);
    setSearchPlaylistInfo(null);
    setActiveTab('queue');
  });

  const handlePlayNext = requireAuth(async (uri, title, e) => {
    if (e) e.stopPropagation();
    const res = await player.play(uri, 0, true);
    if (res) {
      showToast(res.played_next ? `⏭ Sonar siguiente: ${title}` : `▶ Reproduciendo: ${title}`);
    }
  });

  const handleClearQueue = requireAuth(async () => {
    if (!player.queue || player.queue.length === 0) return;
    const res = await player.clearQueue();
    if (res) {
      showToast(`🧹 Cola limpiada (${res.cleared} canciones)`);
    }
  });

  const openCreatePlaylistModal = requireAuth((afterCreate = null) => {
    setXpModal({
      type: 'single',
      title: 'Nueva Playlist',
      message: 'Escribe el nombre para la nueva playlist:',
      label1: 'Nombre:',
      value1: '',
      placeholder1: 'Ej: Rock Venezolano',
      confirmText: 'Crear',
      onConfirm: async (val1) => {
        const name = (val1 || '').trim();
        if (!name) return;
        const ok = await playlists.createPlaylist(name);
        if (ok) {
          showToast(`📁 Playlist "${name}" creada`);
          if (afterCreate) await afterCreate(name);
        }
      }
    });
  });

  const openRenamePlaylistModal = requireAuth((oldName) => {
    setXpModal({
      type: 'single',
      title: 'Renombrar Playlist',
      message: `Cambiar nombre de "${oldName}":`,
      label1: 'Nuevo nombre:',
      value1: oldName,
      placeholder1: 'Nuevo nombre...',
      confirmText: 'Guardar',
      onConfirm: async (val1) => {
        const newName = (val1 || '').trim();
        if (!newName || newName === oldName) return;
        const res = await playlists.renamePlaylist(oldName, newName);
        if (res && res.renamed) {
          showToast(`✏️ Renombrada a "${res.renamed}"`);
        }
      }
    });
  });

  const openDeletePlaylistModal = requireAuth((name) => {
    setXpModal({
      type: 'confirm',
      title: 'Eliminar Playlist',
      message: `¿Estás seguro de que deseas borrar la playlist "${name}"?`,
      confirmText: 'SÍ, BORRAR',
      onConfirm: async () => {
        const ok = await playlists.deletePlaylist(name);
        if (ok) showToast(`🗑️ Playlist "${name}" eliminada`);
      }
    });
  });

  const handleSaveQueueAsPlaylist = requireAuth(async () => {
    if (!player.nowPlaying && (!player.queue || player.queue.length === 0)) {
      showToast('No hay canciones en la cola para guardar');
      return;
    }
    setXpModal({
      type: 'single',
      title: 'Guardar Cola como Playlist',
      message: 'Guarda la canción actual y la cola en una playlist:',
      label1: 'Nombre de la Playlist:',
      value1: '',
      placeholder1: 'Ej: Sesión de hoy',
      confirmText: 'Guardar',
      onConfirm: async (val1) => {
        const name = (val1 || '').trim();
        if (!name) return;
        const res = await playlists.saveQueueAsPlaylist(name, true);
        if (res && res.saved) {
          showToast(`💾 Playlist "${res.saved}" guardada (${res.count} canciones)`);
        }
      }
    });
  });

  const handleImportYoutubePlaylist = requireAuth(async (presetUrl = null, presetName = null) => {
    if (presetUrl) {
      setXpModal({
        type: 'single',
        title: 'Guardar Playlist de YouTube',
        message: 'Nombre para guardar esta playlist (vacío = usar nombre original):',
        label1: 'Nombre:',
        value1: presetName || '',
        placeholder1: presetName || 'Nombre de la playlist...',
        confirmText: 'Importar',
        onConfirm: async (val1) => {
          showToast('Importando playlist de YouTube... ⏳');
          const res = await playlists.importYoutubePlaylist(presetUrl.trim(), (val1 || '').trim() || null);
          if (res && res.imported) {
            showToast(`📥 Playlist "${res.imported}" importada (${res.count} canciones)`);
            setActiveTab('playlists');
          }
        }
      });
      return;
    }
    setXpModal({
      type: 'double',
      title: 'Importar Playlist de YouTube',
      message: 'Pega el link de una Playlist o Mix de YouTube para guardarla:',
      label1: 'URL de YouTube:',
      value1: '',
      placeholder1: 'https://www.youtube.com/playlist?list=...',
      label2: 'Nombre opcional:',
      value2: '',
      placeholder2: 'Déjalo vacío para usar el título de YouTube',
      confirmText: 'Importar',
      onConfirm: async (val1, val2) => {
        const url = (val1 || '').trim();
        if (!url) return;
        showToast('Importando playlist de YouTube... ⏳');
        const res = await playlists.importYoutubePlaylist(url, (val2 || '').trim() || null);
        if (res && res.imported) {
          showToast(`📥 Playlist "${res.imported}" importada (${res.count} canciones)`);
          setActiveTab('playlists');
        }
      }
    });
  });

  const filteredHistory = (player.history || []).filter((item) => {
    const q = historyFilter.trim().toLowerCase();
    if (!q) return true;
    return (item.title || '').toLowerCase().includes(q) || (item.played_by_name || '').toLowerCase().includes(q);
  });

  const filteredPlaylistEntries = Object.entries(playlists.playlists || {})
    .filter(([name]) => {
      const q = playlistFilter.trim().toLowerCase();
      if (!q) return true;
      return name.toLowerCase().includes(q);
    })
    .sort((a, b) => a[0].localeCompare(b[0]));

  const filteredPlaylistTracks = (playlists.currentPlaylist?.tracks || [])
    .map((track, idx) => ({ track, origIdx: idx }))
    .filter(({ track }) => {
      const q = playlistFilter.trim().toLowerCase();
      if (!q) return true;
      return (track.title || '').toLowerCase().includes(q);
    });



  const progressPercent = player.progress.duration > 0 

    ? (player.progress.position / player.progress.duration) * 100 

    : 0;



  useEffect(() => {
    if (!showSaveMenu) return;
    const closeOnScroll = (e) => {
      if (e.target && e.target.closest?.('.save-menu-dropdown')) return;
      setShowSaveMenu(null);
      setSaveMenuPos(null);
    };
    window.addEventListener('scroll', closeOnScroll, true);
    return () => window.removeEventListener('scroll', closeOnScroll, true);
  }, [showSaveMenu]);

  const openSaveMenuAt = (ev, indexId) => {
    ev.stopPropagation();
    if (showSaveMenu === indexId) {
      setShowSaveMenu(null);
      setSaveMenuPos(null);
      return;
    }
    const rect = ev.currentTarget.getBoundingClientRect();
    const openUp = (window.innerHeight - rect.bottom) < 220;
    const right = Math.max(8, window.innerWidth - rect.right);
    setSaveMenuPos(
      openUp
        ? { right, bottom: window.innerHeight - rect.top + 4 }
        : { right, top: rect.bottom + 4 }
    );
    setShowSaveMenu(indexId);
  };

  const renderSaveMenu = (track, indexId) => {

    if (showSaveMenu !== indexId) return null;

    const posStyle = saveMenuPos
      ? {
          position: 'fixed',
          right: `${saveMenuPos.right}px`,
          ...(saveMenuPos.top !== undefined ? { top: `${saveMenuPos.top}px` } : {}),
          ...(saveMenuPos.bottom !== undefined ? { bottom: `${saveMenuPos.bottom}px` } : {}),
          maxHeight: '220px',
          overflowY: 'auto',
          zIndex: 1500,
        }
      : undefined;

    return (

      <div className="save-menu-dropdown" style={posStyle} onClick={(e) => e.stopPropagation()}>

        <div style={{ padding: '4px', fontSize: '11px', borderBottom: '1px solid #444', marginBottom: '4px', color: '#ccc' }}>Guardar en:</div>

        {Object.keys(playlists.playlists || {}).map(pName => (

          <div 

            key={pName} 

            className="save-menu-item"

            onClick={(e) => { e.stopPropagation(); playlists.addToPlaylist(pName, track); setShowSaveMenu(null); }}

          >

            {pName}

          </div>

        ))}

        <div 

          className="save-menu-item new"

          onClick={(e) => { 

            e.stopPropagation(); 

            setShowSaveMenu(null); 

            openCreatePlaylistModal(async (createdName) => {
              await playlists.addToPlaylist(createdName, track);
            });

          }}

        >

          + Nueva Playlist

        </div>

      </div>

    );

  };



  return (
      <div id="app" className={`wmp-layout ${effectiveMiniMode && currentView === 'player' ? 'mini-mode' : ''} ${isMobile ? 'm-mode' : ''}`}>

      {/* Audio fantasma de silencio de 1 seg para engañar al navegador */}

      <audio 

        ref={audioRef} 

        src="/silence.wav" 

        loop 

        style={{display: 'none'}} 

      />

      {isMobile ? (
        currentView === 'player' && (
          <MobileHeader
            connected={player.isConnected}
            botInVoice={Boolean(player.status?.connected || (player.listeners && player.listeners.length > 0))}
            autoRadio={Boolean(player.status?.auto_radio)}
            user={auth.user}
            theme={theme}
            closeSignal={isMobile}
            onSetTheme={setTheme}
            onOpenActivity={() => {
              player.fetchActivity?.();
              setShowActivityModal(true);
            }}
            onSummon={requireAuth(player.summon)}
            onDisconnect={requireAuth(async () => {
              const res = await player.disconnect();
              if (res?.disconnected) {
                showToast('Bot desconectado del canal de voz');
              } else if (res?.not_in_voice) {
                showToast('El bot no está en ninguna llamada');
              }
            })}
            onImportYoutube={requireAuth(handleImportYoutubePlaylist)}
            onSaveQueue={requireAuth(handleSaveQueueAsPlaylist)}
            onRequestLogout={() => setShowLogoutModal(true)}
            onGoLogin={() => setCurrentView('home')}
          />
        )
      ) : (
        <>

      {/* Barra de título de Windows XP */}

      <div className="xp-titlebar" style={{ flexShrink: 0 }}>
        <div className="xp-titlebar-title">

          <span className={`dot ${player.isConnected ? 'connected' : 'disconnected'}`} style={{ marginRight: '8px' }} title={player.isConnected ? 'Conectado al bot' : 'Desconectado'}></span>

          {effectiveMiniMode && currentView === 'player' ? 'CriZpy Mini Player' : 'CriZpy Media Player'}

        </div>

        <div className="xp-titlebar-controls">

          <div
            className="xp-title-btn min"
            title={isMiniMode ? "Restaurar modo completo" : "Modo Mini-Player"}
            onClick={() => {
              if (currentView !== 'player') setCurrentView('player');
              setIsMiniMode(!isMiniMode);
            }}
          >_</div>

          <div
            className="xp-title-btn max"
            title="Modo Completo"
            onClick={() => setIsMiniMode(false)}
          >□</div>

          <div 

            className="xp-title-btn close"

            onClick={requireAuth(async () => {

              const res = await player.disconnect();

              if (res?.disconnected) {

                showToast('Bot desconectado del canal de voz');

              } else if (res?.not_in_voice) {

                showToast('El bot no está en ninguna llamada');

              }

            })}

          >X</div>

        </div>

      </div>



      <div id="wmp-menubar" style={{ flexShrink: 0 }}>
        <span
          onClick={() => {
            player.fetchActivity?.();
            setShowActivityModal(true);
          }}
          title="Ver registro de todos los movimientos (últimas 48 horas)"
          style={{ cursor: 'pointer' }}
        >Archivo</span>

        <span
          onClick={() => {
            if (currentView !== 'player') setCurrentView('player');
            setIsMiniMode(!isMiniMode);
          }}
          title="Cambiar a Mini-Player"
        >Mini Player</span>

        <div className="play-menu-container" style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <span
            onClick={(e) => {
              e.stopPropagation();
              setPlayMenuOpen(!playMenuOpen);
              setToolsMenuOpen(false);
              setHelpMenuOpen(false);
              setThemeMenuOpen(false);
            }}
            style={{ cursor: 'pointer' }}
          >Reproducir</span>
          {playMenuOpen && (
            <div className="xp-menu-dropdown">
              <div className="xp-menu-item" onClick={() => { setPlayMenuOpen(false); requireAuth(player.pause)(); }}>
                {isPlaying ? '⏸️ Pausar' : '▶️ Reproducir'}
              </div>
              <div className="xp-menu-item" onClick={() => { setPlayMenuOpen(false); requireAuth(player.stop)(); }}>
                ⏹️ Detener
              </div>
              <div className="xp-menu-item" onClick={() => { setPlayMenuOpen(false); requireAuth(player.skip)(); }}>
                ⏭️ Siguiente canción
              </div>
              <div className="xp-menu-item" onClick={() => { setPlayMenuOpen(false); requireAuth(player.prev)(); }}>
                ⏮️ Reiniciar canción
              </div>
              <div className="xp-menu-divider" />
              <div className="xp-menu-item" onClick={() => { setPlayMenuOpen(false); requireAuth(player.toggleShuffle)(); }}>
                🔀 Aleatorio: {player.status?.shuffle ? 'ON' : 'OFF'}
              </div>
              <div className="xp-menu-item" onClick={() => { setPlayMenuOpen(false); requireAuth(player.toggleRepeat)(); }}>
                🔁 Repetir: {player.status?.repeat ? 'ON' : 'OFF'}
              </div>
              <div className="xp-menu-divider" />
              <div className="xp-menu-item" onClick={() => { setPlayMenuOpen(false); requireAuth(player.summon)(); }}>
                🔊 Unirse a mi canal
              </div>
              <div className="xp-menu-item" onClick={() => { setPlayMenuOpen(false); requireAuth(player.disconnect)(); }}>
                🔌 Desconectar del canal
              </div>
            </div>
          )}
        </div>

        <div className="tools-menu-container" style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <span
            onClick={(e) => {
              e.stopPropagation();
              setToolsMenuOpen(!toolsMenuOpen);
              setPlayMenuOpen(false);
              setHelpMenuOpen(false);
              setThemeMenuOpen(false);
            }}
            style={{ cursor: 'pointer' }}
          >Herramientas</span>
          {toolsMenuOpen && (
            <div className="xp-menu-dropdown">
              <div className="xp-menu-item" onClick={() => { setToolsMenuOpen(false); if (currentView !== 'player') setCurrentView('player'); handleVizMode(); }}>
                🎨 Visualizador: {modes[vizMode]}
              </div>
              <div className="xp-menu-item" onClick={() => { setToolsMenuOpen(false); if (currentView !== 'player') setCurrentView('player'); setIsMiddleCollapsed((v) => !v); }}>
                {isMiddleCollapsed ? '◧ Mostrar panel lateral' : '◨ Ocultar panel lateral'}
              </div>
              <div className="xp-menu-divider" />
              <div className="xp-menu-item" onClick={() => { setToolsMenuOpen(false); requireAuth(voice.toggleVoice)(); }}>
                🎙️ Comando de voz (M)
              </div>
              <div className="xp-menu-item" onClick={() => { setToolsMenuOpen(false); requireAuth(wake.toggleWakeWord)(); }}>
                👂 {wake.wakeEnabled ? 'Apagar "Ok CriZpy"' : 'Activar "Ok CriZpy"'}
              </div>
              <div className="xp-menu-item" onClick={() => { cycleWakeSensitivity(); }}>
                🎚️ Sensibilidad: {wake.wakeSensitivity === 'alta' ? 'Alta' : wake.wakeSensitivity === 'ruidoso' ? 'Ruidoso' : wake.wakeSensitivity === 'custom' ? `Custom (${wake.wakeThreshold.toFixed(2)})` : 'Normal'}
              </div>
              <div className="xp-menu-item" onClick={() => { setToolsMenuOpen(false); setShowWakeCalibrator(true); }}>
                🎛️ Calibrar &quot;Ok CriZpy&quot;...
              </div>
              <div className="xp-menu-item" onClick={() => { toggleVoiceFeedback(); }}>
                🗣️ Respuesta hablada en juego: {voiceFeedback ? 'ON' : 'OFF'}
              </div>
              <div className="xp-menu-item" onClick={() => { toggleDesktopNotif(); }}>
                🔔 Notificaciones segundo plano: {voiceNotifications ? 'ON' : 'OFF'}
              </div>
              <div className="xp-menu-divider" />
              <div className="xp-menu-item" onClick={() => { setToolsMenuOpen(false); requireAuth(handleToggleAutoRadio)(); }}>
                📻 Auto-Radio (cola infinita): {player.status?.auto_radio ? 'ON' : 'OFF'}
              </div>
              <div className="xp-menu-item" onClick={() => { setToolsMenuOpen(false); requireAuth(handleSaveCurrentFavorite)(); }}>
                ❤️ Guardar actual en Favoritos (F)
              </div>
              {player.status?.has_saved_queue && (
                <div className="xp-menu-item" onClick={() => { setToolsMenuOpen(false); requireAuth(handleRestoreQueue)(); }}>
                  🔄 Restaurar última cola guardada
                </div>
              )}
              <div className="xp-menu-divider" />
              <div className="xp-menu-item" onClick={() => { setToolsMenuOpen(false); handleSaveQueueAsPlaylist(); }}>
                💾 Guardar cola como Playlist
              </div>
              <div className="xp-menu-item" onClick={() => { setToolsMenuOpen(false); handleImportYoutubePlaylist(); }}>
                📥 Importar Playlist de YouTube
              </div>
            </div>
          )}
        </div>

        <div className="help-menu-container" style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>

          <span 

            onClick={(e) => { e.stopPropagation(); setHelpMenuOpen(!helpMenuOpen); setThemeMenuOpen(false); setPlayMenuOpen(false); setToolsMenuOpen(false); }}

            style={{ cursor: 'pointer' }}

          >Ayuda</span>

          {helpMenuOpen && (

            <div 

              style={{

                position: 'absolute', top: '24px', left: '0', zIndex: 1000,

                background: 'var(--wmp-color-menubar)', color: 'var(--wmp-text-menubar)', border: '1px solid var(--wmp-color-menubar-border)',

                boxShadow: '2px 2px 5px rgba(0,0,0,0.5)', minWidth: '180px', padding: '4px'

              }}

            >

              <div 

                onClick={() => window.open('https://discord.com/users/618635972707352587', '_blank')}

                style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '4px', cursor: 'pointer', border: '1px solid transparent' }}

                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--wmp-blue-dark)'; e.currentTarget.style.color = 'var(--wmp-text-light)'; }}

                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--wmp-text-menubar)'; }}

              >

                <img src="https://cdn.discordapp.com/avatars/618635972707352587/cef3c44f838bc7e9fea19c77c548af9c.png?size=128" alt="tiocrizpy" style={{ width: '36px', height: '36px', borderRadius: '4px', objectFit: 'cover' }} onError={(e) => e.target.src = 'https://cdn.discordapp.com/embed/avatars/0.png'} />

                <div style={{ display: 'flex', flexDirection: 'column' }}>

                  <strong style={{ fontSize: '13px', color: 'inherit', margin: 0 }}>TioCriZpy</strong>

                  <span style={{ fontSize: '11px', color: 'inherit', opacity: 0.7 }}>@tiocrizpy</span>

                </div>

              </div>

            </div>

          )}

        </div>

        <div className="theme-menu-container" style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>

          <span 

            onClick={(e) => { e.stopPropagation(); setThemeMenuOpen(!themeMenuOpen); setHelpMenuOpen(false); setPlayMenuOpen(false); setToolsMenuOpen(false); }}

            style={{ cursor: 'pointer' }}

          >Temas</span>

          {themeMenuOpen && (

            <div 

              style={{

                position: 'absolute', top: '24px', left: '0', zIndex: 1000,

                background: 'var(--wmp-color-menubar)', color: 'var(--wmp-text-menubar)', border: '1px solid var(--wmp-color-menubar-border)',

                boxShadow: '2px 2px 5px rgba(0,0,0,0.5)', minWidth: '150px'

              }}

            >

              <div 

                onClick={() => { setTheme('default'); setThemeMenuOpen(false); }}

                style={{ padding: '6px 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', color: 'inherit' }}

                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--wmp-blue-dark)'; e.currentTarget.style.color = 'var(--wmp-text-light)'; }}

                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--wmp-text-menubar)'; }}

              >

                <span style={{ width: '16px', display: 'inline-block' }}>{theme === 'default' ? '•' : ''}</span> Clásico

              </div>

              <div 

                onClick={() => { setTheme('oscuro'); setThemeMenuOpen(false); }}

                style={{ padding: '6px 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', color: 'inherit' }}

                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--wmp-blue-dark)'; e.currentTarget.style.color = 'var(--wmp-text-light)'; }}

                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--wmp-text-menubar)'; }}

              >

                <span style={{ width: '16px', display: 'inline-block' }}>{theme === 'oscuro' ? '•' : ''}</span> Oscuro

              </div>

            </div>

          )}

        </div>

        <div className="spacer"></div>

        {auth.user && !player.status?.connected && !(player.listeners && player.listeners.length > 0) && (
          <button
            type="button"
            className="desktop-connect-chip"
            title="Conectar bot a tu canal de voz"
            onClick={requireAuth(player.summon)}
          >
            🔊 Conectar
          </button>
        )}

        {auth.user ? (

          <div className="auth-profile-container" style={{ position: 'relative' }}>

            <button 

              className="auth-profile-btn" 

              onClick={(e) => { e.stopPropagation(); setAuthMenuOpen(!authMenuOpen); }}

            >

              <span className="auth-caret" style={{ marginRight: '1px' }}>▼</span>

              <span className="auth-name" style={{ marginRight: '2px' }}>{auth.user.name}</span>

              <img src={auth.user.avatar || 'https://cdn.discordapp.com/embed/avatars/0.png'} alt="avatar" />

            </button>

            

            {authMenuOpen && (

              <div className="auth-dropdown">

                <div className="auth-dropdown-item" onClick={auth.logout}>

                  Cerrar Sesión

                </div>

              </div>

            )}

          </div>

        ) : null}

      </div>



      {player.listeners && player.listeners.length > 0 && (

        <div className="listeners-bar" style={{ flexShrink: 0 }}>

          <div className="listeners-label">

            <span className="listeners-icon">🔊</span>

            <span className="listeners-text">En <b>{player.channelName}</b> ({player.listeners.length})</span>

          </div>

          <div className="listeners-list">

            {player.listeners.map(l => (

              <div key={l.id} className="listener-item" title={l.name}>

                <img src={l.avatar || 'https://cdn.discordapp.com/embed/avatars/0.png'} className="listener-avatar" alt={l.name} />

              </div>

            ))}

          </div>

        </div>

      )}
        </>
      )}

      {isMobile && currentView === 'player' && (
        <>
          <MobileNowPlaying
            nowPlaying={player.nowPlaying}
            isPlaying={Boolean(isPlaying)}
            status={player.status}
            listeners={player.listeners}
            channelName={player.channelName}
            user={auth.user}
            closeSignal={isMobile}
            displayVolume={currentDisplayVolume}
            onVolumeChange={mobileVolumeChange}
            onVolumeCommit={mobileVolumeCommit}
            onPreset={requireAuth(applyVolumePreset)}
            onPlayPause={requireAuth(player.pause)}
            onPrev={requireAuth(player.prev)}
            onSkip={requireAuth(player.skip)}
            onStop={requireAuth(player.stop)}
            onShuffle={requireAuth(player.toggleShuffle)}
            onRepeat={requireAuth(player.toggleRepeat)}
            onAutoRadio={requireAuth(handleToggleAutoRadio)}
            onFavorite={requireAuth(handleSaveCurrentFavorite)}
          />
          <MobileTabs
            activeSection={activeMobileSection}
            queueCount={player.queue?.length || 0}
            onSelect={(id) => {
              if (id === 'queue') {
                setMobileView('queue');
              } else {
                setActiveTab(id);
                setMobileView('lists');
              }
            }}
          />
        </>
      )}

      <div id="wmp-main-area">

        {/* Left Sidebar */}
        {!isMobile && (

        <div id="wmp-sidebar" className={sidebarCollapsed ? 'collapsed' : ''} style={{ overflow: "hidden", whiteSpace: "nowrap", flexShrink: 0 }}>
          <button
            type="button"
            className="sidebar-collapse-btn"
            title={sidebarCollapsed ? 'Expandir barra lateral' : 'Contraer a iconos'}
            onClick={() => setSidebarCollapsed((v) => !v)}
          >
            {sidebarCollapsed ? '»' : '«'}
          </button>

          <button 

            className={`sidebar-btn ${currentView === 'home' ? 'active' : ''}`}
            title="Guía multimedia"

            onClick={() => setCurrentView('home')}

          >

            <span className="icon">🎵</span>

            <span className="text">Guía multimedia</span>

          </button>

          <button 

            className={`sidebar-btn ${currentView === 'player' && activeTab !== 'playlists' ? 'active' : ''}`}

            onClick={() => setCurrentView('player')}

          >

            <span className="icon">▶</span>

            <span className="text">Reproducción en curso</span>

          </button>

          <button
            className="sidebar-btn"
            title="Importar Playlist o Mix de YouTube"
            onClick={() => {
              setCurrentView('player');
              setActiveTab('playlists');
              setIsMiddleCollapsed(false);
              setMobileView('lists');
              handleImportYoutubePlaylist();
            }}
          >

            <span className="icon">📥</span>

            <span className="text">Importar desde YouTube</span>

          </button>

          <button
            className={`sidebar-btn ${currentView === 'player' && activeTab === 'playlists' ? 'active' : ''}`}
            title="Abrir tus Playlists guardadas"
            onClick={() => {
              setCurrentView('player');
              setActiveTab('playlists');
              setIsMiddleCollapsed(false);
              setMobileView('lists');
            }}
          >

            <span className="icon">📚</span>

            <span className="text">Biblioteca multimedia</span>

          </button>

          <div className="sidebar-spacer"></div>

          <div className="sidebar-logo" style={{ paddingBottom: "15px", paddingLeft: "15px" }}>

            <img src="/windows-xp-icon-logo.png" alt="Logo" width="40" style={{marginBottom: "4px", filter: "drop-shadow(0 2px 2px rgba(0,0,0,0.5))"}} />

            <div style={{fontWeight: "bold", fontFamily: "'Arial Black', sans-serif", fontSize: "11px", lineHeight: "1"}}>CriZpy</div>

            <div style={{fontFamily: "Arial, sans-serif", fontSize: "11px"}}>Media Player</div>

          </div>

        </div>
        )}



        

          <>

            {/* Center: Visualizer & Info */}

            {currentView === 'player' ? (
          <>
            {!isMobile && (
            <div id="wmp-center">

              <div id="track-info">

                <div id="track-artist">{player.nowPlaying ? player.nowPlaying.author : "No hay nada sonando"}</div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', minWidth: 0 }}>
                  <div id="track-title-text" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>

                    {player.nowPlaying ? player.nowPlaying.title : "CriZpy Media Player"}

                  </div>
                  {player.nowPlaying && auth.user && (
                    <button
                      className="fav-now-btn"
                      title="Guardar en Favoritos (Tecla F)"
                      onClick={requireAuth(handleSaveCurrentFavorite)}
                    >
                      ❤️
                    </button>
                  )}
                </div>

              </div>

              <div className="mobile-tab-bar">
                <button className={mobileView === 'lists' ? 'active' : ''} onClick={() => setMobileView('lists')}>Buscar / Playlists</button>
                <button className={mobileView === 'queue' ? 'active' : ''} onClick={() => setMobileView('queue')}>Cola</button>
              </div>
              <div
                id="viz-container" 
                ref={containerRef}
                className={` ${player.nowPlaying?.thumbnail ? "has-art" : ""} ${vizMode === 2 ? "show-art" : ""} `}
                onClick={handleVizMode}
                style={{ cursor: 'pointer' }}
              >
                <canvas id="viz-canvas" ref={canvasRef}></canvas>
                {player.nowPlaying?.thumbnail && (
                  <img id="artwork" src={player.nowPlaying.thumbnail} alt="Album art" />
                )}

                <div id="viz-label" style={{ opacity: showVizLabel ? 1 : '' }}>{modes[vizMode]}</div>

              </div>

            </div>
            )}




      
  <div
    id="wmp-middle-panel"
    className={`${mobileView === `lists` ? `` : `mobile-hidden `}${effectiveMiddleCollapsed ? `` : `open`}`}
    style={{
      width: isMobile ? '100%' : `${middlePanelWidth}px`,
      minWidth: isMobile ? 0 : `200px`,
      flexShrink: 0,
      overflow: `hidden`,
      display: (effectiveMiddleCollapsed || currentView !== 'player' || (isMobile && mobileView !== 'lists')) ? `none` : `flex`,
      flexDirection: `column`,
    }}
  >
    {!effectiveMiddleCollapsed && (
      <>
        {!isMobile && (
        <div id="playlist-header" style={{ flexShrink: 0, minHeight: `32px`, boxSizing: `border-box` }}>
          <div style={{ display: `flex`, width: `100%` }}>
            <button
              className={`playlist-tab-btn ${activeTab === `search` ? `active` : ``}`}
              onClick={() => setActiveTab(`search`)}
              style={{ width: `33.33%`, flexShrink: 0, textAlign: `center`, padding: `4px`, fontSize: `11px` }}
            >
              Buscar
            </button>
            <button
              className={`playlist-tab-btn ${activeTab === `history` ? `active` : ``}`}
              onClick={() => setActiveTab(`history`)}
              style={{ width: `33.33%`, flexShrink: 0, textAlign: `center`, padding: `4px`, fontSize: `11px` }}
            >
              Historial
            </button>
            <button
              className={`playlist-tab-btn ${activeTab === `playlists` ? `active` : ``}`}
              onClick={() => setActiveTab(`playlists`)}
              style={{ width: `33.33%`, flexShrink: 0, textAlign: `center`, padding: `4px`, fontSize: `11px` }}
            >
              Playlists
            </button>
          </div>
        </div>
        )}
        <div id="search-section" className={activeTab === `search` ? `` : `hidden`} style={{ flexGrow: 1, display: `flex`, flexDirection: `column`, overflow: `hidden`, minHeight: 0 }}>
          <div id="search-bar" style={{ position: `relative`, flexShrink: 0 }}>
            <input
              type="text"
              id="search-input"
              placeholder="Buscar canción o pegar URL/Playlist..."
              spellCheck={false}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearch}
              style={{ paddingRight: `26px`, width: `100%`, boxSizing: `border-box`, background: `#222`, color: `white`, border: `1px solid #444`, padding: `4px`, fontSize: `11px` }}
            />
            {searchQuery && (
              <button
                onClick={() => { setSearchQuery(''); setSearchResults([]); setSearchPlaylistInfo(null); }}
                title="Limpiar búsqueda"
                style={{ position: `absolute`, right: `12px`, top: `50%`, transform: `translateY(-50%)`, background: `none`, border: `none`, color: `#888`, cursor: `pointer`, fontSize: `11px`, padding: `2px 4px` }}
              >
                ✕
              </button>
            )}
          </div>
          {searchPlaylistInfo && (
            <div style={{ padding: `6px 8px`, background: `rgba(74, 222, 128, 0.12)`, borderBottom: `1px solid #2d5a3c`, display: `flex`, flexDirection: `column`, gap: `5px`, flexShrink: 0 }}>
              <div style={{ fontSize: `11px`, color: `#4ade80`, fontWeight: `bold`, whiteSpace: `nowrap`, overflow: `hidden`, textOverflow: `ellipsis` }}>
                📑 {searchPlaylistInfo.name} ({searchPlaylistInfo.count} temas)
              </div>
              <div style={{ display: `flex`, gap: `6px` }}>
                <button
                  onClick={() => handlePlayTrack(searchPlaylistInfo.url, searchPlaylistInfo.name)}
                  style={{ flex: 1, background: `#238E23`, color: `white`, border: `none`, borderRadius: `3px`, padding: `3px 6px`, fontSize: `10px`, cursor: `pointer`, fontWeight: `bold` }}
                >
                  ▶ Encolar toda
                </button>
                <button
                  onClick={() => handleImportYoutubePlaylist(searchPlaylistInfo.url, searchPlaylistInfo.name)}
                  style={{ flex: 1, background: `#2563eb`, color: `white`, border: `none`, borderRadius: `3px`, padding: `3px 6px`, fontSize: `10px`, cursor: `pointer`, fontWeight: `bold` }}
                >
                  💾 Guardar Playlist
                </button>
              </div>
            </div>
          )}
          <ul id="search-results" style={{ listStyle: `none`, padding: 0, margin: 0, background: `#111`, flexGrow: 1, overflowY: `scroll` }}>
            {isSearching ? (
              <li className="queue-empty">Buscando... ⏳</li>
            ) : (
              searchResults.map((e, t) => (
                <li
                  key={`${e.uri || e.title}_${t}`}
                  draggable={!isMobile}
                  className={showSaveMenu === `s_${t}` ? 'd-menu-open' : ''}
                  onDragStart={!isMobile ? (ev) => ev.dataTransfer.setData(`track`, JSON.stringify(e)) : undefined}
                  onClick={() => handlePlayTrack(e.uri, e.title)}
                  title={e.title}
                  style={{ padding: `6px 8px`, cursor: `pointer`, borderBottom: `1px solid #222`, display: `flex`, justifyContent: `space-between`, alignItems: `center`, gap: `8px` }}
                >
                  {isMobile ? (
                    <>
                      {e.thumbnail && <img className="m-track-thumb" src={e.thumbnail} alt="" loading="lazy" />}
                      <div className="m-track-text">
                        <div className="m-track-title">{e.title}</div>
                        <div className="m-track-sub">{e.author ? `${e.author} • ` : ''}{formatTime(e.duration_ms)}</div>
                      </div>
                    </>
                  ) : (
                    <>
                      {e.thumbnail && <img className="d-track-thumb" src={e.thumbnail} alt="" loading="lazy" />}
                      <div className="d-track-text">
                        <div className="d-track-title">{e.title}</div>
                        <div className="d-track-sub">{e.author || 'YouTube'}</div>
                      </div>
                    </>
                  )}
                  <div style={{ display: `flex`, alignItems: `center`, gap: isMobile ? `6px` : `4px`, flexShrink: 0 }}>
                    {!isMobile && <span className="d-track-dur">{formatTime(e.duration_ms)}</span>}
                    <div className={isMobile ? '' : 'd-row-actions'} style={{ display: `flex`, alignItems: `center`, gap: isMobile ? `6px` : `4px` }}>
                      <button
                        className={isMobile ? 'm-row-btn' : 'queue-remove-btn'}
                        title="Sonar siguiente"
                        onClick={(ev) => handlePlayNext(e.uri, e.title, ev)}
                        style={{ color: `#60a5fa`, marginLeft: isMobile ? 0 : `2px` }}
                      >
                        ⏭
                      </button>
                      {auth.user && (
                        <div className="save-menu-container" style={{ position: `relative` }}>
                          <button
                            className={isMobile ? 'm-row-btn' : 'queue-star-btn'}
                            title="Añadir a Playlist"
                            onClick={(ev) => {
                              if (isMobile) {
                                ev.stopPropagation();
                                setMobileSaveTrack(e);
                              } else {
                                openSaveMenuAt(ev, `s_${t}`);
                              }
                            }}
                          >
                            ⭐
                          </button>
                          {!isMobile && renderSaveMenu(e, `s_${t}`)}
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              ))
            )}
          </ul>
        </div>
        <div id="history-section" className={activeTab === `history` ? `` : `hidden`} style={{ flexGrow: 1, display: `flex`, flexDirection: `column`, overflow: `hidden`, minHeight: 0 }}>
          {player.isConnected && player.history && player.history.length > 0 && (
            <div style={{ padding: `6px 8px`, background: `#181818`, borderBottom: `1px solid #333`, position: `relative`, flexShrink: 0 }}>
              <input
                type="text"
                placeholder="Filtrar por canción o usuario..."
                spellCheck={false}
                value={historyFilter}
                onChange={(e) => { setHistoryFilter(e.target.value); setHistoryPage(0); }}
                style={{ width: `100%`, boxSizing: `border-box`, background: `#222`, color: `#fff`, border: `1px solid #444`, padding: `4px 24px 4px 6px`, fontSize: `11px` }}
              />
              {historyFilter && (
                <button
                  onClick={() => { setHistoryFilter(''); setHistoryPage(0); }}
                  style={{ position: `absolute`, right: `12px`, top: `50%`, transform: `translateY(-50%)`, background: `none`, border: `none`, color: `#888`, cursor: `pointer`, fontSize: `11px` }}
                >
                  ✕
                </button>
              )}
            </div>
          )}
          <ul id="queue-list" style={{ flexGrow: 1, overflowY: `scroll`, minHeight: 0 }}>
            {player.isConnected ? (
              filteredHistory.length === 0 ? (
                <li className="queue-empty">{historyFilter ? 'Sin coincidencias en el historial' : 'El historial está vacío'}</li>
              ) : (
                filteredHistory.slice(historyPage * 15, (historyPage + 1) * 15).map((e, t) => (
                  <li
                    key={`${e.uri || e.title}_${e.played_at || t}`}
                    draggable={!isMobile}
                    className={showSaveMenu === `h_${t}` ? 'd-menu-open' : ''}
                    onDragStart={!isMobile ? (ev) => ev.dataTransfer.setData(`track`, JSON.stringify(e)) : undefined}
                    onClick={isMobile ? () => handlePlayTrack(e.uri, e.title) : undefined}
                    style={{ cursor: `pointer`, display: `flex`, justifyContent: `space-between`, alignItems: `center`, gap: `8px`, padding: `6px 8px`, borderBottom: `1px solid #333` }}
                  >
                    {isMobile ? (
                      <>
                        {e.thumbnail && <img className="m-track-thumb" src={e.thumbnail} alt="" loading="lazy" />}
                        <div className="m-track-text">
                          <div className="m-track-title">{e.title}</div>
                          <div className="m-track-sub">
                            {e.played_by_name ? `${e.played_by_name} • ` : ''}{timeAgo(e.played_at)}
                          </div>
                        </div>
                        <div style={{ display: `flex`, gap: `6px`, flexShrink: 0, alignItems: `center` }}>
                          {auth.user && (
                            <button
                              className="m-row-btn"
                              title="Añadir a Playlist"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                setMobileSaveTrack(e);
                              }}
                            >
                              ⭐
                            </button>
                          )}
                          <button
                            className="m-row-btn"
                            title="Sonar siguiente"
                            onClick={(ev) => handlePlayNext(e.uri, e.title, ev)}
                            style={{ color: `#60a5fa` }}
                          >
                            ⏭
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                    {e.thumbnail && <img className="d-track-thumb" src={e.thumbnail} alt="" loading="lazy" />}
                    <div className="d-track-text">
                      <div className="d-track-title" title={e.title}>{e.title}</div>
                      <div className="d-track-sub">
                        {e.played_by_name ? `Pedido por ${e.played_by_name} • ` : ''}{timeAgo(e.played_at)}
                      </div>
                    </div>
                    <div className="d-row-actions" style={{ display: `flex`, gap: `4px`, alignItems: `center`, flexShrink: 0 }}>
                      {auth.user && (
                        <div className="save-menu-container" style={{ position: `relative` }}>
                          <button
                            className="queue-star-btn"
                            title="Añadir a Playlist"
                            onClick={(ev) => openSaveMenuAt(ev, `h_${t}`)}
                          >
                            ⭐
                          </button>
                          {renderSaveMenu(e, `h_${t}`)}
                        </div>
                      )}
                      <button
                        className="queue-remove-btn"
                        title="Sonar siguiente"
                        onClick={(ev) => handlePlayNext(e.uri, e.title, ev)}
                        style={{ color: `#60a5fa`, marginLeft: `2px` }}
                      >
                        ⏭
                      </button>
                      <button
                        className="queue-remove-btn"
                        title="Reproducir"
                        onClick={() => handlePlayTrack(e.uri, e.title)}
                        style={{ color: `#4ade80`, marginLeft: `2px` }}
                      >
                        ▶
                      </button>
                    </div>
                      </>
                    )}
                  </li>
                ))
              )
            ) : (
              <li className="queue-empty">Conéctate a un canal de voz para ver el historial</li>
            )}
          </ul>
          {player.isConnected && filteredHistory.length > 0 && (
            <div style={{ display: `flex`, justifyContent: `space-between`, alignItems: `center`, padding: `8px`, background: `var(--wmp-grad-bottom)`, borderTop: `1px solid var(--wmp-color-bottom-border)`, flexShrink: 0, minHeight: `36px`, boxSizing: `border-box` }}>
              <button
                onClick={() => setHistoryPage((e) => Math.max(0, e - 1))}
                disabled={historyPage === 0}
                style={{ background: `transparent`, border: `1px solid var(--wmp-color-btn-border)`, color: `var(--wmp-text-menubar)`, padding: `2px 8px`, borderRadius: `3px`, cursor: historyPage === 0 ? `not-allowed` : `pointer`, opacity: historyPage === 0 ? 0.5 : 1 }}
              >
                ◀
              </button>
              <span style={{ fontSize: `11px`, color: `var(--wmp-text-menubar)` }}>
                Página {historyPage + 1} de {Math.max(1, Math.ceil(filteredHistory.length / 15))}
              </span>
              <button
                onClick={() => setHistoryPage((e) => e + 1)}
                disabled={historyPage >= Math.ceil(filteredHistory.length / 15) - 1}
                style={{ background: `transparent`, border: `1px solid var(--wmp-color-btn-border)`, color: `var(--wmp-text-menubar)`, padding: `2px 8px`, borderRadius: `3px`, cursor: historyPage >= Math.ceil(filteredHistory.length / 15) - 1 ? `not-allowed` : `pointer`, opacity: historyPage >= Math.ceil(filteredHistory.length / 15) - 1 ? 0.5 : 1 }}
              >
                ▶
              </button>
            </div>
          )}
        </div>
        <div id="playlists-section" className={activeTab === `playlists` ? `` : `hidden`} style={{ flexGrow: 1, display: `flex`, flexDirection: `column`, overflow: `hidden`, minHeight: 0 }}>
          {auth.user ? (
            playlists.currentPlaylist ? (
              <div className="playlist-detail" style={{ flexGrow: 1, display: `flex`, flexDirection: `column`, overflow: `hidden`, minHeight: 0 }}>
                <div style={{ padding: `8px`, borderBottom: `1px solid #444`, display: `flex`, justifyContent: `space-between`, alignItems: `center`, flexShrink: 0, gap: `4px` }}>
                  <div style={{ flex: 1, minWidth: 0, whiteSpace: `nowrap`, overflow: `hidden`, textOverflow: `ellipsis`, paddingRight: `4px`, display: `flex`, alignItems: `center`, gap: `4px` }}>
                    <button onClick={() => { playlists.setCurrentPlaylist(null); setPlaylistFilter(''); }} style={{ background: `none`, color: `#ccc`, border: `none`, cursor: `pointer`, padding: 0 }}>
                      ←
                    </button>
                    <strong style={{ color: `#fff`, overflow: `hidden`, textOverflow: `ellipsis` }} title={playlists.currentPlaylist.name}>{playlists.currentPlaylist.name}</strong>
                    <button
                      onClick={() => openRenamePlaylistModal(playlists.currentPlaylist.name)}
                      title="Renombrar playlist"
                      style={{ background: `none`, border: `none`, color: `#aaa`, cursor: `pointer`, fontSize: `11px`, padding: `0 2px`, flexShrink: 0 }}
                    >
                      ✏️
                    </button>
                  </div>
                  <div style={{ display: `flex`, gap: `4px`, flexShrink: 0 }}>
                    <button
                      onClick={() => playlists.loadPlaylist(playlists.currentPlaylist.name, false)}
                      title="Cargar playlist en orden"
                      style={{ background: `#238E23`, color: `white`, border: `none`, borderRadius: `4px`, padding: `4px 7px`, cursor: `pointer`, fontSize: `10px`, fontWeight: `bold` }}
                    >
                      ▶ Cargar
                    </button>
                    <button
                      onClick={() => playlists.loadPlaylist(playlists.currentPlaylist.name, true)}
                      title="Cargar playlist mezclada (aleatorio)"
                      style={{ background: `#2563eb`, color: `white`, border: `none`, borderRadius: `4px`, padding: `4px 7px`, cursor: `pointer`, fontSize: `10px`, fontWeight: `bold` }}
                    >
                      🔀 Mezclar
                    </button>
                  </div>
                </div>
                {playlists.currentPlaylist.tracks.length > 0 && (
                  <div style={{ padding: `5px 8px`, background: `#181818`, borderBottom: `1px solid #333`, position: `relative`, flexShrink: 0 }}>
                    <input
                      type="text"
                      placeholder="Filtrar canciones en esta playlist..."
                      spellCheck={false}
                      value={playlistFilter}
                      onChange={(e) => setPlaylistFilter(e.target.value)}
                      style={{ width: `100%`, boxSizing: `border-box`, background: `#222`, color: `#fff`, border: `1px solid #444`, padding: `3px 22px 3px 6px`, fontSize: `11px` }}
                    />
                    {playlistFilter && (
                      <button
                        onClick={() => setPlaylistFilter('')}
                        style={{ position: `absolute`, right: `12px`, top: `50%`, transform: `translateY(-50%)`, background: `none`, border: `none`, color: `#888`, cursor: `pointer`, fontSize: `11px` }}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                )}
                <ul id="queue-list" style={{ flexGrow: 1, overflowY: `scroll`, minHeight: 0 }}>
                  {filteredPlaylistTracks.length === 0 ? (
                    <li className="queue-empty">{playlistFilter ? 'Sin coincidencias' : 'Vacía'}</li>
                  ) : (
                    filteredPlaylistTracks.map(({ track: e, origIdx: t }) => (
                      <li
                        key={`${e.uri || e.title}_${t}`}
                        draggable={!playlistFilter}
                        onDragStart={(ev) => {
                          ev.dataTransfer.setData(`track`, JSON.stringify(e));
                          setPlaylistDragIndex(t);
                        }}
                        onDragOver={(ev) => {
                          ev.preventDefault();
                          setPlaylistDragOverIndex(t);
                        }}
                        onDragEnd={() => {
                          setPlaylistDragIndex(null);
                          setPlaylistDragOverIndex(null);
                        }}
                        onDrop={async (ev) => {
                          ev.preventDefault();
                          if (ev.dataTransfer.getData(`track`) && playlistDragIndex !== null && playlistDragIndex !== t) {
                            await playlists.reorderPlaylist(playlists.currentPlaylist.name, playlistDragIndex, t);
                          }
                          setPlaylistDragIndex(null);
                          setPlaylistDragOverIndex(null);
                        }}
                        style={{ cursor: `pointer`, display: `flex`, justifyContent: `space-between`, padding: `6px 8px`, borderBottom: `1px solid #333`, borderTop: playlistDragOverIndex === t ? `2px solid #4ade80` : `2px solid transparent` }}
                      >
                        {isMobile ? (
                          <>
                            {e.thumbnail && <img className="m-track-thumb" src={e.thumbnail} alt="" loading="lazy" />}
                            <div className="m-track-text" onClick={() => handlePlayTrack(e.uri, e.title)}>
                              <div className="m-track-title">{e.title}</div>
                              <div className="m-track-sub">{e.author ? `${e.author} • ` : ''}{formatTime(e.duration_ms)}</div>
                            </div>
                            <div style={{ display: `flex`, gap: `6px`, flexShrink: 0, alignItems: `center` }}>
                              <button className="m-row-btn" title="Sonar siguiente" onClick={(ev) => handlePlayNext(e.uri, e.title, ev)} style={{ color: `#60a5fa` }}>⏭</button>
                              <button className="m-row-btn" title="Quitar de playlist" onClick={(ev) => { ev.stopPropagation(); playlists.removeFromPlaylist(playlists.currentPlaylist.name, e.uri); }} style={{ color: `#ef4444` }}>✕</button>
                            </div>
                          </>
                        ) : (
                          <>
                            {e.thumbnail && <img className="d-track-thumb" src={e.thumbnail} alt="" loading="lazy" />}
                            <div className="d-track-text" onClick={() => handlePlayTrack(e.uri, e.title)}>
                              <div className="d-track-title" title={e.title}>{e.title}</div>
                              <div className="d-track-sub">{e.author || 'YouTube'}</div>
                            </div>
                            <span className="d-track-dur">{formatTime(e.duration_ms)}</span>
                            <div className="d-row-actions" style={{ display: `flex`, gap: `3px`, alignItems: `center`, flexShrink: 0 }}>
                              <button className="queue-remove-btn" title="Sonar siguiente" onClick={(ev) => handlePlayNext(e.uri, e.title, ev)} style={{ color: `#60a5fa`, marginLeft: `2px` }}>⏭</button>
                              <button className="queue-remove-btn" title="Reproducir" onClick={() => handlePlayTrack(e.uri, e.title)} style={{ color: `#4ade80`, marginLeft: `2px` }}>▶</button>
                              <button className="queue-remove-btn" title="Quitar de playlist" onClick={(ev) => { ev.stopPropagation(); playlists.removeFromPlaylist(playlists.currentPlaylist.name, e.uri); }} style={{ marginLeft: `2px` }}>X</button>
                            </div>
                          </>
                        )}
                      </li>
                    ))
                  )}
                </ul>
                <div id="playlist-footer" style={{ flexShrink: 0 }}>
                  {playlists.currentPlaylist.tracks.length} canciones • {formatTotalDuration(currentPlaylistDurationMs)}
                </div>
              </div>
            ) : (
              <div style={{ flexGrow: 1, display: `flex`, flexDirection: `column`, overflow: `hidden`, minHeight: 0 }}>
                <div style={{ padding: `6px 8px`, borderBottom: `1px solid #333`, display: `flex`, gap: `6px`, flexShrink: 0, background: `#161616` }}>
                  <button
                    onClick={() => openCreatePlaylistModal()}
                    style={{ flex: 1, background: `#222`, color: `#4ade80`, border: `1px solid #333`, borderRadius: `3px`, padding: `4px 6px`, fontSize: `10px`, cursor: `pointer`, fontWeight: `bold` }}
                  >
                    + Nueva
                  </button>
                  <button
                    onClick={() => handleImportYoutubePlaylist()}
                    title="Importar Playlist desde enlace de YouTube"
                    style={{ flex: 1, background: `#222`, color: `#60a5fa`, border: `1px solid #333`, borderRadius: `3px`, padding: `4px 6px`, fontSize: `10px`, cursor: `pointer`, fontWeight: `bold` }}
                  >
                    📥 Importar YT
                  </button>
                </div>
                {Object.keys(playlists.playlists || {}).length > 0 && (
                  <div style={{ padding: `5px 8px`, background: `#181818`, borderBottom: `1px solid #333`, position: `relative`, flexShrink: 0 }}>
                    <input
                      type="text"
                      placeholder="Filtrar playlists..."
                      spellCheck={false}
                      value={playlistFilter}
                      onChange={(e) => setPlaylistFilter(e.target.value)}
                      style={{ width: `100%`, boxSizing: `border-box`, background: `#222`, color: `#fff`, border: `1px solid #444`, padding: `3px 22px 3px 6px`, fontSize: `11px` }}
                    />
                    {playlistFilter && (
                      <button
                        onClick={() => setPlaylistFilter('')}
                        style={{ position: `absolute`, right: `12px`, top: `50%`, transform: `translateY(-50%)`, background: `none`, border: `none`, color: `#888`, cursor: `pointer`, fontSize: `11px` }}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                )}
                <ul id="queue-list" style={{ flexGrow: 1, overflowY: `scroll`, minHeight: 0 }}>
                  {filteredPlaylistEntries.length === 0 ? (
                    <li className="queue-empty">{playlistFilter ? 'Sin coincidencias' : 'No tienes playlists guardadas'}</li>
                  ) : (
                    filteredPlaylistEntries.map(([e, t]) => (
                      <li key={e} style={{ cursor: `pointer`, display: `flex`, justifyContent: `space-between`, padding: `6px 8px`, borderBottom: `1px solid #333` }} onClick={() => { setPlaylistFilter(''); playlists.fetchPlaylist(e); }}>
                        <div className="queue-track-title" style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ opacity: 0.6, marginRight: `4px` }}>📁</span> {e}
                        </div>
                        <div className="queue-track-controls" style={{ gap: `6px`, flexShrink: 0 }}>
                          <span style={{ fontSize: `10px`, color: `#888` }}>
                            {t} temas • {formatTotalDuration(playlists.playlistDurations?.[e] || 0)}
                          </span>
                          <button className="queue-remove-btn" title="Renombrar playlist" onClick={(ev) => { ev.stopPropagation(); openRenamePlaylistModal(e); }}>✏️</button>
                          <button className="queue-remove-btn" title="Eliminar playlist" onClick={(ev) => { ev.stopPropagation(); openDeletePlaylistModal(e); }}>🗑️</button>
                        </div>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            )
          ) : (
            <div style={{ padding: `20px`, textAlign: `center`, color: `#888` }}>Inicia sesión</div>
          )}
        </div>
      </>
    )}
  </div>
  {!isMobile && <div className="resize-handle" onMouseDown={startResizeQueue} onTouchStart={startResizeQueue} style={{ cursor: `col-resize`, width: `4px`, background: `var(--wmp-color-menubar-border)`, display: currentView !== 'player' ? 'none' : undefined }}></div>}
  <div id="wmp-queue-panel" className={mobileView === `queue` ? `` : `mobile-hidden`} style={{ width: isMobile ? '100%' : `${queuePanelWidth}px`, minWidth: isMobile ? 0 : `200px`, display: (currentView !== 'player' || (isMobile && mobileView !== 'queue')) ? 'none' : undefined }}>
    <div id="playlist-header" style={{ flexShrink: 0, minHeight: `32px`, boxSizing: `border-box`, display: `flex`, justifyContent: `space-between`, alignItems: `center`, paddingRight: `6px` }}>
      <div style={{ padding: `4px`, fontSize: `11px`, fontWeight: `bold` }}>
        Cola de Reproducción{player.queue?.length > 0 ? ` (${player.queue.length})` : ''}
      </div>
      <div style={{ display: `flex`, gap: `4px` }}>
        {(!player.queue || player.queue.length === 0) && player.status?.has_saved_queue && auth.user && (
          <button
            onClick={requireAuth(handleRestoreQueue)}
            title="Restaurar última cola guardada"
            style={{ background: `var(--wmp-grad-btn)`, color: `var(--wmp-text-btn)`, border: `1px solid var(--wmp-color-btn-border)`, borderRadius: `3px`, padding: `2px 6px`, fontSize: `10px`, cursor: `pointer` }}
          >
            🔄 Restaurar
          </button>
        )}
        <button
          onClick={handleSaveQueueAsPlaylist}
          title="Guardar cola actual como Playlist"
          style={{ background: `var(--wmp-grad-btn)`, color: `var(--wmp-text-btn)`, border: `1px solid var(--wmp-color-btn-border)`, borderRadius: `3px`, padding: `2px 6px`, fontSize: `10px`, cursor: `pointer` }}
        >
          💾 Guardar
        </button>
        {player.queue && player.queue.length > 0 && (
          <button
            onClick={handleClearQueue}
            title="Limpiar cola sin detener la canción actual"
            style={{ background: `var(--wmp-grad-btn)`, color: `var(--wmp-text-btn)`, border: `1px solid var(--wmp-color-btn-border)`, borderRadius: `3px`, padding: `2px 6px`, fontSize: `10px`, cursor: `pointer` }}
          >
            🧹 Limpiar
          </button>
        )}
      </div>
    </div>
    <div id="queue-section" style={{ flexGrow: 1, overflowY: `scroll` }} onDragOver={(e) => e.preventDefault()} onDrop={async (e) => { e.preventDefault(); const raw = e.dataTransfer.getData(`track`); if (raw) { try { const tr = JSON.parse(raw); await handlePlayTrack(tr.uri, tr.title); } catch {} } }}>
      <ul id="queue-list" style={{ minHeight: `100%`, paddingBottom: `40px` }}>
        {player.nowPlaying && (
          <li className="now-playing-indicator">
            <span className="np-icon">▶</span>
            <span className="np-title">{player.nowPlaying.title}</span>
            <span style={{ fontSize: `10px` }}>{formatTime(player.nowPlaying.duration_ms)}</span>
          </li>
        )}
        {!player.queue || player.queue.length === 0 ? (
          <li className="queue-empty">La cola está vacía</li>
        ) : (
          player.queue.map((e, t) => (
            <li
              key={`${e.uri || e.title}_${t}`}
              draggable={!isMobile && !!auth.user}
              className={showSaveMenu === `q_${t}` ? 'd-menu-open' : ''}
              onContextMenu={!isMobile && auth.user ? (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                const x = Math.min(ev.clientX, window.innerWidth - 170);
                const y = Math.min(ev.clientY, window.innerHeight - 90);
                setContextMenu({ x, y, index: t });
              } : undefined}
              onDragStart={!isMobile && auth.user ? (ev) => { setDraggedItemIndex(t); ev.dataTransfer.effectAllowed = `move`; } : undefined}
              onDragOver={!isMobile && auth.user ? (ev) => { ev.preventDefault(); setDragOverIndex(t); } : undefined}
              onDragEnd={!isMobile ? () => { setDraggedItemIndex(null); setDragOverIndex(null); } : undefined}
              onDrop={!isMobile && auth.user ? (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                const rawTrack = ev.dataTransfer.getData(`track`);
                if (rawTrack) {
                  try {
                    const tr = JSON.parse(rawTrack);
                    handlePlayTrack(tr.uri, tr.title, t);
                  } catch {}
                } else if (draggedItemIndex !== null && draggedItemIndex !== t) {
                  player.reorder(draggedItemIndex, t);
                }
                setDraggedItemIndex(null);
                setDragOverIndex(null);
              } : undefined}
              style={{ cursor: !isMobile && auth.user ? `grab` : `default`, display: `flex`, justifyContent: `space-between`, padding: `6px 8px`, borderBottom: `1px solid #333`, borderTop: dragOverIndex === t ? `2px solid #4ade80` : `2px solid transparent` }}
            >
              {isMobile ? (
                <>
                  {e.thumbnail && <img className="m-track-thumb" src={e.thumbnail} alt="" loading="lazy" />}
                  <div className="m-track-text">
                    <div className="m-track-title">{t + 1}. {e.title}</div>
                    <div className="m-track-sub">{e.author ? `${e.author} • ` : ''}{formatTime(e.duration_ms)}</div>
                  </div>
                  {auth.user && (
                    <button
                      type="button"
                      className="m-row-btn more"
                      aria-label="Opciones de la canción"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setMobileQueueAction({ track: e, index: t });
                      }}
                    >
                      ⋮
                    </button>
                  )}
                </>
              ) : (
                <>
                  {e.thumbnail && <img className="d-track-thumb" src={e.thumbnail} alt="" loading="lazy" />}
                  <div className="d-track-text">
                    <div className="d-track-title" title={e.title}>
                      <span style={{ opacity: 0.6 }}>≡ {t + 1}.</span> {e.title}
                    </div>
                    <div className="d-track-sub">{e.author || 'YouTube'}</div>
                  </div>
                  <div className="queue-track-controls" style={{ display: `flex`, gap: `4px`, alignItems: `center`, flexShrink: 0 }}>
                    <span className="d-track-dur">{formatTime(e.duration_ms)}</span>
                    <div className="d-row-actions" style={{ display: `flex`, gap: `3px`, alignItems: `center` }}>
                      {auth.user && (
                        <button
                          className="queue-remove-btn"
                          title="Reproducir ahora"
                          style={{ color: `#4ade80`, marginLeft: `2px` }}
                          onClick={requireAuth(async (ev) => {
                            ev.stopPropagation();
                            await player.reorder(t, 0);
                            await player.skip();
                          })}
                        >
                          ▶
                        </button>
                      )}
                      {auth.user && (
                        <div className="save-menu-container" style={{ position: `relative` }}>
                          <button className="queue-star-btn" title="Añadir a Playlist" onClick={(ev) => openSaveMenuAt(ev, `q_${t}`)}>⭐</button>
                          {renderSaveMenu(e, `q_${t}`)}
                        </div>
                      )}
                      <button className="queue-remove-btn" title="Quitar de la cola" onClick={requireAuth((ev) => { ev.stopPropagation(); player.remove(t); })} style={{ marginLeft: `2px` }}>X</button>
                    </div>
                  </div>
                </>
              )}
            </li>
          ))
        )}
      </ul>
    </div>
    <div id="playlist-footer">
      {player.queue?.length || 0} canciones • {formatTotalDuration(totalQueueDurationMs)}
    </div>
  </div>
          </>
        ) : (
<div className="xp-login-screen">
              <div className="xp-login-top"></div>
              <div className="xp-login-middle">
                <div className="xp-login-left">
                  <div className="xp-left-content" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", marginRight: "20px" }}>
                    <div className="xp-logo" style={{ marginBottom: "15px", display: "flex", flexDirection: "column", alignItems: "flex-start" }}>
                      <img src="/windows-xp-icon-logo.png" alt="Windows XP" style={{ height: "64px", marginBottom: "8px", filter: "drop-shadow(2px 2px 3px rgba(0,0,0,0.4))" }} />
                      <div style={{ fontWeight: "bold", fontFamily: "'Arial Black', sans-serif", fontSize: "26px", lineHeight: "1", color: "white", textShadow: "1px 1px 2px rgba(0,0,0,0.8)" }}>CriZpy</div>
                      <div style={{ fontFamily: "Arial, sans-serif", fontWeight: "bold", fontSize: "20px", lineHeight: "1.2", color: "#ff6600", textShadow: "1px 1px 2px rgba(0,0,0,0.8)" }}>Media Player</div>
                    </div>
                    <div className="xp-welcome-text" style={{ fontFamily: "Tahoma, sans-serif", fontSize: "18px", textShadow: "1px 1px 2px rgba(0,0,0,0.8)", textAlign: "left", lineHeight: "1.2", margin: "0" }}>Haga clic en su nombre<br/>para comenzar</div>
                  </div>
                </div>
                
                <div className="xp-divider"></div>
  
                <div className="xp-login-right">
                  {auth.user ? (
                    <div className="xp-user-card" onClick={() => setCurrentView("player")}>
                      <div className="xp-avatar">
                        <img 
                          src={auth.user.avatar ? (auth.user.avatar.startsWith("http") ? auth.user.avatar : `https://cdn.discordapp.com/avatars/${auth.user.id}/${auth.user.avatar}.png`) : "https://cdn.discordapp.com/embed/avatars/0.png"} 
                          alt="Avatar" 
                          style={{ objectFit: "cover", width: "100%", height: "100%" }} 
                          onError={(e) => { e.target.onerror = null; e.target.src = "https://cdn.discordapp.com/embed/avatars/0.png"; }}
                        />
                      </div>
                      <div className="xp-user-info">
                        <div className="xp-user-name">{auth.user.name || auth.user.username}</div>
                      </div>
                    </div>
                  ) : (
                    <div className="xp-user-card" onClick={auth.login}>
                      <div className="xp-avatar">
                        <img src="/michis.jpg" alt="Guest" style={{ objectFit: "cover", width: "100%", height: "100%" }} />
                      </div>
                      <div className="xp-user-info">
                        <div className="xp-user-name">Usuario</div>
                        <div className="xp-user-status">Haga clic para iniciar sesión</div>
                      </div>
                    </div>
                  )}
                  {auth.authError && (
                    <div style={{
                      marginTop: "12px",
                      maxWidth: "280px",
                      padding: "8px 10px",
                      background: "rgba(185, 28, 28, 0.9)",
                      border: "1px solid #fecaca",
                      borderRadius: "4px",
                      color: "#fff",
                      fontSize: "12px",
                      fontFamily: "Tahoma, sans-serif",
                      lineHeight: "1.35",
                      boxShadow: "0 2px 6px rgba(0,0,0,0.4)"
                    }}>
                      {auth.authError}
                    </div>
                  )}
                </div>
              </div>
              
              <div className="xp-login-bottom">
                <div className="xp-power-btn" onClick={() => { if (auth.user) setShowLogoutModal(true); }}>
                  <div className="xp-power-icon">⏻</div>
                  <span style={{ color: "white" }}>Cerrar sesión</span>
                </div>
                {!auth.user && (
                  <div style={{ fontFamily: "Tahoma, sans-serif", fontSize: "13px", color: "rgba(255,255,255,0.7)", textShadow: "1px 1px 2px rgba(0,0,0,0.6)", textAlign: "right" }}>Debes de iniciar sesión para poder usar el Player</div>
                )}
              </div>
            </div>
        )}

  
      {showLogoutModal && (
        <div style={{
          position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: "rgba(0, 0, 0, 0.5)", zIndex: 9999,
          display: "flex", justifyContent: "center", alignItems: "center"
        }}>
          <div className="xp-modal-window" style={{
            width: "350px",
            maxWidth: "92vw",
            backgroundColor: "#ece9d8",
            border: "1px solid #0054e3",
            borderTopLeftRadius: "5px",
            borderTopRightRadius: "5px",
            boxShadow: "2px 2px 10px rgba(0,0,0,0.5)",
            fontFamily: "Tahoma, sans-serif",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden"
          }}>
            {/* XP Title Bar */}
            <div style={{
              background: "linear-gradient(180deg, #0058e6 0%, #3a93ff 9%, #288eff 18%, #127dff 27%, #036bfe 46%, #0262ee 50%, #0054e3 53%, #0054e3 76%, #0055eb 87%, #005bf5 100%)",
              padding: "4px 6px",
              color: "white",
              fontWeight: "bold",
              fontSize: "13px",
              textShadow: "1px 1px 1px rgba(0,0,0,0.7)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center"
            }}>
              <span style={{ marginLeft: "2px" }}>Cerrar sesión</span>
              <div 
                onClick={() => setShowLogoutModal(false)}
                style={{
                  background: "linear-gradient(180deg, #e59779 0%, #da5f38 100%)",
                  border: "1px solid white",
                  borderRadius: "3px",
                  width: "21px",
                  height: "21px",
                  display: "flex",
                  justifyContent: "center",
                  alignItems: "center",
                  fontWeight: "bold",
                  cursor: "pointer",
                  fontSize: "14px",
                  lineHeight: 1,
                  boxShadow: "1px 1px 2px rgba(0,0,0,0.3)"
                }}
              >×</div>
            </div>
            
            {/* Modal Body */}
            <div style={{ padding: "20px", display: "flex", flexDirection: "column", alignItems: "center", background: "linear-gradient(180deg, #fff 0%, #ece9d8 100%)" }}>
              <div style={{ display: "flex", alignItems: "center", marginBottom: "20px", width: "100%", justifyContent: "center" }}>
                <div style={{
                  width: "48px",
                  height: "48px",
                  background: "url('/windows-xp-icon-logo.png') center/contain no-repeat",
                  marginRight: "15px",
                  filter: "drop-shadow(1px 1px 2px rgba(0,0,0,0.3))"
                }}></div>
                <div style={{ fontSize: "14px", color: "black", maxWidth: "200px", lineHeight: "1.3" }}>
                  Estás a punto de cerrar sesión ¿Estás de acuerdo?
                </div>
              </div>
              
              {/* Buttons */}
              <div style={{ display: "flex", gap: "20px" }}>
                <button 
                  onClick={() => {
                    auth.logout();
                    setShowLogoutModal(false);
                  }}
                  style={{
                    padding: "4px 20px",
                    background: "linear-gradient(180deg, #4da4ff 0%, #0060fb 100%)",
                    border: "1px solid #003c74",
                    borderRadius: "3px",
                    color: "white",
                    fontWeight: "bold",
                    fontSize: "12px",
                    cursor: "pointer",
                    boxShadow: "inset 1px 1px 1px rgba(255,255,255,0.4), 1px 1px 2px rgba(0,0,0,0.3)",
                    minWidth: "75px"
                  }}
                >SÍ</button>
                <button 
                  onClick={() => setShowLogoutModal(false)}
                  style={{
                    padding: "4px 20px",
                    background: "linear-gradient(180deg, #ff7b7b 0%, #e60000 100%)",
                    border: "1px solid #8b0000",
                    borderRadius: "3px",
                    color: "white",
                    fontWeight: "bold",
                    fontSize: "12px",
                    cursor: "pointer",
                    boxShadow: "inset 1px 1px 1px rgba(255,255,255,0.4), 1px 1px 2px rgba(0,0,0,0.3)",
                    minWidth: "75px"
                  }}
                >NO</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {xpModal && (
        <div
          onClick={() => setXpModal(null)}
          style={{
            position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: "rgba(0, 0, 0, 0.55)", zIndex: 9999,
            display: "flex", justifyContent: "center", alignItems: "center"
          }}
        >
          <div
            className="xp-modal-window"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "360px",
              maxWidth: "92vw",
              maxHeight: "88dvh",
              backgroundColor: "#ece9d8",
              border: "1px solid #0054e3",
              borderTopLeftRadius: "5px",
              borderTopRightRadius: "5px",
              boxShadow: "2px 2px 12px rgba(0,0,0,0.6)",
              fontFamily: "Tahoma, sans-serif",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden"
            }}
          >
            {/* XP Title Bar */}
            <div style={{
              background: "linear-gradient(180deg, #0058e6 0%, #3a93ff 9%, #288eff 18%, #127dff 27%, #036bfe 46%, #0262ee 50%, #0054e3 53%, #0054e3 76%, #0055eb 87%, #005bf5 100%)",
              padding: "4px 6px",
              color: "white",
              fontWeight: "bold",
              fontSize: "13px",
              textShadow: "1px 1px 1px rgba(0,0,0,0.7)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center"
            }}>
              <span style={{ marginLeft: "2px" }}>{xpModal.title}</span>
              <div
                onClick={() => setXpModal(null)}
                style={{
                  background: "linear-gradient(180deg, #e59779 0%, #da5f38 100%)",
                  border: "1px solid white",
                  borderRadius: "3px",
                  width: "21px",
                  height: "21px",
                  display: "flex",
                  justifyContent: "center",
                  alignItems: "center",
                  fontWeight: "bold",
                  cursor: "pointer",
                  fontSize: "14px",
                  lineHeight: 1,
                  boxShadow: "1px 1px 2px rgba(0,0,0,0.3)"
                }}
              >×</div>
            </div>

            {/* XP Modal Body */}
            <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: "12px", background: "linear-gradient(180deg, #fff 0%, #ece9d8 100%)", color: "#111" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <div style={{
                  width: "36px",
                  height: "36px",
                  flexShrink: 0,
                  background: "url('/windows-xp-icon-logo.png') center/contain no-repeat",
                  filter: "drop-shadow(1px 1px 2px rgba(0,0,0,0.3))"
                }}></div>
                <div style={{ fontSize: "12px", color: "#111", lineHeight: "1.35" }}>
                  {xpModal.message}
                </div>
              </div>

              {(xpModal.type === 'single' || xpModal.type === 'double') && (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div>
                    {xpModal.label1 && <div style={{ fontSize: "11px", fontWeight: "bold", marginBottom: "3px", color: "#222" }}>{xpModal.label1}</div>}
                    <input
                      type="text"
                      autoFocus
                      value={xpModal.value1 || ''}
                      placeholder={xpModal.placeholder1 || ''}
                      onChange={(e) => setXpModal({ ...xpModal, value1: e.target.value })}
                      onKeyDown={async (e) => {
                        if (e.key === 'Enter') {
                          const fn = xpModal.onConfirm;
                          const v1 = xpModal.value1;
                          const v2 = xpModal.value2;
                          setXpModal(null);
                          if (fn) await fn(v1, v2);
                        } else if (e.key === 'Escape') {
                          setXpModal(null);
                        }
                      }}
                      style={{
                        width: "100%",
                        boxSizing: "border-box",
                        padding: "5px 6px",
                        fontSize: "12px",
                        fontFamily: "Tahoma, sans-serif",
                        border: "1px solid #7f9db9",
                        backgroundColor: "#fff",
                        color: "#000"
                      }}
                    />
                  </div>
                  {xpModal.type === 'double' && (
                    <div>
                      {xpModal.label2 && <div style={{ fontSize: "11px", fontWeight: "bold", marginBottom: "3px", color: "#222" }}>{xpModal.label2}</div>}
                      <input
                        type="text"
                        value={xpModal.value2 || ''}
                        placeholder={xpModal.placeholder2 || ''}
                        onChange={(e) => setXpModal({ ...xpModal, value2: e.target.value })}
                        onKeyDown={async (e) => {
                          if (e.key === 'Enter') {
                            const fn = xpModal.onConfirm;
                            const v1 = xpModal.value1;
                            const v2 = xpModal.value2;
                            setXpModal(null);
                            if (fn) await fn(v1, v2);
                          } else if (e.key === 'Escape') {
                            setXpModal(null);
                          }
                        }}
                        style={{
                          width: "100%",
                          boxSizing: "border-box",
                          padding: "5px 6px",
                          fontSize: "12px",
                          fontFamily: "Tahoma, sans-serif",
                          border: "1px solid #7f9db9",
                          backgroundColor: "#fff",
                          color: "#000"
                        }}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Buttons */}
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "4px" }}>
                <button
                  onClick={async () => {
                    const fn = xpModal.onConfirm;
                    const v1 = xpModal.value1;
                    const v2 = xpModal.value2;
                    setXpModal(null);
                    if (fn) await fn(v1, v2);
                  }}
                  style={{
                    padding: "4px 16px",
                    background: "linear-gradient(180deg, #4da4ff 0%, #0060fb 100%)",
                    border: "1px solid #003c74",
                    borderRadius: "3px",
                    color: "white",
                    fontWeight: "bold",
                    fontSize: "12px",
                    cursor: "pointer",
                    boxShadow: "inset 1px 1px 1px rgba(255,255,255,0.4), 1px 1px 2px rgba(0,0,0,0.3)",
                    minWidth: "75px"
                  }}
                >
                  {xpModal.confirmText || 'Aceptar'}
                </button>
                <button
                  onClick={() => setXpModal(null)}
                  style={{
                    padding: "4px 16px",
                    background: "linear-gradient(180deg, #ff7b7b 0%, #e60000 100%)",
                    border: "1px solid #8b0000",
                    borderRadius: "3px",
                    color: "white",
                    fontWeight: "bold",
                    fontSize: "12px",
                    cursor: "pointer",
                    boxShadow: "inset 1px 1px 1px rgba(255,255,255,0.4), 1px 1px 2px rgba(0,0,0,0.3)",
                    minWidth: "75px"
                  }}
                >
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showActivityModal && (
        <div
          onClick={() => setShowActivityModal(false)}
          style={{
            position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: "rgba(0, 0, 0, 0.55)", zIndex: 9999,
            display: "flex", justifyContent: "center", alignItems: "center"
          }}
        >
          <div
            className="xp-modal-window"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "540px",
              maxWidth: "94vw",
              maxHeight: "86dvh",
              backgroundColor: "#ece9d8",
              border: "1px solid #0054e3",
              borderTopLeftRadius: "5px",
              borderTopRightRadius: "5px",
              boxShadow: "2px 2px 14px rgba(0,0,0,0.65)",
              fontFamily: "Tahoma, sans-serif",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden"
            }}
          >
            {/* XP Title Bar */}
            <div style={{
              background: "linear-gradient(180deg, #0058e6 0%, #3a93ff 9%, #288eff 18%, #127dff 27%, #036bfe 46%, #0262ee 50%, #0054e3 53%, #0054e3 76%, #0055eb 87%, #005bf5 100%)",
              padding: "4px 6px",
              color: "white",
              fontWeight: "bold",
              fontSize: "13px",
              textShadow: "1px 1px 1px rgba(0,0,0,0.7)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexShrink: 0
            }}>
              <span style={{ marginLeft: "2px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", paddingRight: "8px" }}>📁 Archivo — Registro de Movimientos (Últimas 48 horas)</span>
              <div
                onClick={() => setShowActivityModal(false)}
                style={{
                  background: "linear-gradient(180deg, #e59779 0%, #da5f38 100%)",
                  border: "1px solid white",
                  borderRadius: "3px",
                  width: isMobile ? "28px" : "21px",
                  height: isMobile ? "28px" : "21px",
                  flexShrink: 0,
                  display: "flex",
                  justifyContent: "center",
                  alignItems: "center",
                  fontWeight: "bold",
                  cursor: "pointer",
                  fontSize: "14px",
                  lineHeight: 1,
                  boxShadow: "1px 1px 2px rgba(0,0,0,0.3)"
                }}
              >×</div>
            </div>

            {/* Filter & Toolbar */}
            <div style={{ padding: "8px 10px", background: "#dcd9c8", borderBottom: "1px solid #b5b2a3", display: "flex", flexDirection: "column", gap: "6px", flexShrink: 0 }}>
              <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                <input
                  type="text"
                  placeholder="Buscar por usuario, canción o acción..."
                  spellCheck={false}
                  value={activityFilter}
                  onChange={(e) => setActivityFilter(e.target.value)}
                  style={{
                    flex: 1,
                    padding: "4px 6px",
                    fontSize: "11px",
                    fontFamily: "Tahoma, sans-serif",
                    border: "1px solid #7f9db9",
                    backgroundColor: "#fff",
                    color: "#000"
                  }}
                />
                {activityFilter && (
                  <button
                    onClick={() => setActivityFilter('')}
                    style={{ padding: "3px 7px", fontSize: "11px", cursor: "pointer", border: "1px solid #7f9db9", background: "#f5f4ea", color: "#333" }}
                  >
                    ✕
                  </button>
                )}
                <button
                  onClick={() => player.fetchActivity?.()}
                  title="Refrescar registro"
                  style={{ padding: "3px 8px", fontSize: "11px", cursor: "pointer", border: "1px solid #7f9db9", background: "#f5f4ea", color: "#111", fontWeight: "bold" }}
                >
                  🔄 Actualizar
                </button>
              </div>
              <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                {[
                  { id: 'all', label: '📋 Todos' },
                  { id: 'web', label: '🌐 Player Web' },
                  { id: 'discord', label: '💬 Discord' },
                  { id: 'bot', label: '🤖 Automático' }
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => setActivitySourceFilter(tab.id)}
                    style={{
                      padding: "2px 8px",
                      fontSize: "11px",
                      cursor: "pointer",
                      border: activitySourceFilter === tab.id ? "1px solid #003c74" : "1px solid #999",
                      borderRadius: "3px",
                      background: activitySourceFilter === tab.id ? "linear-gradient(180deg, #4da4ff 0%, #0060fb 100%)" : "#f5f4ea",
                      color: activitySourceFilter === tab.id ? "#fff" : "#222",
                      fontWeight: activitySourceFilter === tab.id ? "bold" : "normal"
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Activity List */}
            <div style={{ flex: 1, overflowY: "auto", background: "#141414", color: "#eee", padding: "4px 0", minHeight: "240px", maxHeight: "360px" }}>
              {(() => {
                const list = (player.activityLog || []).filter((item) => {
                  if (activitySourceFilter !== 'all' && item.source !== activitySourceFilter) return false;
                  const q = activityFilter.trim().toLowerCase();
                  if (!q) return true;
                  return (item.text || '').toLowerCase().includes(q);
                });
                if (list.length === 0) {
                  return (
                    <div style={{ padding: "30px 16px", textAlign: "center", color: "#888", fontSize: "12px" }}>
                      No hay movimientos registrados en las últimas 48 horas con este filtro.
                    </div>
                  );
                }
                return list.map((item, idx) => {
                  const dt = item.timestamp ? new Date(item.timestamp) : null;
                  const exactTime = dt && !isNaN(dt.getTime())
                    ? dt.toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
                    : '';
                  const badgeColor = item.source === 'discord' ? '#5865F2' : item.source === 'web' ? '#16a34a' : '#555';
                  const badgeText = item.source === 'discord' ? 'Discord' : item.source === 'web' ? 'Web' : 'Bot';
                  return (
                    <div
                      key={item.id || idx}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "8px",
                        padding: "6px 10px",
                        borderBottom: "1px solid #262626",
                        fontSize: "11px"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", flex: 1, minWidth: 0 }}>
                        <span style={{
                          background: badgeColor,
                          color: "#fff",
                          fontSize: "9px",
                          fontWeight: "bold",
                          padding: "1px 5px",
                          borderRadius: "3px",
                          flexShrink: 0
                        }}>
                          {badgeText}
                        </span>
                        <span style={{ color: "#e5e7eb", wordBreak: "break-word", lineHeight: "1.3" }}>
                          {item.text}
                        </span>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", flexShrink: 0, color: "#9ca3af", fontSize: "10px" }}>
                        <span>{timeAgo(item.timestamp)}</span>
                        {exactTime && <span style={{ fontSize: "9px", opacity: 0.7 }}>{exactTime}</span>}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>

            {/* Footer */}
            <div style={{ padding: "8px 12px", background: "#ece9d8", borderTop: "1px solid #b5b2a3", display: "flex", justifyContent: "space-between", alignItems: "center", flexShrink: 0 }}>
              <span style={{ fontSize: "11px", color: "#333" }}>
                Total en últimas 48h: <b>{(player.activityLog || []).length}</b> movimientos
              </span>
              <button
                onClick={() => setShowActivityModal(false)}
                style={{
                  padding: "4px 18px",
                  background: "linear-gradient(180deg, #4da4ff 0%, #0060fb 100%)",
                  border: "1px solid #003c74",
                  borderRadius: "3px",
                  color: "white",
                  fontWeight: "bold",
                  fontSize: "11px",
                  cursor: "pointer"
                }}
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
</>
  </div>
  {effectiveMiniMode && currentView === 'player' && (
    <div className="mini-mode-panel">
      <div className="mini-mode-bar">
        <div
          className="mini-next-track"
          title={player.queue?.[0] ? `Siguiente: ${player.queue[0].title} (clic para saltar)` : 'Cola vacía'}
          style={{ cursor: player.queue?.[0] ? 'pointer' : 'default' }}
          onClick={player.queue?.[0] ? requireAuth(player.skip) : undefined}
        >
          <span className="mini-next-label">Siguiente:</span>{' '}
          {player.queue?.[0] ? player.queue[0].title : 'Fin de la cola'}
        </div>
        <div className="mini-queue-meta">
          <button
            type="button"
            className={`mini-queue-pill ${miniQueueOpen ? 'active' : ''}`}
            onClick={() => setMiniQueueOpen((v) => !v)}
            title="Ver próximas canciones"
          >
            📋 {player.queue?.length || 0} · {formatTotalDuration(totalQueueDurationMs)}
          </button>
          <button
            type="button"
            className="mini-expand-btn"
            onClick={() => { setMiniQueueOpen(false); setIsMiniMode(false); }}
            title="Volver al reproductor completo"
          >
            🗖 Expandir
          </button>
        </div>
      </div>
      {miniQueueOpen && (
        <div className="mini-queue-drawer">
          {!player.queue || player.queue.length === 0 ? (
            <div className="mini-queue-empty">No hay canciones en espera</div>
          ) : (
            player.queue.slice(0, 5).map((item, idx) => (
              <div
                key={`${item.uri || item.title}_m_${idx}`}
                className="mini-queue-item"
                onClick={requireAuth(async () => {
                  await player.reorder(idx, 0);
                  await player.skip();
                })}
                title={`Reproducir ahora: ${item.title}`}
              >
                <span className="mini-queue-idx">{idx + 1}.</span>
                <span className="mini-queue-title">{item.title}</span>
                <span className="mini-queue-dur">{formatTime(item.duration_ms)}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )}
  {isMobile ? (
    currentView === 'player' && (
      <MobileControls
        isPlaying={Boolean(isPlaying)}
        voiceState={voice.voiceState}
        wakeEnabled={wake.wakeEnabled}
        wakeLoading={wake.wakeLoading}
        hasActiveModeBadge={Boolean(player.status?.shuffle || player.status?.repeat || player.status?.auto_radio || screenWake.deckMode)}
        onPlayPause={requireAuth(player.pause)}
        onPrev={requireAuth(player.prev)}
        onSkip={requireAuth(player.skip)}
        onSeekCommit={requireAuth((sec) => player.seek(sec))}
        onVoice={requireAuth(voice.toggleVoice)}
        onWake={requireAuth(wake.toggleWakeWord)}
        onOpenSettings={() => setMobileSettingsOpen(true)}
      />
    )
  ) : (
  <div id="wmp-bottom-area" className="d-bottom-area" style={{ flexShrink: 0 }}>
    <div id="bottom-info-bar">
      <div id="bottom-marquee">
        <span className="marquee-track">
          {voice.voiceState === 'listening'
            ? '🎙️ Escuchando comando de voz... (habla ahora)'
            : voice.voiceState === 'processing'
              ? '⏳ Procesando comando de voz...'
              : wake.wakeEnabled
                ? `👂 Manos libres activo — Di "${wake.wakeLabel}"`
                : 'Hecho por: TioCriZpy'}
        </span>
      </div>
    </div>
    <div id="progress-section" className="d-seek-row">
      <span id="time-current" className="d-time">0:00</span>
      <div className="seek-wrap">
        {seekPreview && (
          <div
            className={`seek-preview ${seekPreview.dragging ? 'dragging' : ''}`}
            style={{ left: `clamp(24px, ${seekPreview.pct}%, calc(100% - 24px))` }}
          >
            {formatTotalDuration(seekPreview.timeMs)}
          </div>
        )}
        <input
          type="range"
          id="seek-slider"
          min="0"
          max="100"
          step="0.1"
          defaultValue="0"
          onPointerDown={(e) => {
            const el = e.currentTarget;
            el.dataset.isSeeking = 'true';
            seekDraggingRef.current = true;
            try { el.setPointerCapture(e.pointerId); } catch {}
            updateSeekPreviewFromPointer(e, true);
          }}
          onPointerMove={updateSeekPreviewFromPointer}
          onChange={(e) => {
            const el = e.currentTarget;
            el.style.setProperty('--val', `${el.value}%`);
            if (seekDraggingRef.current) updateSeekPreviewFromValue(el, true);
          }}
          onPointerUp={(e) => {
            const el = e.currentTarget;
            try { el.releasePointerCapture(e.pointerId); } catch {}
            finishDesktopSeek(el);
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
      <span id="time-total" className="d-time">0:00</span>
    </div>
    <div id="controls-row">
      <div className="play-btn-wrapper">
        <button id="btn-play" className="control-btn play-btn" title="Play / Pausa" onClick={requireAuth(player.pause)}>
          {isPlaying ? (
            <svg id="icon-pause" width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
              <path d="M6 4h4v16H6zM14 4h4v16h-4z" />
            </svg>
          ) : (
            <svg id="icon-play" width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </button>
      </div>
      <div className="small-controls">
        <button id="btn-stop" className="control-btn sm-btn" title="Detener" onClick={requireAuth(player.stop)}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 6h12v12H6z" />
          </svg>
        </button>
        <button id="btn-prev" className="control-btn sm-btn" title="Anterior (Reiniciar)" onClick={requireAuth(player.prev)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
          </svg>
        </button>
        <button id="btn-next" className="control-btn sm-btn" title="Siguiente" onClick={requireAuth(player.skip)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />
          </svg>
        </button>
        <button id="btn-mute" className="control-btn sm-btn" title={player.status?.volume === 0 ? "Quitar silencio" : "Silenciar"} onClick={requireAuth(() => { const cur = player.status?.volume ?? 100; player.setVolume(cur > 0 ? 0 : (lastNonZeroVolumeRef.current || 100)); setLocalVolume(null); })}>
          {player.status?.volume === 0 ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="red" strokeWidth="2">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <line x1="23" y1="9" x2="17" y2="15" />
              <line x1="17" y1="9" x2="23" y2="15" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
          )}
        </button>
        <div
          id="volume-section"
          title={`Volumen: ${localVolume !== null ? displayToRealVolume(localVolume) : (player.status?.volume ?? 100)}% (Rueda del mouse para ajustar)`}
          onWheel={requireAuth((e) => {
            e.preventDefault();
            const curDisp = localVolume !== null ? Number(localVolume) : realToDisplayVolume(player.status?.volume ?? 100);
            const delta = e.deltaY < 0 ? 4 : -4;
            const nextDisp = Math.max(0, Math.min(100, curDisp + delta));
            const nextReal = displayToRealVolume(nextDisp);
            commitVolumeThrottled(nextReal);
          })}
        >
          <input
            type="range"
            id="volume-slider"
            min="0"
            max="100"
            step="1"
            value={localVolume ?? realToDisplayVolume(player.status?.volume ?? 100)}
            onPointerDown={(e) => {
              if (!auth.user) return;
              volDraggingRef.current = true;
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
            }}
            onChange={requireAuth((e) => {
              const v = Number(e.target.value);
              setLocalVolume(v);
              commitVolumeThrottled(displayToRealVolume(v));
            })}
            onPointerUp={requireAuth((e) => {
              if (!volDraggingRef.current) return;
              volDraggingRef.current = false;
              try {
                e.currentTarget.releasePointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              if (volPendingTimerRef.current) {
                clearTimeout(volPendingTimerRef.current);
                volPendingTimerRef.current = null;
              }
              const real = displayToRealVolume(e.currentTarget.value);
              player.setVolume(real);
              setLocalVolume(null);
            })}
            onPointerCancel={() => {
              volDraggingRef.current = false;
              setLocalVolume(null);
            }}
            style={{ "--val": `${localVolume ?? realToDisplayVolume(player.status?.volume ?? 100)}%` }}
          />
          <span className="volume-pct">
            {localVolume !== null ? displayToRealVolume(localVolume) : (player.status?.volume ?? 100)}%
          </span>
        </div>
      </div>
      <div className="d-controls-spacer" />
      <button className={`toggle-btn ${player.status?.shuffle ? `active` : ``}`} title={player.status?.shuffle ? `Aleatorio: ON` : `Aleatorio: OFF`} onClick={requireAuth(player.toggleShuffle)}>🔀</button>
      <button className={`toggle-btn ${player.status?.repeat ? `active` : ``}`} title={player.status?.repeat ? `Repetir: ON` : `Repetir: OFF`} onClick={requireAuth(player.toggleRepeat)}>🔁</button>
      <button
        id="btn-autoradio"
        className={`toggle-btn ${player.status?.auto_radio ? 'active' : ''}`}
        title={player.status?.auto_radio ? 'Auto-Radio (cola infinita): ON' : 'Activar Auto-Radio (cola infinita)'}
        onClick={requireAuth(handleToggleAutoRadio)}
      >
        📻
      </button>
      <div className="vol-presets" title="Perfiles rápidos de volumen">
        <button className={`preset-pill ${(player.status?.volume ?? 0) === 15 ? 'active' : ''}`} title="Modo Gaming (15%)" onClick={requireAuth(() => applyVolumePreset(15, 'Modo Gaming'))}>🎮</button>
        <button className={`preset-pill ${(player.status?.volume ?? 0) === 45 ? 'active' : ''}`} title="Modo Normal (45%)" onClick={requireAuth(() => applyVolumePreset(45, 'Modo Normal'))}>🎧</button>
        <button className={`preset-pill ${(player.status?.volume ?? 0) === 85 ? 'active' : ''}`} title="Modo Rumba (85%)" onClick={requireAuth(() => applyVolumePreset(85, 'Modo Rumba'))}>🔥</button>
      </div>
      <button
        id="btn-voice"
        className={`toggle-btn voice-btn ${voice.voiceState}`}
        title={
          voice.voiceState === 'listening'
            ? 'Escuchando... (Click o M para enviar/cancelar)'
            : voice.voiceState === 'processing'
              ? 'Procesando comando...'
              : 'Comando de voz (Tecla M)'
        }
        disabled={voice.voiceState === 'processing'}
        onClick={requireAuth(voice.toggleVoice)}
      >
        {voice.voiceState === 'processing' ? '⏳' : '🎙️'}
      </button>
      <button
        id="btn-wake"
        className={`toggle-btn wake-btn ${wake.wakeEnabled ? 'active' : ''} ${wake.wakeLoading ? 'loading' : ''}`}
        title={
          wake.wakeEnabled
            ? `Manos libres activo ("${wake.wakeLabel}") — Click para apagar`
            : 'Activar escucha continua "Ok CriZpy"'
        }
        disabled={wake.wakeLoading}
        onClick={requireAuth(wake.toggleWakeWord)}
      >
        {wake.wakeLoading ? '⏳' : '👂'}
      </button>
    </div>
  </div>
  )}

  {isMobile && (
    <>
      <MobileSettingsSheet
        open={mobileSettingsOpen}
        onClose={() => setMobileSettingsOpen(false)}
        status={player.status}
        displayVolume={currentDisplayVolume}
        onVolumeChange={mobileVolumeChange}
        onVolumeCommit={mobileVolumeCommit}
        onToggleMute={requireAuth(mobileToggleMute)}
        onPreset={requireAuth(applyVolumePreset)}
        onShuffle={requireAuth(player.toggleShuffle)}
        onRepeat={requireAuth(player.toggleRepeat)}
        onAutoRadio={requireAuth(handleToggleAutoRadio)}
        onStop={requireAuth(player.stop)}
        deckMode={screenWake.deckMode}
        deckSupported={screenWake.supported}
        onToggleDeckMode={screenWake.toggleDeckMode}
        wakeSensitivity={wake.wakeSensitivity}
        onCycleSensitivity={cycleWakeSensitivity}
        onOpenWakeCalibrator={() => setShowWakeCalibrator(true)}
        voiceFeedback={voiceFeedback}
        onToggleVoiceFeedback={toggleVoiceFeedback}
        voiceNotifications={voiceNotifications}
        onToggleNotifications={toggleDesktopNotif}
        hasSavedQueue={Boolean(player.status?.has_saved_queue)}
        onRestoreQueue={requireAuth(handleRestoreQueue)}
      />
      <MobileQueueActionSheet
        open={Boolean(mobileQueueAction)}
        track={mobileQueueAction?.track}
        index={mobileQueueAction?.index ?? 0}
        onClose={() => setMobileQueueAction(null)}
        onPlayNow={requireAuth(async (idx) => {
          await player.reorder(idx, 0);
          await player.skip();
        })}
        onMoveTop={requireAuth((idx) => player.reorder(idx, 0))}
        onOpenSavePlaylist={(track) => setMobileSaveTrack(track)}
        onRemove={requireAuth((idx) => player.remove(idx))}
      />
      <MobileSavePlaylistSheet
        open={Boolean(mobileSaveTrack)}
        track={mobileSaveTrack}
        playlistNames={Object.keys(playlists.playlists || {})}
        onClose={() => setMobileSaveTrack(null)}
        onSelectPlaylist={(name, track) => playlists.addToPlaylist(name, track)}
        onCreateNew={(track) => {
          openCreatePlaylistModal(async (createdName) => {
            await playlists.addToPlaylist(createdName, track);
          });
        }}
      />
    </>
  )}

  {!isMobile && contextMenu && (
    <div style={{ position: `fixed`, top: contextMenu.y, left: contextMenu.x, zIndex: 1e3, background: `var(--wmp-bg-dark)`, border: `1px solid var(--wmp-silver)`, borderRadius: `4px`, boxShadow: `2px 2px 10px rgba(0,0,0,0.8)`, color: `white`, minWidth: `150px`, fontSize: `13px` }}>
      <div style={{ padding: `8px 12px`, cursor: `pointer`, borderBottom: `1px solid #333` }} onClick={requireAuth(() => { player.reorder(contextMenu.index, 0); setContextMenu(null); })} onMouseEnter={(e) => (e.currentTarget.style.background = `#333`)} onMouseLeave={(e) => (e.currentTarget.style.background = `transparent`)}>
        ⬆️ Mover al tope
      </div>
      <div style={{ padding: `8px 12px`, cursor: `pointer` }} onClick={requireAuth(async () => { await player.reorder(contextMenu.index, 0); await player.skip(); setContextMenu(null); })} onMouseEnter={(e) => (e.currentTarget.style.background = `#333`)} onMouseLeave={(e) => (e.currentTarget.style.background = `transparent`)}>
        ▶️ Reproducir ahora
      </div>
    </div>
  )}
  
  <WakeCalibratorModal
    open={showWakeCalibrator}
    onClose={() => setShowWakeCalibrator(false)}
    wake={wake}
    onToast={showToast}
  />

  <div className={`toast-notification ${toast ? `visible` : ``}`}>
    {toast}
  </div>

    </div>
  )
}

export default App;
