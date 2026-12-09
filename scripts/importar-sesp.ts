/**
 * Importa as ocorrências da CAPE/SESP-PR (Centro de Análise, Planejamento e
 * Estatística da Secretaria da Segurança Pública do Paraná) em Curitiba,
 * acrescenta à base acumulada e regera os arquivos do app.
 *
 * Uso:
 *   npm run importar-sesp                       baixa todos os anos do painel
 *   npm run importar-sesp -- --anos 2025,2026   baixa só esses anos
 *   npm run importar-sesp -- --arquivo data/sesp/2026-12-08_cape-curitiba.json.gz
 *                                               reimporta uma extração já gravada
 *
 * Origem (descoberta no painel público, sem login):
 *   Painel  https://www.seguranca.pr.gov.br/CAPE/Estatisticas
 *           → https://bi2.pr.gov.br/single/?appid=7b305a9c-4a32-4746-8af5-d3f93270b4e5
 *   Qlik    Engine API em wss://bi2.pr.gov.br/app/<appid>, sessão anônima
 *   Filtro  campo "Município" de cada tabela = CURITIBA, um ano por vez
 *
 * Duas tabelas (ver `TABELAS`):
 *
 *  - naturezas: base_natureza_v2_publico, objeto `BmdvUpE` ("Base de Dados")
 *    da folha "Natureza/Ambiente". Unidade: o BOU (Boletim de Ocorrência
 *    Unificado). Pela nota do painel, um BOU pode ter várias naturezas e
 *    vários ambientes, e aparece em mais de uma linha; data, hora e bairro são
 *    do BOU. Cada (ID, Natureza, Tipo Natureza) vira uma ficha,
 *    `cape-<ID>-<código>`. Ambientes do mesmo par se juntam: são tipos de local
 *    (RESIDENCIA, PUBLICO, OUTROS...), não um lugar, e não vão para
 *    `equipamentoUrbano`. Não tem homicídio.
 *
 *  - mvi: base_scol_v2_publico, objeto da folha "Mortes Violentas
 *    Intencionais". Unidade: a vítima. Homicídio doloso, feminicídio,
 *    latrocínio, lesão seguida de morte e afins, mais morte por intervenção de
 *    agente do Estado (MILAE) e homicídio culposo no trânsito. Cada vítima vira
 *    uma ficha, `cape-<ID>-<código>-v<n>` (n = ordem da vítima no BOU e natureza).
 *    A linha "CRIMES VIOLENTOS LETAIS INTENCIONAIS (CVLI)" é um agregado que
 *    repete cada vítima com outro ID da Vítima: é descartada, senão a morte
 *    contaria duas vezes. Idade, sexo e raça ficam só na extração bruta.
 *
 * A fonte não tem logradouro. A ficha fica só no bairro (`segmentId: null`,
 * chave `@<bairroId>` nos detalhes). A natureza vira categoria em
 * src/lib/mapeamentoSesp.ts (as duas tabelas usam textos diferentes).
 *
 * Bairro de município vizinho (Pinhais, Colombo... ver `municipioVizinho` em
 * scripts/lib/nomes.ts) numa ficha marcada como Curitiba: a ficha recebe
 * `municipio` e fica na base, fora do app. Bairro vazio ou desconhecido conta
 * só no total da cidade.
 *
 * A base acumulada precisa existir (rode `npm run importar-gmc` antes). Ficha
 * com o mesmo id não entra duas vezes: a que veio nesta extração substitui a
 * gravada, para um apelido de bairro novo valer ao rodar de novo com
 * --arquivo. A SESP não tem casamento manual a preservar. As fichas da Guarda
 * não mudam.
 *
 * Cada ano extraído vale como está no painel: ficha da SESP gravada com data
 * nesse ano e ausente da extração sai da base. A estatística da SESP é
 * "conjuntural" (Nota Técnica CAPE 001/2008): um BOU pode ser reclassificado
 * (tentativa de homicídio que vira homicídio, "desqualificando a primeira
 * natureza") e o id da ficha inclui a natureza, então a versão antiga
 * contaria junto com a nova. Anos fora da extração ficam como estão. Um ano
 * que veio vazio, mas tem fichas na base, interrompe a importação (consulta
 * provavelmente falhou).
 * A extração bruta fica em data/sesp/ (fora do git), com a data da consulta.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'
import { gunzipSync, gzipSync } from 'node:zlib'
import { categorize } from '../src/lib/classify.ts'
import {
  descreverFontes,
  ehSesp,
  gravarBaseAcumulada,
  impressaoSesp,
  lerBaseAcumulada,
  VERSAO_BASE,
  type AtualizacaoSesp,
  type BaseAcumulada,
  type RegistroAcumulado,
} from './lib/baseAcumulada.ts'
import { bairroKey, municipioVizinho, slug } from './lib/nomes.ts'
import { SessaoQlik, type QlikCell } from './lib/qlik.ts'
import { carregarVias, gerarDadosDoApp } from './lib/vias.ts'

const ORIGEM = {
  painel: 'https://www.seguranca.pr.gov.br/CAPE/Estatisticas',
  servidor: 'bi2.pr.gov.br',
  appId: '7b305a9c-4a32-4746-8af5-d3f93270b4e5',
  municipio: 'CURITIBA',
} as const

/**
 * Tabelas lidas. `campos` é a ordem gravada na extração; dia da semana, AISP
 * e município saem das outras colunas (ou do filtro). `contagem` é o campo
 * contado para conferir o total de linhas da tabela.
 */
