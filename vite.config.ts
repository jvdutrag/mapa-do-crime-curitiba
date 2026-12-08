import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/**
 * Pede `resumo.json` no próprio HTML, em paralelo com o JS: quando o React
 * chama `loadSummary`, o arquivo já está chegando (ou chegou). A URL leva o
 * mesmo hash (`?v=`) de `dataUrl`, lido de src/data/arquivos.json.
 * `crossorigin` precisa bater com o modo do `fetch` (cors, mesma origem),
 * senão o navegador baixa duas vezes.
 *
 * As geometrias não entram: quem as busca é o worker do MapLibre, que não
 * aproveita o preload do documento.
 */
function preloadResumo(): Plugin {
  let base = "/";
  return {
    name: "mapa-do-crime:preload-resumo",
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml() {
      const versoes = JSON.parse(
        readFileSync(new URL("./src/data/arquivos.json", import.meta.url), "utf8"),
      ) as Record<string, unknown>;
      return [
        {
          tag: "link",
          attrs: {
            rel: "preload",
            href: `${base}data/resumo.json?v=${versoes["resumo.json"]}`,
            as: "fetch",
            crossorigin: "anonymous",
          },
          injectTo: "head-prepend",
        },
      ];
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), preloadResumo()],
  build: {
    rolldownOptions: {
      output: {
        // Bibliotecas em chunks próprios: mudam pouco, então um deploy do app
        // não obriga quem volta ao site a baixar o MapLibre de novo.
        codeSplitting: {
          groups: [
            { name: "maplibre", test: /node_modules[\\/]maplibre-gl/ },
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
    // O MapLibre sozinho passa de 500 kB minificado; não há o que dividir nele.
    chunkSizeWarningLimit: 1100,
  },
});
