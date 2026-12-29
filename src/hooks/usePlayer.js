import { useState, useEffect, useRef } from 'react';

const API_BASE = '/api';
const WS_PROTOCOL = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const WS_URL = `${WS_PROTOCOL}//${window.location.host}/ws`;
const API_KEY = import.meta.env.VITE_API_KEY || '';
const searchCache = new Map();
const SEARCH_CACHE_TTL_MS = 600 * 1000; // 10 minutos

function formatProgressTime(ms) {
  if (!ms || ms < 0) return '0:00';
  const sTotal = Math.floor(ms / 1000);
  const m = Math.floor(sTotal / 60);
  const s = sTotal % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function usePlayer() {
  const [isConnected, setIsConnected] = useState(false);
  const [status, setStatus] = useState(null);
  const [nowPlaying, setNowPlaying] = useState(null);
  const [queue, setQueue] = useState([]);
  const [history, setHistory] = useState([]);
  const [activityLog, setActivityLog] = useState([]);
  const [progress] = useState({ position: 0, duration: 0 });
  const [listeners, setListeners] = useState([]);
  const [channelName, setChannelName] = useState('');

  const progressRef = useRef({ position: 0, duration: 0, ts: 0 });
  const lastLocalVolRef = useRef({ value: null, ts: 0 });

  const syncProgressDom = (posMs, durMs) => {
    const pos = Math.max(0, posMs || 0);
    const dur = Math.max(0, durMs || 0);
    progressRef.current = { position: pos, duration: dur, ts: Date.now() };

    const timeCur = document.getElementById('time-current');
    const timeTot = document.getElementById('time-total');
    const slider = document.getElementById('seek-slider');
    const npTime = document.getElementById('np-time-total');

    if (timeCur) timeCur.innerText = formatProgressTime(pos);
    if (timeTot) timeTot.innerText = formatProgressTime(dur);
    if (npTime) npTime.innerText = formatProgressTime(dur);

    if (slider) {
      slider.dataset.duration = String(dur);
      if (slider.dataset.isSeeking !== 'true') {
        const pct = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0;
        slider.value = pct;
        slider.style.setProperty('--val', `${pct}%`);
      }
    }
  };

  useEffect(() => {
    let ws;
    let reconnectTimer;
    let isMounted = true;

    const connectWS = () => {
      const token = localStorage.getItem('session_token');
      const wsUrl = `${WS_URL}?api_key=${API_KEY}${token ? `&session_token=${token}` : ''}`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        setIsConnected(true);
        fetchStatus();
        fetchNowPlaying();
        fetchQueue();
        fetchHistory();
        fetchActivity();
        fetchListeners();
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          const { type, data } = payload;

          if (type === 'progress') {
            syncProgressDom(data.position_ms || 0, data.duration_ms || 0);
          } else if (type === 'track_change') {
            setNowPlaying(data);
            syncProgressDom(0, data?.duration_ms || 0);
          } else if (type === 'queue_update') {
            setQueue(data || []);
          } else if (type === 'history_update') {
            setHistory(prev => [data, ...prev].slice(0, 100));
          } else if (type === 'activity_update') {
            setActivityLog(prev => [data, ...prev].slice(0, 400));
          } else if (type === 'listeners_update') {
            setListeners(data.listeners || []);
            setChannelName(data.channel_name || '');
          } else if (type === 'state_change') {
            setStatus((prev) => {
              const next = { ...prev, ...data };
              if (
                typeof data.volume === 'number' &&
                lastLocalVolRef.current.value !== null &&
                Date.now() - lastLocalVolRef.current.ts < 900 &&
                data.volume !== lastLocalVolRef.current.value
              ) {
                next.volume = lastLocalVolRef.current.value;
              }
              return next;
            });
          } else if (type === 'track_added') {
            if (window.showToastCallback) window.showToastCallback(`Se agregó: ${data.title}`);
          } else if (type === 'toast') {
            if (window.showToastCallback) window.showToastCallback(data.message);
          } else if (type === 'channel_switched') {
            fetchStatus();
            fetchNowPlaying();
            fetchQueue();
            fetchHistory();
            fetchActivity();
            fetchListeners();
          }
        } catch (e) {
          console.error('Error parseando WS:', e);
        }
      };

      ws.onclose = (event) => {
        setIsConnected(false);
        if (!isMounted) return;
        if (event.code === 1008) {
          localStorage.removeItem('session_token');
          localStorage.removeItem('user');
          window.location.reload();
          return;
        }
        if (!localStorage.getItem('session_token')) return;
        reconnectTimer = setTimeout(connectWS, 3000);
      };

      ws.onerror = (err) => {
        console.error('WS Error:', err);
        ws.close();
      };
    };

    const handleAuthChange = () => {
      clearTimeout(reconnectTimer);
      if (localStorage.getItem('session_token')) {
        if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
          connectWS();
        }
      } else if (ws) {
        ws.close();
        setIsConnected(false);
      }
    };

    window.addEventListener('crizpy-auth-changed', handleAuthChange);
    window.addEventListener('storage', handleAuthChange);

    // La conexion inicial espera a crizpy-auth-changed tras validar /api/auth/session y asegurar cookie HttpOnly

    return () => {
      isMounted = false;
      window.removeEventListener('crizpy-auth-changed', handleAuthChange);
      window.removeEventListener('storage', handleAuthChange);
      clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, []);

  // Smooth progress interpolation every 250ms between 1s WebSocket ticks
  useEffect(() => {
    if (!nowPlaying || status?.paused) return;
    const id = setInterval(() => {
      if (document.hidden) return;
      const { position, duration, ts } = progressRef.current;
      if (!duration || !ts) return;
      const elapsed = Date.now() - ts;
      if (elapsed <= 0 || elapsed > 4000) return;
      const est = Math.min(duration, position + elapsed);
      const timeCur = document.getElementById('time-current');
      const slider = document.getElementById('seek-slider');
      if (timeCur) timeCur.innerText = formatProgressTime(est);
      if (slider && slider.dataset.isSeeking !== 'true') {
        const pct = Math.min(100, (est / duration) * 100);
        slider.value = pct;
        slider.style.setProperty('--val', `${pct}%`);
      }
    }, 250);
    return () => clearInterval(id);
  }, [nowPlaying, status?.paused]);

  // Funciones REST helper
  const apiCall = async (endpoint, method = 'GET', body = null) => {
    try {
      const options = {
        method,
        headers: {
          'x-api-key': API_KEY,
          'Content-Type': 'application/json'
        }
      };
      const token = localStorage.getItem('session_token');
      if (token) {
        options.headers['x-session-token'] = token;
      }
      if (body) options.body = JSON.stringify(body);

      const res = await fetch(`${API_BASE}${endpoint}`, options);
      if (res.status === 401) {
        localStorage.removeItem('session_token');
        localStorage.removeItem('user');
        window.location.reload();
        return null;
      }
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        if (errorData.detail && window.showToastCallback) {
          window.showToastCallback(errorData.detail);
        }
        throw new Error(`API Error: ${res.status}`);
      }
      return await res.json();
    } catch (e) {
      console.error(`Error en ${endpoint}:`, e);
      return null;
    }
  };

  const fetchStatus = () => apiCall('/status').then(res => res && setStatus(res));
  const fetchNowPlaying = () => apiCall('/now').then(res => {
    if (res && res.playing) {
      setNowPlaying(res);
      syncProgressDom(res.position_ms || 0, res.duration_ms || 0);
      setStatus(prev => ({
        ...prev,
        paused: res.paused,
        volume: res.volume,
        repeat: res.repeat,
        shuffle: res.shuffle,
        auto_radio: res.auto_radio,
        has_saved_queue: res.has_saved_queue
      }));
    } else {
      setNowPlaying(null);
      syncProgressDom(0, 0);
    }
  });
  const fetchQueue = () => apiCall('/queue').then(res => res && setQueue(res.queue || []));
  const fetchHistory = () => apiCall('/history').then(res => res && setHistory(res.history || []));
  const fetchActivity = () => apiCall('/activity').then(res => res && setActivityLog(res.activity || []));
  const fetchListeners = () => apiCall('/listeners').then(res => {
    if (res) {
      setListeners(res.listeners || []);
      setChannelName(res.channel_name || '');
    }
  });

  const play = (query, index = null, play_next = false) => apiCall('/play', 'POST', { query, index, play_next });
  const clearQueue = () => apiCall('/queue/clear', 'POST');
  const summon = () => apiCall('/summon', 'POST').then((res) => {
    if (res?.summoned) {
      fetchListeners();
      fetchStatus();
      if (window.showToastCallback) window.showToastCallback('🔊 Bot conectado a tu canal de voz');
    } else if (res?.already_connected) {
      if (window.showToastCallback) window.showToastCallback('👍 El bot ya está conectado en tu canal');
    }
    return res;
  });
  const pause = () => apiCall('/pause', 'POST').then((res) => {
    if (res?.summoned) {
      fetchListeners();
      fetchStatus();
      if (window.showToastCallback) window.showToastCallback('🔊 Bot conectado a tu canal de voz');
    }
    return res;
  });
  const skip = () => apiCall('/skip', 'POST');
  const prev = () => apiCall('/prev', 'POST').then((res) => {
    if (res?.rewound) {
      syncProgressDom(0, progressRef.current.duration);
    }
    return res;
  });
  const stop = () => apiCall('/stop', 'POST').then((res) => {
    if (res?.stopped) {
      syncProgressDom(0, 0);
    }
    return res;
  });
  const setVolume = (vol, silent = false) => {
    const clamped = Math.max(0, Math.min(150, Math.round(Number(vol))));
    if (!Number.isFinite(clamped)) return Promise.resolve(null);
    if (!silent) {
      lastLocalVolRef.current = { value: clamped, ts: Date.now() };
      setStatus((prev) => ({ ...prev, volume: clamped }));
    }
    return apiCall('/volume', 'POST', { volume: clamped, silent: Boolean(silent) });
  };
  const seek = (pos) => apiCall('/seek', 'POST', { position: parseInt(pos) }).then((res) => {
    if (res && typeof res.position_ms === 'number') {
      syncProgressDom(res.position_ms, progressRef.current.duration);
    }
    return res;
  });
  const search = async (q) => {
    const key = (q || '').trim().toLowerCase();
    if (!key) return { results: [] };
    const cached = searchCache.get(key);
    if (cached && Date.now() - cached.ts < SEARCH_CACHE_TTL_MS) {
      return cached.data;
    }
    const res = await apiCall(`/search?q=${encodeURIComponent(q)}`);
    if (res && res.results) {
      if (searchCache.size > 120) {
        const firstKey = searchCache.keys().next().value;
        searchCache.delete(firstKey);
      }
      searchCache.set(key, { ts: Date.now(), data: res });
    }
    return res;
  };
  const remove = (index) => apiCall('/remove', 'POST', { index: parseInt(index) });
  const reorder = (from_index, to_index) => apiCall('/reorder', 'POST', { from_index: parseInt(from_index), to_index: parseInt(to_index) });
  const disconnect = () => apiCall('/disconnect', 'POST');
  const toggleShuffle = () => apiCall('/shuffle', 'POST').then(() => fetchStatus());
  const toggleRepeat = () => apiCall('/repeat', 'POST').then(() => fetchStatus());
  const toggleAutoRadio = (enabled = null) => apiCall('/auto_radio', 'POST', { enabled }).then((res) => {
    if (res && typeof res.auto_radio === 'boolean') {
      setStatus((prev) => ({ ...prev, auto_radio: res.auto_radio }));
    }
    return res;
  });
  const saveCurrentToPlaylist = (playlistName = 'Favoritos') => apiCall('/playlists/save_current', 'POST', { playlist_name: playlistName });
  const restoreQueue = () => apiCall('/queue/restore', 'POST').then((res) => {
    if (res?.restored) {
      fetchStatus();
      fetchNowPlaying();
      fetchQueue();
    }
    return res;
  });
  const getProgress = () => progressRef.current;

  return {
    isConnected,
    status,
    nowPlaying,
    queue,
    history,
    activityLog,
    fetchActivity,
    progress,
    getProgress,
    listeners,
    channelName,
    play,
    clearQueue,
    summon,
    pause,
    skip,
    prev,
    stop,
    setVolume,
    seek,
    search,
    remove,
    reorder,
    disconnect,
    toggleShuffle,
    toggleRepeat,
    toggleAutoRadio,
    saveCurrentToPlaylist,
    restoreQueue
  };
}
