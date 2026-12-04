import './style.css'
import './ui/hud.css'
import './ui/menu.css'
import { Game } from './game/Game'

const container = document.querySelector<HTMLDivElement>('#app')!
const game = new Game(container)

// Import dinámico bajo DEV: en producción se elimina y el módulo no entra en el bundle.
if (import.meta.env.DEV) {
  import('./debug').then(({ installDebug }) => {
    const debug = installDebug(game)
    // `?local=2|3|4`: partida local en pantalla dividida (solo desarrollo; ver debugLocal.ts).
    import('./debugLocal').then(({ installLocalFromQuery }) => installLocalFromQuery(game))
    // `?split=2|3|4`: prototipo de pantalla dividida para medir el coste (ver debugSplit.ts).
    import('./debugSplit').then(({ installSplitPreview }) => installSplitPreview(game, debug))
    // `?arena=<enemigo>&modo=vanilla|inmortal`: el laboratorio de enemigos (ver arena/). `?muestra=` sigue valiendo.
    const params = new URLSearchParams(location.search)
    if (params.has('arena') || params.has('muestra')) {
      import('./arena').then(({ installArenaFromQuery }) => installArenaFromQuery(game, debug, params))
    }
  })
}

// Multijugador: en desarrollo y en los builds con VITE_MULTIPLAYER=1 (el de GitHub Pages lo lleva, ver deploy.yml).
// El lobby (con `?room=CODIGO` en la URL, "Unirse a CODIGO") va en un import dinámico: sin la bandera, el build
// no incluye nada de red.
if (import.meta.env.DEV || import.meta.env.VITE_MULTIPLAYER === '1') {
  import('./ui/lobby').then(({ installLobby }) => installLobby(game))
}
