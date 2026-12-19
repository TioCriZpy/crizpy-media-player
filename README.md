<div align="center">
  <img src="public/crizpy-icon-512.png" alt="CriZpy Media Player Logo" width="140" />
  <h1>🎵 CriZpy Media Player</h1>
  <p><strong>Reproductor Web estilo Windows Media Player XP (Frutiger Aero)</strong> para controlar en tiempo real el bot de música <a href="https://github.com/TioCriZpy/radio-crizpy-bot">Radio CriZpy</a> en Discord.</p>
</div>

---

## 📸 Capturas

### Reproductor Clásico (Windows XP Luna)
![CriZpy Media Player - Tema Clásico](docs/screenshots/player-classic.png)

<details>
  <summary>Ver más capturas (Tema Oscuro y Login Windows XP)</summary>

  #### Tema Oscuro
  ![CriZpy Media Player - Tema Oscuro](docs/screenshots/player-dark.png)

  #### Inicio de sesión estilo Windows XP
  ![CriZpy Media Player - Login XP](docs/screenshots/login-xp.png)

</details>

---

## ✨ Características

- **Estética Windows XP Luna / WMP 9–10:**
  - Pantalla de inicio de sesión estilo **Windows XP**, barra de título azul clásica, modales nativos XP y tema **Clásico / Oscuro** con persistencia en `localStorage`.
  - **Modo Mini-Player** compacto desde la barra de título o el menú superior.
  - Diseño **Responsive** para móvil con pestañas dedicadas (`Buscar / Playlists` y `Cola`).
- **Visualizador Canvas 2D + Controles Multimedia:**
  - Múltiples visualizadores animados en HTML5 Canvas (`Túnel Hipnótico`, `Barras`, `Carátula`, etc.) con ahorro automático de CPU/GPU cuando la pestaña está en segundo plano.
  - Integración con `navigator.mediaSession` y audio silencioso (`public/silence.wav`) para usar las teclas multimedia físicas del teclado / controles del teléfono.
  - Instalable como **PWA** (`manifest.json` + Service Worker `sw.js`).
- **Gestión Completa de Música y Playlists:**
  - Búsqueda instantánea con debounce (`420ms`) y caché en memoria.
  - Cola interactiva con drag/reordenamiento, **Sonar siguiente** (`play_next`), **Limpiar cola** y **Guardar cola como Playlist**.
  - Importación directa de **Playlists y Mixes de YouTube**, renombrado, carga normal o mezclada (`shuffle`).
  - Historial de 7 días y ventana **Archivo** con registro de movimientos de las últimas **48 horas** filtrable por origen (`Web`, `Discord`, `Automático`).
- **Comandos de Voz y Wake Word (`"Ok CriZpy"`):**
  - Activación manos libres en el navegador mediante modelo personalizado ONNX (`ok_crizpy.onnx` sobre `onnxruntime-web` + `ResilientWakeWordEngine`), sin carga para el servidor.
  - Botón **`🎙️`** (atajo **`M`**) con detección de actividad de voz (VAD), ducking automático de volumen y transcripción/intención en tiempo real.
- **Sincronización WebSocket y Seguridad Discord:**
  - Login vía **Discord OAuth2** con validación automática de servidor compartido con Radio CriZpy, whitelist y sesión persistente en cookie `HttpOnly`.
  - Toasts en vivo cuando alguien usa los botones del bot directamente desde Discord.

---

## 🛠️ Stack Tecnológico

- **Frontend:** React 19, Vite 8, CSS3 (variables de tema XP Luna / Dark)
- **Voz en Navegador:** WebAudio API, MediaRecorder, `onnxruntime-web` (`ok_crizpy.onnx`)
- **Tiempo Real:** WebSockets nativos + Fetch API
- **Backend compatible:** [`radio-crizpy-bot`](https://github.com/TioCriZpy/radio-crizpy-bot) (Red-DiscordBot + FastAPI + Lavalink)

---

## 📄 Licencia

Distribuido bajo licencia **MIT**. Consulta [LICENSE](LICENSE) para más información.
