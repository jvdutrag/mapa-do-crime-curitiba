// Extensão `.ts` explícita: também roda no script de normalização (Node).
import type { CrimeCategoryId, RegraNatureza } from "../types/crime.ts";

/**
 * Natureza da Guarda Municipal (SiGesGuarda) → categoria fixa do mapa.
 * O mesmo formato de `mapeamentoSesp.ts`. A comparação ignora maiúsculas,
 * acentos, espaços extras e pontuação final.
 *
 * `"Natureza"` pega todas as subcategorias. `"Natureza › Subcategoria"` pega
 * só essa e vence a regra da natureza inteira. Serve para tirar um pedaço de
 * uma natureza mista (ex.: furto de fiação dentro de "ZELADORIA URBANA").
 *
 * Atendimentos que não são crime (trânsito, apoio, abordagem, ronda) ficam
 * de fora: sem regra, não entram no mapa.
 */
function regras(
  categoria: CrimeCategoryId,
  naturezas: readonly string[],
): RegraNatureza[] {
  return naturezas.map((natureza) => ({ natureza, categoria }));
}

export const MAPEAMENTO_GMC: readonly RegraNatureza[] = [
  ...regras("roubo", ["Roubo", "Arrastão", "Tentativa › Tentativa de roubo"]),
  ...regras("furto", [
    "Furto",
    "Tentativa › Tentativa de furto",
    "ZELADORIA URBANA › Furto Fiação Elétrica",
    "ZELADORIA URBANA › Furto Fiação Semáforos",
    "ZELADORIA URBANA › Furto de Cabos de Telefonia",
    "ZELADORIA URBANA › Furto de Fibra Óptica",
  ]),
  ...regras("golpes", [
    "Estelionato",
    "Extorsão",
    "Apropriação indébita",
    "Calote",
    "Moeda Falsa",
    "Tentativa › Tentativa de extorsão",
    "Falsidade ideológica (Falsa Identidade)",
    "Falsificação de documento Publico",
  ]),
  ...regras("dano", [
    "Dano",
    "Invasão",
    "Tentativa › Tentativa de arrombamento",
    "Tentativa › Tentativa de invasão de domicílio (residência)",
    "Tentativa › Tentativa de invasão de equipamento",
    "Tentativa › Tentativa de invasão transporte coletivo",
  ]),

  ...regras("homicidio", [
    "Homicídio",
    "Tentativa de homicídio",
    "Tentativa › Tentativa de homicídio",
  ]),
  ...regras("agressao", [
    "Lesão Corporal",
    "Agressão física/verbal",
    "Vias de Fato",
    "Rixa",
    "Tentativa › Tentativa de agressão",
  ]),
  ...regras("ameaca", [
    "Ameaça",
    "Perseguição (stalking)",
    "Sequestro e cárcere privado",
    "Constrangimento ilegal",
    "Tentativa › Tentativa de sequestro",
  ]),
  ...regras("violencia_domestica", [
    "Violação de Medida Protetiva Lei Maria da Penha",
    "Agressão física/verbal › Violência doméstica contra mulher",
    "Agressão física/verbal › Violência Psicológica contra Mulher",
    "Agressão física/verbal › Violência doméstica contra criança",
    "Agressão física/verbal › Violência doméstica contra idoso",
  ]),
  ...regras("crimes_sexuais", [
    "Estupro",
    "Tentativa › Tentativa de estupro",
    "Importunação sexual",
    "Posse sexual mediante fraude",
    "Atos obscenos/libidinosos",
    "Importunação ofensiva ao pudor",
    "Escrito ou objeto obsceno (panfletos pornográficos)",
    "Panfletagem Pornográfica",
  ]),
  ...regras("vulneraveis", [
    "Abuso de incapazes",
    "Abandono de incapaz",
    "Maus tratos à pessoas",
    "Aliciamento de menor",
    "Exploração de menores",
    "Corrupção de menores",
    "Fornecimento de bebida alcoólica à menores",
    "Venda proibida de produtos específicos à menores",
  ]),
  ...regras("discriminacao", [
    "Injúria",
    "Calúnia",
    "Difamação",
    "Discriminação",
    "Racismo",
    "Homofobia",
  ]),

  ...regras("armas", [
    "Disparo de arma",
    "Porte Ilegal",
    "Roubo, furto, extravio, recuperação, apreensão de armas de fogo.",
    "Porte de artefato explosivo",
    "Manipulação de Explosivo",
    "Denúncia de bomba",
  ]),
  ...regras("drogas", ["Substância Ilícita"]),
  ...regras("sossego", [
    "Perturbação do sossego",
    "Crime ambiental › Perturbação de Sossego",
    "Crime ambiental › Som abusivo (Poluição Sonora)",
  ]),
  // "Desinteligência": discussão ou briga entre partes, sem lesão registrada.
  ...regras("desentendimento", ["Desinteligência"]),
  // "Crime ambiental" inclui queimadas, maus-tratos a animais, pesca, poluição e corte de árvores.
  ...regras("ambiental", [
    "Crime ambiental",
    "Queima a céu aberto",
    "Pesca em local proibido",
    "Poluição visual/ambiental",
    "Corte Irregular de Árvore",
  ]),
  ...regras("outros", [
    "Embriaguez",
    "Desacato",
    "Desobediência",
    "Resistência",
    "Obstrução da Atividade Policial",
    "Violência arbitrária",
    "Prevaricação",
    "Tentativa de suborno",
    "Contrabando ou descaminho",
    "Extravio, sonegação ou inutilização de livro ou doc.",
    "Receptação",
    "Omissão de socorro",
    "Violação de sepultura/túmulo",
    "Impedimento ou perturbação de cerimônia funerária",
    "Descumprimento lei 15799/2021 COVID-19",
  ]),
];