const TABELAS = {
  naturezas: {
    tabela: 'base_natureza_v2_publico',
    folha: 'f8a1f5f6-7a01-4513-9c8f-cccc4ebb4754',
    objeto: 'BmdvUpE',
    prefixo: '(Natureza/Ambiente) ',
    campos: ['ID', 'Ano', 'Mês', 'Dia', 'Hora', 'Bairro', 'Tipo Natureza', 'Natureza', 'Ambiente'],
    contagem: 'ID',
  },
  mvi: {
    tabela: 'base_scol_v2_publico',
    folha: 'd0af5e14-a608-4a66-b54f-10247ca6fb62',
    objeto: '50cc51db-f603-4712-ba6a-f81cd46da45a',
    prefixo: '(Mortes Violentas Intencionais) ',
    campos: ['ID', 'ID da Vítima', 'Ano', 'Mês', 'Dia', 'Hora', 'Bairro', 'Natureza', 'Idade', 'Sexo', 'Raça/Cor'],
    contagem: 'ID da Vítima',
  },
} as const
type NomeTabela = keyof typeof TABELAS
const NOMES_TABELAS = Object.keys(TABELAS) as NomeTabela[]
const NUMERICOS = new Set<string>(['Ano', 'Mês', 'Dia', 'Hora'])
/** Agregado da tabela MVI: repete as vítimas das outras naturezas. */
const AGREGADO_CVLI = /^CRIMES VIOLENTOS LETAIS INTENCIONAIS/i
/** Células por página do hipercubo (o Engine limita a 10.000). */
const CELULAS_POR_PAGINA = 9_999
const PAGINAS_EM_PARALELO = 4

type Valor = string | number | null

interface ExtracaoTabela {
  tabela: string
  folha: string
  objeto: string
  campos: readonly string[]
  /** Linhas da tabela no Qlik, por ano. Linhas 100% iguais viram uma só no hipercubo. */
  linhasNaTabela: Record<string, number>
  linhas: Valor[][]
}

interface Extracao {
  consultadoEm: string
  origem: typeof ORIGEM
  anos: number[]
  tabelas: Record<NomeTabela, ExtracaoTabela>
}

const { values } = parseArgs({
  options: {
    arquivo: { type: 'string' },
    anos: { type: 'string' },
    brutos: { type: 'string', default: 'data/sesp' },
    saida: { type: 'string', default: 'public/data' },
    ippuc: { type: 'string', default: 'data/ippuc' },
    apelidos: { type: 'string', default: 'scripts/aliases-logradouros.json' },
    manifesto: { type: 'string', default: 'src/data/arquivos.json' },
    completo: { type: 'string', default: 'data/ocorrencias-normalizadas.json' },
    relatorio: { type: 'string', default: 'data/relatorio-sesp.json' },
  },
})

