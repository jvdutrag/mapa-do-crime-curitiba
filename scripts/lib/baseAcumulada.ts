/**
 * Base acumulada das ocorrências já normalizadas
 * (`data/ocorrencias-normalizadas.json`).
 *
 * A prefeitura republica o SiGesGuarda inteiro: o CSV de 01/01/2027 contém o
 * que já entrou em 01/12/2026 mais dezembro. Cada ficha guarda uma impressão
 * (`fp`) do conteúdo estável. Na atualização, ficha conhecida mantém id e
 * trecho; só a ficha nova passa pelo casamento com o IPPUC.
 *
 * A impressão usa um conjunto fixo de colunas, não a linha inteira. Uma coluna
 * extra numa publicação futura não faz o histórico parecer inédito. Colunas
 * fora dessa lista não distinguem duas fichas.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Ocorrencia } from './dadosApp.ts'

/** Colunas que identificam a ficha. A ordem entra na impressão. */
const COLUNAS_DA_FICHA = [
  'ATENDIMENTO_BAIRRO_NOME',
  'LOGRADOURO_NOME',
  'NATUREZA1_DESCRICAO',
  'SUBCATEGORIA1_DESCRICAO',
  'OCORRENCIA_DATA',
  'OCORRENCIA_HORA',
  'FLAG_FLAGRANTE',
  'EQUIPAMENTO_URBANO_NOME',
  'ORIGEM_CHAMADO_DESCRICAO',
  'NATUREZA1_DEFESA_CIVIL',
] as const

/**
 * Com hora informada, código e protocolo 156 ficam de fora: a própria base
 * repete esses identificadores em registros distintos e, ao contrário, gera
 * dois para o mesmo fato. Sem hora (00:00:00 ou vazia), os dois entram, senão
 * fatos diferentes no mesmo minuto colapsariam. A mesma regra vale para a
 * deduplicação dentro do CSV.
 */
const COLUNAS_DE_IDENTIFICADOR = ['OCORRENCIA_CODIGO', 'NUMERO_PROTOCOLO_156'] as const

export const VERSAO_BASE = 2

export type RegistroAcumulado = Ocorrencia & { fp: string }

/** Uma carga do SiGesGuarda (`importar-gmc.ts`). Cargas antigas não têm `fonte`. */
export interface AtualizacaoGmc {
  fonte?: 'gm'
  arquivo: string
  publicadoEm: string | null
  importadoEm: string
  substituir: boolean
  linhasLidas: number
  jaConhecidas: number
  novas: number
  repetidasNaImpressao: number
  recasadas: number
  ausentesNaFonte: number
}

/** Uma extração do BI da CAPE (`importar-sesp.ts`). */
export interface AtualizacaoSesp {
  fonte: 'sesp'
  /** Extração bruta gravada em data/sesp/. */
  arquivo: string
  /** Dia em que o painel foi consultado (AAAA-MM-DD). */
  consultadoEm: string
  importadoEm: string
  anos: number[]
  linhasLidas: number
  fichas: number
  jaConhecidas: number
  novas: number
  /** Já na base e regravadas com outro conteúdo (apelido novo, bairro de outro município...). */
  atualizadas?: number
  /** Gravadas com data num ano extraído e ausentes da extração: saíram da base. */
  removidas?: number
  semBairroIppuc: number
  /** Bairro de outro município: na base, fora do app. */
  foraDeCuritiba?: number
}

export type Atualizacao = AtualizacaoGmc | AtualizacaoSesp

export interface BaseAcumulada {
  versao: typeof VERSAO_BASE
  geradoEm: string
  fonte: string
  atualizacoes: Atualizacao[]
  registros: RegistroAcumulado[]
}

/** Hora ausente ou 00:00:00: a base usa isso quando o horário não foi informado. */
export function horaInformada(hora: string | undefined): boolean {
  return !/^(0?0:00(:00)?)?$/.test(hora ?? '')
}

/**
 * Impressão estável da ficha. Não depende da ordem das colunas no CSV.
 * Data, hora e os dois sinalizadores são normalizados, para `24/11/2022` e
 * `2022-11-24`, ou `Sim` e `1`, continuarem a mesma ficha.
 */
