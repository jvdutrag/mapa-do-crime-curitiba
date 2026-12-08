/**
 * Importa a base da Guarda Municipal (CSV do SiGesGuarda) para a base
 * acumulada e regera os arquivos do app, já com a localização resolvida.
 * A CAPE/SESP entra por outro script (`importar-sesp.ts`).
 *
 * Uso:
 *   npm run importar-gmc -- caminho/para/base.csv [--saida public/data] [--ippuc data/ippuc]
 *   npm run importar-gmc -- caminho/para/base.csv --substituir
 *
 * A base não tem coordenadas, só logradouro + bairro. Cada ocorrência é
 * ligada a um TRECHO = (via do IPPUC × bairro), ou seja, a parte da rua que
 * fica dentro do bairro informado. Os shapefiles do IPPUC são baixados para
 * --ippuc na primeira execução.
 *
 * Atualização: a prefeitura manda o CSV inteiro de novo (o de 01/01/2027 traz
 * o histórico de 01/12/2026 mais dezembro). O arquivo --completo é a base
 * acumulada. Ficha já vista conserva id e trecho; só a ficha nova é casada.
 * Ocorrência que sumir do CSV permanece. As que estavam sem trecho são
 * tentadas de novo, para um apelido novo valer sem desfazer casamento feito.
 * --substituir descarta as fichas da Guarda e normaliza o CSV do zero. As
 * fichas de outra fonte (SESP) ficam na base, nos dois casos.
 *
 * Saídas:
 *   --saida (public/data)  arquivos do app: resumo, geometria e detalhes por
 *                          bairro, só com naturezas exibidas (ver scripts/lib/dadosApp.ts)
 *   --manifesto            hashes dos arquivos do app (src/data/arquivos.json)
 *   --completo             base acumulada (data/ocorrencias-normalizadas.json,
 *                          fora do git). A publicação seguinte acrescenta fichas
 *                          aqui; não apague este arquivo entre atualizações.
 *   --relatorio            logradouros/bairros que não casaram, para revisão
 *                          (ajuste os aliases em scripts/lib/nomes.ts), e
 *                          naturezas fora do mapa
 *
 * Cada ficha sai com fonte "gm". A natureza vira categoria em
 * src/lib/mapeamentoGmc.ts (a SESP usa src/lib/mapeamentoSesp.ts).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { parseArgs } from "node:util";
import {
  descreverFontes,
  ehSesp,
  gravarBaseAcumulada,
  horaInformada,
  impressaoLinha,
  lerBaseAcumulada,
  VERSAO_BASE,
  type AtualizacaoGmc,
  type BaseAcumulada,
  type RegistroAcumulado,
} from "./lib/baseAcumulada.ts";
import { readCsv, type CsvRow } from "./lib/csv.ts";
import {
  aliasKey,
  bairroKey,
  coreKey,
  fullKey,
  isPlaceName,
  looseKey,
  looseTokens,
  similarNames,
  slug,
} from "./lib/nomes.ts";
import { carregarVias, gerarDadosDoApp, segmentKey } from "./lib/vias.ts";

type Motivo =
  | "sem-logradouro"
  | "bairro-desconhecido"
  | "rua-fora-do-bairro"
  | "logradouro-nao-encontrado"
  | "somente-bairro";
type Metodo =
  | "apelido"
  | "nome-atual"
  | "nucleo-atual"
  | "nome-antigo"
  | "nucleo-antigo"
  | "fonetico"
  | "bairro-vizinho"
  | "aproximado";
/** `segBairro`: bairro do trecho; difere do bairro da ocorrência quando a rua está num bairro vizinho. */
type Resolucao =
  | { codvia: string; segBairro: string; ambigua: boolean; metodo: Metodo }
  | { motivo: Motivo };

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    saida: { type: "string", default: "public/data" },
    ippuc: { type: "string", default: "data/ippuc" },
    relatorio: { type: "string", default: "data/relatorio-gmc.json" },
    apelidos: { type: "string", default: "scripts/aliases-logradouros.json" },
    manifesto: { type: "string", default: "src/data/arquivos.json" },
    completo: { type: "string", default: "data/ocorrencias-normalizadas.json" },
    publicado: { type: "string" },
    substituir: { type: "boolean", default: false },
    semSobreposicao: { type: "boolean", default: false },
  },
});