const anosPedidos = values.anos?.split(',').map((a) => Number(a.trim()))
if (anosPedidos?.some((a) => !Number.isInteger(a) || a < 2000)) {
  console.error('--anos precisa ser uma lista de anos, por exemplo 2025,2026.')
  process.exit(1)
}

// ---------------------------------------------------------------------------
// Base acumulada: precisa existir, com a Guarda

let base: BaseAcumulada | null = null
try {
  base = lerBaseAcumulada(values.completo)
} catch (erro) {
  console.error(erro instanceof Error ? erro.message : erro)
  process.exit(1)
}
if (!base) {
  console.error(
    `${values.completo} não existe. Importe a Guarda Municipal antes, senão o mapa ficaria só com a SESP:\n` +
      '  npm run importar-gmc -- caminho/para/AAAA-MM-DD_sigesguarda_-_Base_de_Dados.csv --substituir',
  )
  process.exit(1)
}

// ---------------------------------------------------------------------------
// Extração

const extracao = values.arquivo ? lerExtracao(values.arquivo) : await extrair(anosPedidos)
const arquivoBruto = values.arquivo ?? gravarExtracao(extracao)

async function extrair(anos: number[] | undefined): Promise<Extracao> {
  const consultadoEm = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
  console.log(`Conectando em wss://${ORIGEM.servidor}/app/${ORIGEM.appId}…`)
  const anosDisponiveis = await comSessao(async (sessao, doc) => {
    const t = TABELAS.naturezas
    await sessao.selecionar(doc, t.prefixo + 'Município', [ORIGEM.municipio])
    const cubo = await sessao.criarCubo(doc, { qDimensions: [{ qDef: { qFieldDefs: [t.prefixo + 'Ano'] } }], qInitialDataFetch: [] })
    const pagina = await sessao.paginaDoCubo(cubo.handle, 0, 1, cubo.linhas)
    return pagina.map((r) => Number(r[0].qNum)).filter(Number.isInteger).sort((a, b) => a - b)
  })
  const alvo = anos ?? anosDisponiveis
  const fora = alvo.filter((a) => !anosDisponiveis.includes(a))
  if (fora.length) throw new Error(`Ano(s) ${fora.join(', ')} fora do painel (disponíveis: ${anosDisponiveis.join(', ')}).`)

  const tabelas = {} as Record<NomeTabela, ExtracaoTabela>
  for (const nome of NOMES_TABELAS) {
    const t = TABELAS[nome]
    console.log(`Tabela ${t.tabela} (${nome}):`)
    const linhas: Valor[][] = []
    const linhasNaTabela: Record<string, number> = {}
    for (const ano of alvo) {
      const inicio = Date.now()
      const r = await comSessao((sessao, doc) => extrairAno(sessao, doc, nome, ano), 3)
      for (const l of r.linhas) linhas.push(l)
      linhasNaTabela[ano] = r.naTabela
      console.log(`  ${ano}: ${r.linhas.length} linhas (${r.naTabela} na tabela) em ${((Date.now() - inicio) / 1000).toFixed(0)} s`)
    }
    tabelas[nome] = { tabela: t.tabela, folha: t.folha, objeto: t.objeto, campos: t.campos, linhasNaTabela, linhas }
  }
  return { consultadoEm, origem: ORIGEM, anos: alvo, tabelas }
}

