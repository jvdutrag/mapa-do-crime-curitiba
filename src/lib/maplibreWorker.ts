import { setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'

/**
 * O MapLibre v6 resolve o worker relativo ao próprio módulo. Com o
 * pre-bundling do Vite o arquivo muda de lugar e o worker não carrega, então
 * apontamos explicitamente para o asset emitido pelo Vite (dev e build).
 */
setWorkerUrl(workerUrl)