const csvPath = positionals[0];
if (!csvPath) {
  console.error(
    "Uso: npm run importar-gmc -- caminho/para/base.csv [--publicado AAAA-MM-DD] [--substituir] [--sem-sobreposicao]",
  );
  process.exit(1);
}

const arquivoFonte = basename(csvPath);
if (values.publicado && !/^\d{4}-\d{2}-\d{2}$/.test(values.publicado)) {
  console.error("--publicado precisa ser AAAA-MM-DD, por exemplo 2027-01-01.");
  process.exit(1);
}
const publicadoEm =
  values.publicado ?? arquivoFonte.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
if (!publicadoEm) {
  console.warn(
    "Nome do arquivo sem data AAAA-MM-DD. Passe --publicado 2027-01-01 para registrar a publicação.",
  );
}

// ---------------------------------------------------------------------------
// IPPUC: índices de vias, trechos e bairros (scripts/lib/vias.ts)

const vias = await carregarVias(values.ippuc, values.apelidos);
const {
  bairroByKey,
  chaveBairro,
  segmentLength,
  index,
  streetsByBairro,
  looseNamesByStreet,
  neighbors,
  aliases,
  trechosConfirmados,
  somenteBairro,
  ippucName,
} = vias;

/**
 * Entre as vias candidatas, a que tem trecho num dos bairros dados. Se houver
 * mais de uma via, fica com o trecho mais longo e marca como ambígua.
 */
function pick(
  candidates: Iterable<string> | undefined,
  bairroKeys: Iterable<string>,
) {
  if (!candidates) return null;
  const found: { codvia: string; segBairro: string; length: number }[] = [];
  for (const bk of bairroKeys)
    for (const codvia of candidates) {
      const length = segmentLength.get(segmentKey(codvia, bk));
      if (length !== undefined) found.push({ codvia, segBairro: bk, length });
    }
  if (!found.length) return null;
  found.sort((a, b) => b.length - a.length);
  return {
    codvia: found[0].codvia,
    segBairro: found[0].segBairro,
    ambigua: new Set(found.map((f) => f.codvia)).size > 1,
  };
}

/** Comparação aproximada entre as vias do bairro. Só aceita se exatamente uma via servir. */
function pickApproximate(logradouro: string, bk: string) {
  if (isPlaceName(logradouro)) return null;
  const tokens = looseTokens(logradouro);
  if (!tokens.length) return null;
  const matches = [...(streetsByBairro.get(bk) ?? [])].filter((codvia) =>
    (looseNamesByStreet.get(codvia) ?? []).some((name) =>
      similarNames(tokens, name),
    ),
  );
  return matches.length === 1
    ? { codvia: matches[0], segBairro: bk, ambigua: false }
    : null;
}

const resolveCache = new Map<string, Resolucao>();
function resolve(logradouro: string, bk: string): Resolucao {
  const cacheKey = `${logradouro}|${bk}`;
  const cached = resolveCache.get(cacheKey);
  if (cached) return cached;
  const result = resolveUncached(logradouro, bk);
  resolveCache.set(cacheKey, result);
  return result;
}

/**
 * Etapas, da mais para a menos confiável. A primeira que achar vence.
 *  1. apelido: tabela manual (no bairro ou num vizinho)
 *  2. nome exato no bairro: nome atual > núcleo do atual > nome antigo > núcleo do antigo
 *  3. fonetico: núcleo em grafia fonética, no bairro ("Antonello" ≈ "Antonelo")
 *  4. bairro-vizinho: nome atual/núcleo/fonético nos bairros vizinhos (endereços na divisa)
 *  5. aproximado: uma única via do bairro com nome parecido ("João H Hoffmann"); não vale para locais (ciclovia, condomínio...)
 */