async function extrairAno(sessao: SessaoQlik, doc: number, nome: NomeTabela, ano: number) {
  const t = TABELAS[nome]
  await sessao.limparSelecoes(doc)
  await sessao.selecionar(doc, t.prefixo + 'Município', [ORIGEM.municipio])
  await sessao.selecionar(doc, t.prefixo + 'Ano', [ano])
  const contagem = await sessao.criarCubo(doc, {
    qMeasures: [{ qDef: { qDef: `Count([${t.prefixo}${t.contagem}])` } }],
    qInitialDataFetch: [],
  })
  const naTabela = Number((await sessao.paginaDoCubo(contagem.handle, 0, 1, 1))[0]?.[0]?.qNum ?? 0)

  const cubo = await sessao.criarCubo(doc, {
    qDimensions: t.campos.map((c) => ({ qDef: { qFieldDefs: [t.prefixo + c] }, qNullSuppression: false })),
    qSuppressZero: false,
    qSuppressMissing: false,
    qInitialDataFetch: [],
  })
  const largura = t.campos.length
  const altura = Math.floor(CELULAS_POR_PAGINA / largura)
  const topos: number[] = []
  for (let topo = 0; topo < cubo.linhas; topo += altura) topos.push(topo)
  const paginas: QlikCell[][][] = new Array(topos.length)
  let proxima = 0
  const trabalhador = async () => {
    while (proxima < topos.length) {
      const i = proxima++
      paginas[i] = await sessao.paginaDoCubo(cubo.handle, topos[i], largura, altura)
    }
  }
  await Promise.all(Array.from({ length: PAGINAS_EM_PARALELO }, trabalhador))
  const linhas = paginas.flat().map((row) => linhaBruta(t.campos, row))
  if (linhas.length !== cubo.linhas) throw new Error(`${nome} ${ano}: o hipercubo tem ${cubo.linhas} linhas e vieram ${linhas.length}.`)
  return { linhas, naTabela }
}

function linhaBruta(campos: readonly string[], row: QlikCell[]): Valor[] {
  return campos.map((campo, i) => {
    const c = row[i]
    if (c.qIsNull) return NUMERICOS.has(campo) ? null : ''
    if (NUMERICOS.has(campo)) return typeof c.qNum === 'number' ? c.qNum : null
    return (c.qText ?? '').trim()
  })
}

/** Abre uma sessão, roda `fn` e fecha. Com `tentativas` > 1, reconecta se a conexão cair. */
async function comSessao<T>(fn: (sessao: SessaoQlik, doc: number) => Promise<T>, tentativas = 1): Promise<T> {
  for (let n = 1; ; n++) {
    const sessao = await SessaoQlik.abrir(ORIGEM.servidor, ORIGEM.appId)
    try {
      return await fn(sessao, await sessao.abrirDocumento(ORIGEM.appId))
    } catch (erro) {
      if (n >= tentativas) throw erro
      console.warn(`  tentativa ${n} falhou (${erro instanceof Error ? erro.message : erro}); tentando de novo…`)
    } finally {
      sessao.fechar()
    }
  }
}

function gravarExtracao(e: Extracao): string {
  mkdirSync(values.brutos, { recursive: true })
  const anos = anosPedidos ? `_${e.anos.join('-')}` : ''
  const caminho = join(values.brutos, `${e.consultadoEm}_cape-curitiba${anos}.json.gz`)
  // Uma linha por registro dentro do gzip: dá para inspecionar com zcat | head.
  const tabelas = NOMES_TABELAS.map((nome) => {
    const { linhas, ...cabecalho } = e.tabelas[nome]
    return `${JSON.stringify(nome)}:${JSON.stringify(cabecalho).slice(0, -1)},"linhas":[\n${linhas.map((l) => JSON.stringify(l)).join(',\n')}\n]}`
  })
  const { tabelas: _, ...cabecalho } = e
  const texto = `${JSON.stringify(cabecalho).slice(0, -1)},"tabelas":{\n${tabelas.join(',\n')}\n}}\n`
  writeFileSync(caminho, gzipSync(texto))
  console.log(`Extração bruta gravada em ${caminho}`)
  return caminho
}

function lerExtracao(caminho: string): Extracao {
  const bruto = readFileSync(caminho)
  const e = JSON.parse((caminho.endsWith('.gz') ? gunzipSync(bruto) : bruto).toString('utf8')) as Extracao
  for (const nome of NOMES_TABELAS) {
    if (e.tabelas?.[nome]?.campos?.join() !== TABELAS[nome].campos.join())
      throw new Error(`${caminho} não tem a tabela ${nome} no formato deste script. Extraia de novo, sem --arquivo.`)
  }
  console.log(`Extração de ${e.consultadoEm} lida de ${caminho}, anos ${e.anos.join(', ')}`)
  return e
}

// ---------------------------------------------------------------------------
// Linhas → fichas

