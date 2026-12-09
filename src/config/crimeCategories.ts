// Extensão `.ts` explícita: este arquivo também é importado pelo script de
// normalização (Node, com type stripping), que classifica as ocorrências no build.
import type {
  CrimeCategoryConfig,
  CrimeCategoryGroup,
  CrimeCategoryId,
} from "../types/crime.ts";

/**
 * Categorias fixas da interface: rótulo, grupo e cor.
 *
 * A tradução natureza → categoria não mora aqui. Cada fonte tem a sua tabela,
 * no mesmo formato: `lib/mapeamentoGmc.ts` e `lib/mapeamentoSesp.ts`.
 *
 * Paleta: matizes bem separados, legíveis nos dois basemaps.
 */
export const CRIME_CATEGORIES: readonly CrimeCategoryConfig[] = [
  // ---- Contra o patrimônio ----
  {
    id: "roubo",
    group: "patrimonio",
    label: "Roubo",
    color: "#E5484D",
  },
  {
    id: "furto",
    group: "patrimonio",
    label: "Furto",
    color: "#F5A524",
  },
  {
    id: "golpes",
    group: "patrimonio",
    label: "Estelionato e extorsão",
    color: "#B08968",
    // Quase tudo é estelionato da SESP, a natureza mais registrada da cidade.
    // Em golpe à distância, o bairro do BOU tende a ser onde a vítima estava,
    // não onde o golpe aconteceu. Desligado para não dominar a cor do mapa.
    offByDefault: true,
    note: "Local pode ser a residência da vítima, escondido por padrão",
  },
  {
    id: "dano",
    group: "patrimonio",
    label: "Dano e invasão",
    color: "#F07A2E",
  },

  // ---- Contra a pessoa ----
  {
    id: "homicidio",
    group: "pessoa",
    label: "Homicídio e tentativa",
    color: "#9D5CE6",
  },
  {
    id: "agressao",
    group: "pessoa",
    label: "Agressão e lesão corporal",
    color: "#E5578F",
  },
  {
    id: "ameaca",
    group: "pessoa",
    label: "Ameaça e sequestro",
    color: "#3E8CFF",
  },
  {
    id: "violencia_domestica",
    group: "pessoa",
    label: "Violência doméstica",
    color: "#14B8A6",
  },
  {
    id: "crimes_sexuais",
    group: "pessoa",
    label: "Crimes sexuais",
    color: "#C2298A",
  },
  {
    id: "vulneraveis",
    group: "pessoa",
    label: "Contra menores e vulneráveis",
    color: "#5B6CF0",
  },
  {
    id: "discriminacao",
    group: "pessoa",
    label: "Discriminação e injúria",
    color: "#E3C016",
  },

  // ---- Segurança e ordem pública ----
  {
    id: "armas",
    group: "ordem",
    label: "Armas e explosivos",
    color: "#2EC4E6",
  },
  { id: "drogas", group: "ordem", label: "Drogas", color: "#84B83A" },
  {
    id: "sossego",
    group: "ordem",
    label: "Perturbação do sossego",
    color: "#7A8CA8",
  },
  {
    id: "desentendimento",
    group: "ordem",
    label: "Desentendimentos",
    color: "#C4607A",
  },
  {
    id: "ambiental",
    group: "ordem",
    label: "Crimes ambientais",
    color: "#2F855A",
  },
  {
    id: "outros",
    group: "ordem",
    label: "Outros crimes",
    color: "#8B93A1",
  },
] as const;

export const CATEGORY_GROUPS: { id: CrimeCategoryGroup; label: string }[] = [
  { id: "patrimonio", label: "Contra o patrimônio" },
  { id: "pessoa", label: "Contra a pessoa" },
  { id: "ordem", label: "Segurança e ordem pública" },
];

export const CATEGORY_IDS: CrimeCategoryId[] = CRIME_CATEGORIES.map(
  (c) => c.id,
);

/** Categorias ligadas ao abrir o app (todas menos as `offByDefault`). */
export const DEFAULT_CATEGORY_IDS: CrimeCategoryId[] = CRIME_CATEGORIES.filter(
  (c) => !c.offByDefault,
).map((c) => c.id);

export const CATEGORY_BY_ID: Record<CrimeCategoryId, CrimeCategoryConfig> =
  Object.fromEntries(CRIME_CATEGORIES.map((c) => [c.id, c])) as Record<
    CrimeCategoryId,
    CrimeCategoryConfig
  >;