function resolveUncached(logradouro: string, bk: string): Resolucao {
  if (!logradouro) return { motivo: "sem-logradouro" };
  const nameKey = aliasKey(logradouro);
  const key = `${nameKey}@${bk}`;
  const confirmado = trechosConfirmados.get(key);
  if (confirmado) return { ...confirmado, metodo: "apelido", ambigua: false };
  if (!bairroByKey.has(bk)) return { motivo: "bairro-desconhecido" };
  const around = [...(neighbors.get(bk) ?? [])];

  if (somenteBairro.has(key)) return { motivo: "somente-bairro" };
  const alias = aliases.get(key) ?? aliases.get(nameKey);
  if (alias) {
    const hit = pick(alias, [bk]) ?? pick(alias, around);
    return hit
      ? { ...hit, metodo: "apelido" }
      : { motivo: "rua-fora-do-bairro" };
  }

  const fk = fullKey(logradouro);
  const ck = coreKey(logradouro);
  const lk = looseKey(logradouro);
  const exact = [
    ["nome-atual", index.fullAtual.get(fk)],
    ["nucleo-atual", ck ? index.coreAtual.get(ck) : undefined],
    ["nome-antigo", index.fullAntigo.get(fk)],
    ["nucleo-antigo", ck ? index.coreAntigo.get(ck) : undefined],
    ["fonetico", lk ? index.looseAtual.get(lk) : undefined],
  ] as const;

  for (const [metodo, candidates] of exact) {
    const hit = pick(candidates, [bk]);
    if (hit) return { ...hit, metodo };
  }
  // Nos vizinhos, só nomes atuais: nomes antigos geram falsos positivos.
  for (const [metodo, candidates] of exact) {
    if (metodo === "nome-antigo" || metodo === "nucleo-antigo") continue;
    const hit = pick(candidates, around);
    if (hit) return { ...hit, metodo: "bairro-vizinho" };
  }
  const approx = pickApproximate(logradouro, bk);
  if (approx) return { ...approx, metodo: "aproximado" };

  const existsElsewhere = exact.some(([, candidates]) => candidates?.size);
  return {
    motivo: existsElsewhere
      ? "rua-fora-do-bairro"
      : "logradouro-nao-encontrado",
  };
}

// ---------------------------------------------------------------------------
// CSV → ocorrências

const { rows, encoding, delimiter } = readCsv(csvPath);
const delimiterName = delimiter === "\t" ? "tab" : `"${delimiter}"`;
console.log(
  `${rows.length} linhas lidas de ${csvPath} (${encoding}, separador ${delimiterName})`,
);

const REQUIRED = [
  "ATENDIMENTO_BAIRRO_NOME",
  "LOGRADOURO_NOME",
  "NATUREZA1_DESCRICAO",
  "OCORRENCIA_DATA",
];
const missing = REQUIRED.filter((c) => rows.length && !(c in rows[0]));
if (missing.length) {
  console.error(`Colunas obrigatórias ausentes: ${missing.join(", ")}`);
  process.exit(1);
}

// Duplicatas na fonte. Só descarta quando há alta confiança de que é o MESMO
// registro: todas as colunas iguais, exceto os identificadores de registro
// (código da ocorrência e protocolo 156), que às vezes diferem para o mesmo
// fato. Se a hora for 00:00:00 ou vazia (provável hora não informada), dois
// fatos distintos podem coincidir, então aí exige a linha 100% idêntica.
const ID_COLUMNS = new Set(["OCORRENCIA_CODIGO", "NUMERO_PROTOCOLO_156"]);
const unicos = new Map<
  string,
  { row: CsvRow; line: number; removidas: string[] }
>();
for (const [i, row] of rows.entries()) {
  const line = i + 2; // linha 1 = cabeçalho
  const comHora = horaInformada(row.OCORRENCIA_HORA);
  const key = JSON.stringify(
    Object.entries(row).filter(([col]) => !(comHora && ID_COLUMNS.has(col))),
  );
  const kept = unicos.get(key);
  if (!kept) {
    unicos.set(key, { row, line, removidas: [] });
  } else if (!kept.row.OCORRENCIA_CODIGO && row.OCORRENCIA_CODIGO) {
    // Prefere manter o registro que tem código de ocorrência.
    kept.removidas.push(rowLabel(kept.row, kept.line));
    Object.assign(kept, { row, line });
  } else {
    kept.removidas.push(rowLabel(row, line));
  }
}
const gruposDuplicados = [...unicos.values()].filter((u) => u.removidas.length);
const duplicatasRemovidas = gruposDuplicados.reduce(
  (n, u) => n + u.removidas.length,
  0,
);