const vias = await carregarVias(values.ippuc, values.apelidos)
type BairroIppuc = (typeof vias.bairros)[number]

/** "CAMPO DE SANTANA - MORADIAS RIO BONITO" → Campo de Santana; "BOQUEIR&#257;O" → Boqueirão. */
const bairroCache = new Map<string, BairroIppuc | null>()
function resolverBairro(texto: string): BairroIppuc | null {
  if (bairroCache.has(texto)) return bairroCache.get(texto)!
  const limpo = texto.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).trim()
  let achado: BairroIppuc | null = null
  for (const candidato of [limpo, limpo.split(/\s+-\s+/)[0]]) {
    const b = vias.bairroByKey.get(bairroKey(candidato))
    if (b) {
      achado = b
      break
    }
  }
  bairroCache.set(texto, achado)
  return achado
}

/** Código curto e estável da natureza + tipo, para o id da ficha. */
const codigo = (natureza: string, tipo: string) => createHash('sha256').update(`${natureza}|${tipo}`).digest('hex').slice(0, 6)

function dataHora(ano: number, mes: number, dia: number, hora: number | null): string | null {
  if (![ano, mes, dia].every(Number.isInteger)) return null
  // Rejeita 31/02 e afins (o Date "rola" para o mês seguinte).
  const d = new Date(Date.UTC(ano, mes - 1, dia))
  if (d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null
  const p2 = (n: number) => String(n).padStart(2, '0')
  const h = hora !== null && Number.isInteger(hora) && hora >= 0 && hora < 24 ? hora : 0
  return `${ano}-${p2(mes)}-${p2(dia)}T${p2(h)}:00:00-03:00`
}

interface Ficha {
  o: RegistroAcumulado
  tabela: NomeTabela
  tipo: string
  ambientes: Set<string>
}

const fichas = new Map<string, Ficha>()
const bous = new Set<string>()
/** Data e bairro são do BOU: as linhas do mesmo ID têm de concordar (em cada tabela). */
const dataDoBou = new Map<string, string>()
const descartes = { semId: 0, semNatureza: 0, dataInvalida: 0, bouIncoerente: 0, agregadoCvli: 0 }
const semBairro = new Map<string, number>()
const foraDeCuritiba = new Map<string, { bairro: string; municipio: string; fichas: number }>()

function novaFicha(id: string, idFonte: string, tabela: NomeTabela, natureza: string, tipo: string, occurredAt: string, bairroFonte: string): Ficha {
  const bairro = resolverBairro(bairroFonte)
  const municipio = bairro ? undefined : municipioVizinho(bairroFonte)
  if (municipio) {
    const f = foraDeCuritiba.get(bairroFonte) ?? { bairro: bairroFonte, municipio, fichas: 0 }
    f.fichas++
    foraDeCuritiba.set(bairroFonte, f)
  } else if (!bairro) semBairro.set(bairroFonte, (semBairro.get(bairroFonte) ?? 0) + 1)
  bous.add(idFonte)
  return {
    o: {
      id,
      natureza,
      ...(/TENTADA/i.test(tipo) ? { subcategoria: 'tentada' } : {}),
      occurredAt,
      bairroId: bairro ? slug(bairro.key) : null,
      bairro: bairro?.nome ?? bairroFonte,
      logradouro: '',
      segmentId: null,
      flagrante: false,
      origemChamado: 'CAPE',
      ...(municipio ? { municipio } : {}),
      fonte: 'sesp',
      fp: impressaoSesp(id),
    },
    tabela,
    tipo,
    ambientes: new Set(),
  }
}

/** Confere campos comuns e devolve a data, ou `null` se a linha for descartada. */
function validar(tabela: NomeTabela, idFonte: string, natureza: string, ano: number, mes: number, dia: number, hora: number | null, bairroFonte: string) {
  if (!idFonte) return void descartes.semId++
  if (!natureza) return void descartes.semNatureza++
  const occurredAt = dataHora(ano, mes, dia, hora)
  if (!occurredAt) return void descartes.dataInvalida++
  const chave = `${tabela}:${idFonte}`
  const doBou = `${occurredAt}|${bairroFonte}`
  const anterior = dataDoBou.get(chave)
  if (anterior === undefined) dataDoBou.set(chave, doBou)
  else if (anterior !== doBou) descartes.bouIncoerente++
  return occurredAt
}

// Naturezas: uma ficha por (ID, Natureza, Tipo); ambientes juntos.
for (const linha of extracao.tabelas.naturezas.linhas) {
  const [idFonte, ano, mes, dia, hora, bairroFonte, tipo, natureza, ambiente] = linha as [string, number, number, number, number | null, string, string, string, string]
  const occurredAt = validar('naturezas', idFonte, natureza, ano, mes, dia, hora, bairroFonte)
  if (!occurredAt) continue
  const id = `cape-${idFonte}-${codigo(natureza, tipo)}`
  let ficha = fichas.get(id)
  if (!ficha) fichas.set(id, (ficha = novaFicha(id, idFonte, 'naturezas', natureza, tipo, occurredAt, bairroFonte)))
  else if (ficha.o.natureza !== natureza || ficha.tipo !== tipo) throw new Error(`Código repetido para naturezas diferentes em ${id}.`)
  if (ambiente) ficha.ambientes.add(ambiente)
}

// MVI: uma ficha por vítima. As vítimas do mesmo BOU e natureza são numeradas
// pela ordem do ID da Vítima, para o id da ficha não depender desse número.
const vitimas = new Map<string, { idVitima: string; idFonte: string; natureza: string; occurredAt: string; bairroFonte: string }[]>()
for (const linha of extracao.tabelas.mvi.linhas) {
  const [idFonte, idVitima, ano, mes, dia, hora, bairroFonte, natureza] = linha as [string, string, number, number, number, number | null, string, string]
  if (AGREGADO_CVLI.test(natureza ?? '')) {
    descartes.agregadoCvli++
    continue
  }
  const occurredAt = validar('mvi', idFonte, natureza, ano, mes, dia, hora, bairroFonte)
  if (!occurredAt) continue
  const chave = `cape-${idFonte}-${codigo(natureza, 'MVI')}`
  const lista = vitimas.get(chave) ?? []
  lista.push({ idVitima: String(idVitima), idFonte, natureza, occurredAt, bairroFonte })
  vitimas.set(chave, lista)
}
for (const [chave, lista] of vitimas) {
  lista.sort((a, b) => Number(a.idVitima) - Number(b.idVitima) || a.idVitima.localeCompare(b.idVitima))
  lista.forEach((v, i) => {
    const id = `${chave}-v${i + 1}`
    fichas.set(id, novaFicha(id, v.idFonte, 'mvi', v.natureza, '', v.occurredAt, v.bairroFonte))
  })
}

// ---------------------------------------------------------------------------
// Soma à base

// Cada ano extraído substitui o que a base tem da SESP nesse ano (ver o
// cabeçalho: um BOU reclassificado muda o id da ficha). Ficha presente nesta
// extração: regravada no mesmo lugar. Ausente, com data num ano extraído:
// removida. Anos não extraídos e a Guarda ficam como estão.
const anosExtraidos = new Set(extracao.anos)
const anoDe = (r: { occurredAt: string }) => Number(r.occurredAt.slice(0, 4))
const anosComFichas = new Set([...fichas.values()].map((f) => anoDe(f.o)))
const anosVazios = [...anosExtraidos].filter((a) => !anosComFichas.has(a) && base.registros.some((r) => ehSesp(r) && anoDe(r) === a))
if (anosVazios.length) {
  console.error(`A extração não trouxe nenhuma ficha de ${anosVazios.join(', ')}, mas a base tem fichas da SESP nesse período. A consulta provavelmente falhou; nada foi gravado.`)
  process.exit(1)
}
let jaConhecidas = 0
let atualizadas = 0
const removidasPorAno = new Map<number, number>()
const naBase = new Set<string>()
const registros = base.registros.flatMap((r) => {
  if (!ehSesp(r)) return [r]
  const nova = fichas.get(r.id)
  if (!nova) {
    if (!anosExtraidos.has(anoDe(r))) return [r]
    removidasPorAno.set(anoDe(r), (removidasPorAno.get(anoDe(r)) ?? 0) + 1)
    return []
  }
  naBase.add(r.id)
  jaConhecidas++
  if (JSON.stringify(nova.o) !== JSON.stringify(r)) atualizadas++
  return [nova.o]
})
const novas = [...fichas.values()].filter((f) => !naBase.has(f.o.id)).map((f) => f.o)
const removidas = [...removidasPorAno.values()].reduce((a, b) => a + b, 0)
if (removidas > 0) console.warn(`${removidas} fichas da SESP na base, nos anos extraídos, não vieram nesta extração e foram removidas.`)

const ocorrencias = [...registros, ...novas]
const importadoEm = new Date().toISOString()
const fichasForaDeCuritiba = [...fichas.values()].filter((f) => f.o.municipio).length
const semBairroIppuc = [...fichas.values()].filter((f) => !f.o.bairroId && !f.o.municipio).length
const linhasLidas = NOMES_TABELAS.reduce((n, nome) => n + extracao.tabelas[nome].linhas.length, 0)
const atualizacao: AtualizacaoSesp = {
  fonte: 'sesp',
  arquivo: basename(arquivoBruto),
  consultadoEm: extracao.consultadoEm,
  importadoEm,
  anos: extracao.anos,
  linhasLidas,
  fichas: fichas.size,
  jaConhecidas,
  novas: novas.length,
  atualizadas,
  removidas,
  semBairroIppuc,
  foraDeCuritiba: fichasForaDeCuritiba,
}
const atualizacoes = [...base.atualizacoes, atualizacao]
const fonte = descreverFontes(atualizacoes)
gravarBaseAcumulada(values.completo, { versao: VERSAO_BASE, geradoEm: importadoEm, fonte, atualizacoes, registros: ocorrencias })

const app = gerarDadosDoApp({ vias, ocorrencias, saida: values.saida, manifesto: values.manifesto, geradoEm: importadoEm, fonte })

// ---------------------------------------------------------------------------
// Relatório (só desta extração)

const porNatureza = new Map<string, { tabela: NomeTabela; natureza: string; tipo: string; categoria: string | null; fichas: number }>()
const porAmbiente = new Map<string, number>()
const fichasPorTabela: Record<NomeTabela, number> = { naturezas: 0, mvi: 0 }
let comVariosAmbientes = 0
for (const { o, ambientes, tipo, tabela } of fichas.values()) {
  fichasPorTabela[tabela]++
  const chave = `${tabela}|${o.natureza}|${tipo}`
  const n = porNatureza.get(chave) ?? { tabela, natureza: o.natureza, tipo, categoria: categorize(o.natureza, o.subcategoria, 'sesp'), fichas: 0 }
  n.fichas++
  porNatureza.set(chave, n)
  if (ambientes.size > 1) comVariosAmbientes++
  for (const a of ambientes) porAmbiente.set(a, (porAmbiente.get(a) ?? 0) + 1)
}
const naturezas = [...porNatureza.values()].sort((a, b) => b.fichas - a.fichas)
const foraDoMapa = naturezas.filter((n) => !n.categoria)
const fichasForaDoMapa = foraDoMapa.reduce((s, n) => s + n.fichas, 0)

const relatorio = {
  fonte,
  atualizacao,
  origem: extracao.origem,
  tabelas: Object.fromEntries(
    NOMES_TABELAS.map((nome) => {
      const { linhas, ...cabecalho } = extracao.tabelas[nome]
      return [nome, { ...cabecalho, linhasLidas: linhas.length, fichas: fichasPorTabela[nome] }]
    }),
  ),
  descartadas: descartes,
  fichas: fichas.size,
  bous: bous.size,
  jaConhecidas,
  atualizadas,
  novas: novas.length,
  removidas: {
    fichas: removidas,
    observacao:
      'Fichas da SESP gravadas com data num ano extraído e ausentes desta extração: saíram da base. O painel é conjuntural; um BOU reclassificado muda o id da ficha (Nota Técnica CAPE 001/2008).',
    porAno: Object.fromEntries([...removidasPorAno].sort((a, b) => a[0] - b[0])),
  },
  foraDeCuritiba: {
    fichas: fichasForaDeCuritiba,
    observacao:
      'Município CURITIBA na fonte, bairro de município vizinho: gravadas na base com `municipio`, fora de qualquer contagem do app. Lista em MUNICIPIO_DO_BAIRRO (scripts/lib/nomes.ts).',
    porBairro: [...foraDeCuritiba.values()].sort((a, b) => a.municipio.localeCompare(b.municipio) || b.fichas - a.fichas),
  },
  semBairroIppuc: {
    fichas: semBairroIppuc,
    observacao:
      'Bairro vazio ou desconhecido: contam só no total da cidade. Para resolver um nome, acrescente o apelido em BAIRRO_ALIASES (ou o município vizinho em MUNICIPIO_DO_BAIRRO), em scripts/lib/nomes.ts, e rode de novo com --arquivo.',
    porTexto: [...semBairro].sort((a, b) => b[1] - a[1]).map(([bairro, fichas]) => ({ bairro, fichas })),
  },
  naturezasForaDoMapa: {
    fichas: fichasForaDoMapa,
    observacao: 'Sem regra em src/lib/mapeamentoSesp.ts: gravadas na base e fora do mapa.',
    lista: foraDoMapa.map(({ tabela, natureza, tipo, fichas }) => ({ tabela, natureza, tipo, fichas })),
  },
  naturezasNoMapa: naturezas.filter((n) => n.categoria),
  ambiente: {
    decisao:
      'Ambiente é tipo de local (RESIDENCIA, PUBLICO, OUTROS...), não um lugar: não vai para equipamentoUrbano nem para os arquivos do app. Fica só na extração bruta.',
    fichasComVariosAmbientes: comVariosAmbientes,
    fichasPorAmbiente: Object.fromEntries([...porAmbiente].sort((a, b) => b[1] - a[1])),
  },
  app: {
    exibidas: app.exibidas,
    exibidasSemTrecho: app.exibidasSemTrecho,
    ocultas: app.ocultas,
    foraDeCuritiba: app.foraDeCuritiba,
    trechosNoMapa: app.trechosNoMapa,
    porCategoria: app.porCategoria,
    bytes: app.bytes,
  },
}
mkdirSync(join(values.relatorio, '..'), { recursive: true })
writeFileSync(values.relatorio, JSON.stringify(relatorio, null, 2) + '\n')

const mb = (Object.values(app.bytes).reduce((a, b) => a + b, 0) / 1e6).toFixed(1)
console.log(`
Esta extração: ${linhasLidas} linhas → ${fichas.size} fichas (${fichasPorTabela.naturezas} de naturezas, ${fichasPorTabela.mvi} vítimas de MVI) de ${bous.size} BOUs, anos ${extracao.anos.join(', ')}
Base:          ${jaConhecidas} já conhecidas (${atualizadas} regravadas com mudança), ${novas.length} novas, ${removidas} removidas (ausentes nos anos extraídos); total ${ocorrencias.length} fichas
Bairro de outro município: ${fichasForaDeCuritiba} fichas (fora do app)  ·  sem bairro IPPUC: ${semBairroIppuc} (só no total da cidade)
Naturezas fora do mapa: ${fichasForaDoMapa} fichas em ${foraDoMapa.length} naturezas
Descartadas: ${JSON.stringify(descartes)}
No mapa:       ${app.exibidas} ocorrências (Guarda + SESP), ${app.exibidasSemTrecho} sem trecho
Arquivos do app em ${values.saida}/ (${mb} MB)  ·  base em ${values.completo}  ·  relatório em ${values.relatorio}`)
if (foraDoMapa.length) {
  console.log('\nNaturezas da SESP fora do mapa:')
  console.table(foraDoMapa.slice(0, 20).map(({ tabela, natureza, tipo, fichas }) => ({ tabela, natureza, tipo, fichas })))
}
if (foraDeCuritiba.size) {
  console.log('Bairros de outros municípios (fora do app):')
  console.table(relatorio.foraDeCuritiba.porBairro)
}
if (semBairro.size) {
  console.log('Principais bairros sem correspondência no IPPUC:')
  console.table(relatorio.semBairroIppuc.porTexto.slice(0, 15))
}
