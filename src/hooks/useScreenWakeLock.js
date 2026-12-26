import { useState, useRef, useEffect, useCallback } from 'react';

export function useScreenWakeLock({ onToast } = {}) {
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  const [deckMode, setDeckMode] = useState(false);
  const lockRef = useRef(null);
  const wantRef = useRef(false);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const acquire = useCallback(async () => {
    if (!supported || lockRef.current) return true;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      lockRef.current = sentinel;
      sentinel.addEventListener('release', () => {
        if (lockRef.current === sentinel) {
          lockRef.current = null;
        }
        if (!wantRef.current) {
          setDeckMode(false);
        }
      });
      return true;
    } catch {
      return false;
    }
  }, [supported]);

  const release = useCallback(async () => {
    const cur = lockRef.current;
    lockRef.current = null;
    if (cur) {
      try {
        await cur.release();
      } catch {
        // ignore
      }
    }
  }, []);

  const toggleDeckMode = useCallback(async () => {
    if (!supported) {
      onToastRef.current?.('Tu navegador no soporta mantener pantalla encendida');
      return;
    }
    if (wantRef.current) {
      wantRef.current = false;
      setDeckMode(false);
      await release();
      onToastRef.current?.('📱 Modo Deck desactivado');
      return;
    }
    const ok = await acquire();
    if (ok) {
      wantRef.current = true;
      setDeckMode(true);
      onToastRef.current?.('📱 Modo Deck activo: pantalla encendida');
    } else {
      wantRef.current = false;
      setDeckMode(false);
      onToastRef.current?.('No se pudo activar Modo Deck (revisa ahorro de batería)');
    }
  }, [acquire, release, supported]);

  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden && wantRef.current && !lockRef.current) {
        acquire().then((ok) => {
          if (!ok) {
            wantRef.current = false;
            setDeckMode(false);
          }
        });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      wantRef.current = false;
      release();
    };
  }, [acquire, release]);

  return { deckMode, supported, toggleDeckMode };
}