function rowLabel(row: CsvRow, line: number): string {
  return `linha ${line}${row.OCORRENCIA_CODIGO ? ` (${row.OCORRENCIA_CODIGO})` : ""}`;
}

const descartes = {
  duplicatas: duplicatasRemovidas,
  defesaCivil: 0,
  semNatureza: 0,
  dataInvalida: 0,
};
const naoCasados = new Map<
  string,
  { logradouro: string; bairro: string; motivo: Motivo; registros: number }
>();
const ambiguos = new Map<string, number>();
const porMetodo: Partial<Record<Metodo, number>> = {};
/** Casamentos menos seguros, para auditoria no relatório. */
const AUDITAR: Metodo[] = [
  "fonetico",
  "bairro-vizinho",
  "aproximado",
  "apelido",
];
const auditoria = new Map<
  string,
  {
    logradouro: string;
    bairro: string;
    metodo: Metodo;
    via: string;
    bairroDaVia: string;
    registros: number;
  }
>();
const usedIds = new Set<string>();
/** Linhas distintas que compartilham OCORRENCIA_CODIGO (são mantidas, com sufixo no id). */
let codigosRepetidos = 0;

let baseAnterior: BaseAcumulada | null = null;
try {
  baseAnterior = lerBaseAcumulada(values.completo);
} catch (erro) {
  // Com --substituir, uma base antiga (sem impressão) não tem SESP a preservar.
  if (!values.substituir) {
    console.error(erro instanceof Error ? erro.message : erro);
    process.exit(1);
  }
  console.warn(
    `${values.completo} é de um formato antigo e será regravada do zero (--substituir).`,
  );
}
/** Fichas de outras fontes (SESP): nunca entram no casamento e ficam na base, mesmo com --substituir. */
const outrasFontes: RegistroAcumulado[] = (baseAnterior?.registros ?? []).filter(
  ehSesp,
);
/** Fichas da Guarda já na base. --substituir descarta só estas. */
const anteriores: RegistroAcumulado[] = values.substituir
  ? []
  : (baseAnterior?.registros ?? []).filter((r) => !ehSesp(r));
const fpsAnteriores = new Set<string>();
for (const registro of anteriores) {
  fpsAnteriores.add(registro.fp);
  usedIds.add(registro.id);
}
if (baseAnterior) {
  console.log(
    `Base acumulada: ${anteriores.length} fichas da Guarda${values.substituir ? " (descartadas: --substituir)" : ""} e ${outrasFontes.length} de outras fontes, mantidas (${values.completo})`,
  );
}

const novas: RegistroAcumulado[] = [];
const vistasNestaCarga = new Set<string>();
let jaConhecidas = 0;
let repetidasNaImpressao = 0;

for (const { row, line } of unicos.values()) {
  const fp = impressaoLinha(row);
  if (fpsAnteriores.has(fp)) {
    jaConhecidas++;
    vistasNestaCarga.add(fp);
    continue;
  }
  // Segunda linha desta carga com a mesma ficha (difere só em coluna que a
  // impressão ignora). A primeira fica.
  if (vistasNestaCarga.has(fp)) {
    repetidasNaImpressao++;
    continue;
  }
  const criada = processRow(row, line);
  if (!criada) continue;
  novas.push({ ...criada, fp });
  vistasNestaCarga.add(fp);
}