export function impressaoLinha(row: Record<string, string>): string {
  const partes: [string, string][] = COLUNAS_DA_FICHA.map((coluna) => [coluna, valorCanonico(coluna, row)])
  if (!horaInformada(row.OCORRENCIA_HORA)) {
    for (const coluna of COLUNAS_DE_IDENTIFICADOR) partes.push([coluna, row[coluna] ?? ''])
  }
  return createHash('sha256').update(JSON.stringify(partes)).digest('hex').slice(0, 20)
}

function valorCanonico(coluna: (typeof COLUNAS_DA_FICHA)[number], row: Record<string, string>): string {
  const valor = row[coluna] ?? ''
  if (coluna === 'OCORRENCIA_DATA') return dataCanonica(valor)
  if (coluna === 'OCORRENCIA_HORA') return horaCanonica(valor)
  if (coluna === 'FLAG_FLAGRANTE' || coluna === 'NATUREZA1_DEFESA_CIVIL') return flagCanonico(valor)
  return valor
}

function dataCanonica(valor: string): string {
  const br = valor.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
  if (br) return `${br[3]}-${br[2]}-${br[1]}`
  const iso = valor.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  return valor
}

function horaCanonica(valor: string): string {
  if (!horaInformada(valor)) return ''
  const hora = valor.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/)
  if (!hora) return valor
  return `${hora[1].padStart(2, '0')}:${hora[2]}:${hora[3] ?? '00'}`
}

function flagCanonico(valor: string): string {
  const limpo = valor
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
  if (!limpo) return ''
  return /^(1|sim|s|t|true|verdadeiro)$/i.test(limpo) ? '1' : '0'
}

/**
 * Impressão de uma ficha da CAPE: o próprio id (`cape-<ID>-…`). Não passa por
 * `impressaoLinha`, que ignora o código quando há hora e colapsaria duas fichas
 * no mesmo bairro, hora e natureza.
 */
export function impressaoSesp(id: string): string {
  return createHash('sha256').update(JSON.stringify([['sesp', id]])).digest('hex').slice(0, 20)
}

export function ehSesp(registro: { fonte?: string }): boolean {
  return registro.fonte === 'sesp'
}

const dataBr = (iso: string) => iso.split('-').reverse().join('/')

/**
 * Fonte exibida no app: a última carga de cada base.
 * Ex.: "SiGesGuarda, publicado em 01/12/2026 · CAPE/SESP-PR, consultado em 08/12/2026".
 */
export function descreverFontes(atualizacoes: readonly Atualizacao[]): string {
  const gm = atualizacoes.findLast((a): a is AtualizacaoGmc => a.fonte !== 'sesp')
  const sesp = atualizacoes.findLast((a): a is AtualizacaoSesp => a.fonte === 'sesp')
  return [
    gm && (gm.publicadoEm ? `SiGesGuarda, publicado em ${dataBr(gm.publicadoEm)}` : gm.arquivo),
    sesp && `CAPE/SESP-PR, consultado em ${dataBr(sesp.consultadoEm)}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function lerBaseAcumulada(path: string): BaseAcumulada | null {
  if (!existsSync(path)) return null
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<BaseAcumulada>
  if (raw.versao !== VERSAO_BASE || !Array.isArray(raw.registros)) {
    throw new Error(
      `${path} é uma base antiga (versão ${raw.versao ?? 'sem versão'}), sem impressão das fichas. Nada foi gravado.\n` +
        'Rode uma vez com --substituir no CSV de 01/12/2026, ou no arquivo mais novo se ele já trouxer todo o histórico. ' +
        'Isso grava a base acumulada. As publicações seguintes entram sem --substituir.',
    )
  }
  const fps = new Set<string>()
  for (const registro of raw.registros) {
    if (!registro || typeof registro.fp !== 'string' || typeof registro.id !== 'string') {
      throw new Error(
        `${path} está sem a impressão (fp) de cada ficha. Nada foi gravado. Rode com --substituir no CSV completo para gravar a base de novo.`,
      )
    }
    if (fps.has(registro.fp)) throw new Error(`${path} tem duas fichas com a mesma impressão ${registro.fp} (${registro.id}).`)
    fps.add(registro.fp)
  }
  if (!Array.isArray(raw.atualizacoes)) raw.atualizacoes = []
  return raw as BaseAcumulada
}

export function gravarBaseAcumulada(path: string, base: BaseAcumulada) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(base) + '\n')
}