if (anteriores.length > 0 && jaConhecidas === 0 && !values.semSobreposicao) {
  console.error(
    `Nenhuma ficha de ${arquivoFonte} coincide com a base acumulada (${anteriores.length} registros). Nada foi gravado.`,
  );
  console.error(
    `Se este CSV é a publicação completa e a Guarda na base deve passar a ser ele: npm run importar-gmc -- ${csvPath} --substituir`,
  );
  console.error(
    `Se ele traz só fichas novas, sem o histórico: npm run importar-gmc -- ${csvPath} --sem-sobreposicao`,
  );
  process.exit(1);
}

/** Fichas antigas sem trecho: tenta de novo. Casamento já feito não é reaberto. */
const recasamentos: {
  id: string;
  logradouro: string;
  bairro: string;
  metodo: Metodo;
  via: string;
  bairroDaVia: string;
}[] = [];
for (const registro of anteriores) {
  if (registro.segmentId) continue;
  const res = resolve(
    registro.logradouro || "",
    chaveBairro(registro.bairroId, registro.bairro || ""),
  );
  if (!("codvia" in res)) continue;
  registro.segmentId = segmentKey(res.codvia, res.segBairro);
  recasamentos.push({
    id: registro.id,
    logradouro: registro.logradouro,
    bairro: registro.bairro,
    metodo: res.metodo,
    via: `${ippucName.get(res.codvia) ?? res.codvia} (${res.codvia})`,
    bairroDaVia: bairroByKey.get(res.segBairro)?.nome ?? res.segBairro,
  });
}

let ausentesNaFonte = 0;
for (const fp of fpsAnteriores) if (!vistasNestaCarga.has(fp)) ausentesNaFonte++;
if (ausentesNaFonte > 0) {
  console.warn(
    `${ausentesNaFonte} fichas da base não vieram neste arquivo e foram mantidas. Se a prefeitura corrigiu o histórico e a base deve ficar igual ao CSV, rode com --substituir.`,
  );
}

const ocorrencias: RegistroAcumulado[] = [...anteriores, ...novas, ...outrasFontes];
const daGuarda = anteriores.length + novas.length;

function processRow(row: CsvRow, line: number) {
  if (isTrue(row.NATUREZA1_DEFESA_CIVIL)) return void descartes.defesaCivil++;
  const natureza = row.NATUREZA1_DESCRICAO;
  if (!natureza) return void descartes.semNatureza++;
  const occurredAt = parseDateTime(row.OCORRENCIA_DATA, row.OCORRENCIA_HORA);
  if (!occurredAt) return void descartes.dataInvalida++;

  const bairroOriginal = row.ATENDIMENTO_BAIRRO_NOME;
  const bk = bairroKey(bairroOriginal);
  const bairro = bairroByKey.get(bk);
  const logradouro = row.LOGRADOURO_NOME;
  const res = resolve(logradouro, bk);

  let segmentId: string | null = null;
  if ("codvia" in res) {
    segmentId = segmentKey(res.codvia, res.segBairro);
    porMetodo[res.metodo] = (porMetodo[res.metodo] ?? 0) + 1;
    if (AUDITAR.includes(res.metodo)) {
      const key = `${logradouro}|${bairroOriginal}`;
      const entry = auditoria.get(key) ?? {
        logradouro,
        bairro: bairroOriginal,
        metodo: res.metodo,
        via: `${ippucName.get(res.codvia)} (${res.codvia})`,
        bairroDaVia: bairroByKey.get(res.segBairro)?.nome ?? res.segBairro,
        registros: 0,
      };
      entry.registros++;
      auditoria.set(key, entry);
    }
    if (res.ambigua)
      ambiguos.set(
        `${logradouro} | ${bairroOriginal}`,
        (ambiguos.get(`${logradouro} | ${bairroOriginal}`) ?? 0) + 1,
      );
  } else {
    const key = `${logradouro}|${bairroOriginal}`;
    const entry = naoCasados.get(key) ?? {
      logradouro,
      bairro: bairroOriginal,
      motivo: res.motivo,
      registros: 0,
    };
    entry.registros++;
    naoCasados.set(key, entry);
  }

  return omitEmpty({
    id: uniqueId(row, line),
    natureza,
    subcategoria: row.SUBCATEGORIA1_DESCRICAO,
    occurredAt,
    bairroId: bairro ? slug(bairro.key) : null,
    bairro: bairro?.nome ?? bairroOriginal,
    logradouro,
    segmentId,
    flagrante: isTrue(row.FLAG_FLAGRANTE),
    equipamentoUrbano: row.EQUIPAMENTO_URBANO_NOME,
    origemChamado: row.ORIGEM_CHAMADO_DESCRICAO,
    fonte: "gm" as const,
  });
}

function uniqueId(row: CsvRow, line: number): string {
  const base =
    row.OCORRENCIA_CODIGO ||
    (row.NUMERO_PROTOCOLO_156
      ? `156-${row.NUMERO_PROTOCOLO_156}`
      : `linha-${line}`);
  let id = base;
  for (let n = 2; usedIds.has(id); n++) id = `${base}-${n}`;
  if (id !== base) codigosRepetidos++;
  usedIds.add(id);
  return id;
}

// ---------------------------------------------------------------------------
// Saída

const geradoEm = new Date().toISOString();
const atualizacao: AtualizacaoGmc = {
  fonte: "gm",
  arquivo: arquivoFonte,
  publicadoEm,
  importadoEm: geradoEm,
  substituir: values.substituir,
  linhasLidas: rows.length,
  jaConhecidas,
  novas: novas.length,
  repetidasNaImpressao,
  recasadas: recasamentos.length,
  ausentesNaFonte,
};
const atualizacoes = [...(baseAnterior?.atualizacoes ?? []), atualizacao];
const meta: Pick<BaseAcumulada, "versao" | "geradoEm" | "fonte"> = {
  versao: VERSAO_BASE,
  geradoEm,
  fonte: descreverFontes(atualizacoes),
};
gravarBaseAcumulada(values.completo, {
  ...meta,
  atualizacoes,
  registros: ocorrencias,
});
const app = gerarDadosDoApp({
  vias,
  ocorrencias,
  saida: values.saida,
  manifesto: values.manifesto,
  geradoEm,
  fonte: meta.fonte,
});

// Contagens da Guarda: a SESP não tem rua e não passa pelo casamento.
const semTrecho = ocorrencias.filter((o) => !ehSesp(o) && !o.segmentId).length;
const porMotivo: Record<string, number> = {};
for (const n of naoCasados.values())
  porMotivo[n.motivo] = (porMotivo[n.motivo] ?? 0) + n.registros;

const relatorio = {
  ...meta,
  atualizacao,
  escopoRevisao:
    "naoCasados, casamentosParaRevisar, duplicatas, ambiguos, casamentosNovosPorMetodo e semTrechoNovoPorMotivo cobrem só as fichas novas desta carga. O histórico já casado não é reaberto.",
  linhasLidas: rows.length,
  descartados: descartes,
  jaConhecidas,
  novas: novas.length,
  repetidasNaImpressao,
  recasadas: recasamentos.length,
  ausentesNaFonte,
  ocorrencias: daGuarda,
  outrasFontes: outrasFontes.length,
  comTrecho: daGuarda - semTrecho,
  casamentosNovosPorMetodo: porMetodo,
  semTrecho,
  semTrechoNovoPorMotivo: porMotivo,
  codigosRepetidos,
  trechos: app.trechos,
  app: {
    exibidas: app.exibidas,
    exibidasSemTrecho: app.exibidasSemTrecho,
    ocultas: app.ocultas,
    trechosNoMapa: app.trechosNoMapa,
    porCategoria: app.porCategoria,
    naturezasForaDoMapa: Object.fromEntries(app.naturezasForaDoMapa),
    bytes: app.bytes,
  },
  revisadosSomenteBairro: [...naoCasados.values()]
    .filter((n) => n.motivo === "somente-bairro")
    .map((n) => ({
      ...n,
      observacao: somenteBairro.get(
        `${aliasKey(n.logradouro)}@${bairroKey(n.bairro)}`,
      ),
    })),
  naoCasados: [...naoCasados.values()]
    .filter((n) => n.motivo !== "somente-bairro")
    .sort((a, b) => b.registros - a.registros),
  casamentosParaRevisar: [...auditoria.values()].sort(
    (a, b) => a.metodo.localeCompare(b.metodo) || b.registros - a.registros,
  ),
  duplicatas: gruposDuplicados.map((u) => ({
    mantida: rowLabel(u.row, u.line),
    removidas: u.removidas,
  })),
  ambiguos: [...ambiguos]
    .sort((a, b) => b[1] - a[1])
    .map(([chave, registros]) => ({ chave, registros })),
  recasamentos,
};
mkdirSync(dirname(values.relatorio), { recursive: true });
writeJson(values.relatorio, relatorio, 2);

const pct = (n: number) =>
  daGuarda ? ((100 * n) / daGuarda).toFixed(1) : "0.0";
console.log(`
Esta carga:  ${rows.length} linhas, ${jaConhecidas} já na base, ${novas.length} novas, ${recasamentos.length} recasadas (estavam sem trecho), ${ausentesNaFonte} ausentes no arquivo e mantidas
Descartadas: ${descartes.duplicatas} duplicatas em ${gruposDuplicados.length} grupos, ${repetidasNaImpressao} com a mesma ficha, ${descartes.defesaCivil} defesa civil, ${descartes.semNatureza} sem natureza, ${descartes.dataInvalida} data inválida
Casamentos novos: ${JSON.stringify(porMetodo)}  ·  sem trecho nesta carga: ${JSON.stringify(porMotivo)}
Guarda:      ${daGuarda} ocorrências, ${relatorio.comTrecho} com trecho (${pct(relatorio.comTrecho)}%) em ${app.trechos} trechos, ${semTrecho} sem trecho (${pct(semTrecho)}%)  ·  ${outrasFontes.length} fichas da SESP mantidas
Códigos de ocorrência repetidos (registros distintos, mantidos com sufixo no id): ${codigosRepetidos}  ·  casamentos ambíguos: ${ambiguos.size}
No mapa:     ${app.exibidas} ocorrências de crimes/contravenções (${app.exibidasSemTrecho} sem trecho) em ${app.trechosNoMapa} trechos; ${app.ocultas} de outras naturezas ficam fora
Arquivos do app em ${values.saida}/ (${(Object.values(app.bytes).reduce((a, b) => a + b, 0) / 1e6).toFixed(1)} MB)  ·  base em ${values.completo}  ·  relatório em ${values.relatorio}`);
console.log("\nPor categoria:");
console.table(app.porCategoria);
console.log("Principais naturezas fora do mapa (lista completa no relatório):");
console.table(
  app.naturezasForaDoMapa
    .slice(0, 20)
    .map(([natureza, registros]) => ({ natureza, registros })),
);

if (relatorio.naoCasados.length) {
  console.log("\nPrincipais não casados:");
  console.table(relatorio.naoCasados.slice(0, 15));
}

// ---------------------------------------------------------------------------
// utilidades

function isTrue(value: string | undefined): boolean {
  return /^(1|sim|s|t|true|verdadeiro)$/i.test(
    (value ?? "")
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .trim(),
  );
}

/** "24/11/2022" ou "2022-11-24[ ...]" + "09:33:00" → "2022-11-24T09:33:00-03:00". */
function parseDateTime(
  date: string | undefined,
  time: string | undefined,
): string | null {
  const d =
    date?.match(/^(\d{2})\/(\d{2})\/(\d{4})/) ??
    date?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!d) return null;
  const [y, m, day] =
    d[1].length === 4 ? [d[1], d[2], d[3]] : [d[3], d[2], d[1]];
  const t =
    time?.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/) ??
    date?.match(/[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  const hh = (t?.[1] ?? "00").padStart(2, "0");
  const iso = `${y}-${m}-${day}T${hh}:${t?.[2] ?? "00"}:${t?.[3] ?? "00"}-03:00`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

function omitEmpty<T extends object>(obj: T): T {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== "" && v !== undefined),
  ) as T;
}

function writeJson(path: string, data: unknown, indent?: number) {
  writeFileSync(path, JSON.stringify(data, null, indent) + "\n");
}
