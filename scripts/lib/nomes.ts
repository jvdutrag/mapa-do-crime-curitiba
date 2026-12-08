/**
 * Normalização de nomes de logradouros e bairros para casar a base da Guarda
 * ("Rua Vereador Antônio Domakoski") com o IPPUC ("R. VER. ANTÔNIO DOMAKOSKI").
 *
 * Duas chaves por nome:
 *  - `fullKey`: abreviações expandidas, sem acento/pontuação.
 *    "R. VER. ANTÔNIO DOMAKOSKI" → "rua vereador antonio domakoski"
 *  - `coreKey`: só o "núcleo" do nome, sem tipo (rua, avenida...), títulos
 *    (doutor, vereador...) e preposições. Tolera divergências como
 *    "Rua Dom Pedro II" × "R. D. PEDRO II" → "pedro ii".
 */

/** Abreviações usadas pelo IPPUC (sem ponto, sem acento, minúsculas). */
const ABBREVIATIONS: Record<string, string> = {
  // tipos de logradouro
  r: 'rua', av: 'avenida', al: 'alameda', trav: 'travessa', ttrav: 'travessa',
  estr: 'estrada', rod: 'rodovia', pc: 'praca', pca: 'praca', lg: 'largo', lgo: 'largo',
  ac: 'acesso', jard: 'jardinete', jd: 'jardim', serv: 'servidao',
  // títulos
  dr: 'doutor', dra: 'doutora', prof: 'professor', profa: 'professora', cel: 'coronel',
  des: 'desembargador', pe: 'padre', pres: 'presidente', dep: 'deputado', mal: 'marechal',
  eng: 'engenheiro', engs: 'engenheiros', enga: 'engenheira', cap: 'capitao', gen: 'general',
  ten: 'tenente', maj: 'major', com: 'comendador', visc: 'visconde', jorn: 'jornalista',
  ver: 'vereador', vera: 'vereadora', sen: 'senador', d: 'dom', da: 'dona', fr: 'frei',
  pr: 'pastor', pra: 'pastora', pref: 'prefeito', alm: 'almirante', del: 'delegado',
  dela: 'delegada', msto: 'maestro', brig: 'brigadeiro', mons: 'monsenhor', alf: 'alferes',
  exp: 'expedicionario', br: 'barao', bar: 'barao', sgt: 'sargento', cons: 'conselheiro', min: 'ministro',
  me: 'madre', rev: 'reverendo', rvma: 'reverendissima', rad: 'radialista', sold: 'soldado',
  psa: 'princesa', mq: 'marques', gov: 'governador', chanc: 'chanceler', gda: 'guarda',
  bp: 'bispo', escr: 'escritor', escra: 'escritora', filos: 'filosofo', emb: 'embaixador',
  presb: 'presbitero', prim: 'primeiro', con: 'conego', oper: 'operario', diac: 'diacono', cmt: 'comandante',
  cmte: 'comandante', cad: 'cadete', subten: 'subtenente', dq: 'duque', arq: 'arquiteto',
  arqa: 'arquiteta', inf: 'infante', mun: 'municipal', mme: 'madame', sta: 'santa', sto: 'santo',
}

const STREET_TYPES = new Set([
  'rua', 'avenida', 'alameda', 'travessa', 'estrada', 'rodovia', 'praca', 'largo', 'acesso',
  'jardinete', 'servidao', 'viaduto', 'trincheira', 'ponte', 'via', 'linha', 'passagem',
])

/** Títulos removidos da `coreKey` (em qualquer posição do nome). */
const TITLES = new Set([
  ...Object.values(ABBREVIATIONS).filter(
    (w) => !STREET_TYPES.has(w) && !['santa', 'santo', 'municipal', 'jardim'].includes(w),
  ),
  'irma', 'irmao', 'mestre', 'cabo', 'senhor', 'senhora',
])

const STOPWORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e'])

/** Minúsculas, sem acentos, apóstrofos e ordinais. Mantém pontos (abreviações). */
function clean(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/['’´`ºª°]/g, '')
    .replace(/[^a-z0-9.]+/g, ' ')
    .trim()
}

/** Números por extenso → algarismos, para casar "Sete de Abril" com "7 de Abril". */
const NUMBER_WORDS: Record<string, number> = {
  um: 1, primeiro: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8,
  nove: 9, dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15,
  dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19, vinte: 20, trinta: 30,
}
const ROMAN = /^(?=[ivx])x{0,3}(ix|iv|v?i{0,3})$/

function romanToNumber(roman: string): number {
  const values: Record<string, number> = { i: 1, v: 5, x: 10 }
  let total = 0
  for (let i = 0; i < roman.length; i++) {
    const v = values[roman[i]]
    total += v < (values[roman[i + 1]] ?? 0) ? -v : v
  }
  return total
}

/**
 * Datas em nomes de rua ("XV de Novembro", "Sete de Setembro", "Vinte e Quatro
 * de Maio") viram algarismos. Só converte quando seguido de "de", para não
 * mexer em "Dom Pedro II" ou "Rua Um".
 */
function canonicalNumbers(t: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < t.length; i++) {
    let n: number | undefined
    let used = 1
    if ((t[i] === 'vinte' || t[i] === 'trinta') && t[i + 1] === 'e' && NUMBER_WORDS[t[i + 2]] < 10) {
      n = NUMBER_WORDS[t[i]] + NUMBER_WORDS[t[i + 2]]
      used = 3
    } else if (t[i] in NUMBER_WORDS) n = NUMBER_WORDS[t[i]]
    else if (ROMAN.test(t[i])) n = romanToNumber(t[i])
    else if (/^\d+$/.test(t[i])) n = Number(t[i])

    if (n !== undefined && t[i + used] === 'de') {
      out.push(String(n))
      i += used - 1
    } else out.push(t[i])
  }
  return out
}

function tokens(value: string): string[] {
  const out: string[] = []
  for (const raw of clean(value).split(' ')) {
    if (!raw) continue
    if (raw === 'n.s.' || raw === 'ns.') {
      out.push('nossa', 'senhora')
      continue
    }
    const bare = raw.replace(/\./g, '')
    if (!bare) continue
    out.push(raw.endsWith('.') ? (ABBREVIATIONS[bare] ?? bare) : bare)
  }
  return canonicalNumbers(out)
}

/** Logradouros que na verdade são locais (não ruas): não entram na comparação aproximada. */
const PLACE_WORDS = new Set([
  'ciclovia', 'condominio', 'residencial', 'galeria', 'terminal', 'canaleta', 'calcada', 'parque',
  'bosque', 'conjunto', 'shopping', 'edificio', 'estacao', 'mercado', 'cemiterio', 'hospital',
])

export function isPlaceName(name: string): boolean {
  const t = tokens(stripParens(name))
  return PLACE_WORDS.has(t[0]) || (t[0] === 'rua' && t[1] === 'da' && t[2] === 'cidadania')
}

/** Remove complementos entre parênteses: "Av. X (Marginal Oeste)" → "Av. X". */
function stripParens(name: string): string {
  return name.replace(/\([^)]*\)/g, ' ')
}

/** Chave da tabela de apelidos: como `fullKey`, mas mantém o que está entre parênteses. */
export function aliasKey(name: string): string {
  return tokens(name).join(' ')
}

export function fullKey(name: string): string {
  return tokens(stripParens(name)).join(' ')
}

function coreTokens(name: string): string[] {
  const t = tokens(stripParens(name))
  if (t.length > 1 && STREET_TYPES.has(t[0])) t.shift()
  return t.filter((w) => !TITLES.has(w) && !STOPWORDS.has(w))
}

export function coreKey(name: string): string {
  return coreTokens(name).join(' ')
}

/** Grafia "fonética": letras dobradas, ph/f, th/t, y/i, w/v, k/c, z/s. "Antonello" ≈ "Antonelo". */
function phonetic(token: string): string {
  return token
    .replace(/ph/g, 'f')
    .replace(/th/g, 't')
    .replace(/y/g, 'i')
    .replace(/w/g, 'v')
    .replace(/k/g, 'c')
    .replace(/z/g, 's')
    .replace(/(.)\1+/g, '$1')
}

/** Núcleo do nome em grafia fonética, como lista de palavras. */
export function looseTokens(name: string): string[] {
  return coreTokens(name).map(phonetic)
}

export function looseKey(name: string): string {
  return looseTokens(name).join(' ')
}

function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}

/** Palavras equivalentes: iguais, inicial abreviada ("h" ≈ "henrique") ou 1–2 letras de diferença. */
function similarToken(a: string, b: string): boolean {
  if (a === b) return true
  if (a.length === 1 || b.length === 1) return a[0] === b[0]
  if (/\d/.test(a) || /\d/.test(b)) return false
  const min = Math.min(a.length, b.length)
  if (min < 5) return false
  return levenshtein(a, b) <= (min >= 9 ? 2 : 1)
}

/**
 * Comparação aproximada de nomes (listas de `looseTokens`). Aceita mesma
 * quantidade de palavras, todas equivalentes; ou o nome mais curto (2+
 * palavras) contido em ordem no mais longo ("Santa Bertila" ⊂ "Santa
 * Bertila Boscardin", "Micheletto Pellanda" ⊂ "Geraldo Micheletto Pellanda").
 */
export function similarNames(a: string[], b: string[]): boolean {
  if (!a.length || !b.length) return false
  if (a.length === b.length) return a.every((t, i) => similarToken(t, b[i]))
  const [short, long] = a.length < b.length ? [a, b] : [b, a]
  if (short.length < 2 || short.every((t) => t.length === 1)) return false
  let j = 0
  for (const t of long) if (j < short.length && similarToken(short[j], t)) j++
  return j === short.length
}

/** Variações de um nome do IPPUC: "R. X - MSTO. Y" e "R. X / R. Y" viram nomes separados. */
export function nameVariants(name: string | null | undefined): string[] {
  if (!name) return []
  const parts = name.split(/\s+[-/]\s+|\s*\/\s*/).map((p) => p.trim()).filter(Boolean)
  return [...new Set([name, ...parts])]
}

/** Bairros grafados de forma diferente entre IPPUC (eixos de rua) e a base da Guarda. */
const BAIRRO_ALIASES: Record<string, string> = {
  rivieira: 'riviera',
  buriatuvinha: 'butiatuvinha',
  boavista: 'boa vista',
  lndoia: 'lindoia',
  parolim: 'parolin',
  'alto da xv': 'alto da rua xv',
  caxinba: 'caximba',
  'cidade industrial': 'cidade industrial de curitiba',
  cic: 'cidade industrial de curitiba',
  'sao bras': 'sao braz',
  'vila isabel': 'vila izabel',
  // Grafias da CAPE/SESP (campo bairro digitado no BOU), com 3 ou mais registros.
  'campo do santana': 'campo de santana',
  'campo santana': 'campo de santana',
  'jd botanico': 'jardim botanico',
  'jd das americas': 'jardim das americas',
  'alto gloria': 'alto da gloria',
  'agua averde': 'agua verde',
  'sitio sercado': 'sitio cercado',
  'hugo langue': 'hugo lange',
  barrerinha: 'barreirinha',
  bacaheri: 'bacacheri',
  rebolcas: 'reboucas',
  'vila guaira': 'guaira',
}

/**
 * Bairros de municípios vizinhos que aparecem em fichas marcadas como
 * Curitiba (CAPE/SESP). A ficha fica na base com `municipio` e fora do app:
 * não é de Curitiba. Só nomes que existem no município indicado e não em
 * Curitiba; grafias desconhecidas continuam como bairro desconhecido.
 * Chave: `bairroKey` do texto da fonte.
 */
const MUNICIPIO_DO_BAIRRO: Record<string, string> = Object.fromEntries(
  Object.entries({
    Pinhais: [
      'pinhais', 'centro de pinhais', 'weissopolis', 'vargem grande', 'estancia pinhais', 'jardim amelia',
      'pineville', 'pineville pinhais', 'emiliano perneta', 'maria antonieta', 'jardim claudia', 'alto taruma',
      'alphaville graciosa',
    ],
    Colombo: ['colombo', 'campo pequeno', 'roca grande', 'maracana'],
    'São José dos Pinhais': [
      'sao jose dos pinhais', 'sao jose do pinhais', 'guatupe', 'cidade jardim', 'costeira', 'borda do campo',
      'afonso pena', 'aviacao', 'boneca do iguacu', 'ouro fino', 'rio pequeno', 'parque da fonte',
      'colonia rio grande', 'roseira de sao sebastiao', 'campo largo da roseira', 'aguas belas',
    ],
    'Almirante Tamandaré': ['tangua', 'lamenha grande'],
    Araucária: ['araucaria', 'capela velha', 'thomaz coelho', 'campina da barra'],
    'Campo Largo': ['campo largo', 'ferraria', 'itaqui'],
    Piraquara: ['guarituba'],
    Contenda: ['contenda'],
    'Fazenda Rio Grande': ['eucaliptos'],
  }).flatMap(([municipio, bairros]) => bairros.map((b) => [b, municipio])),
)

/** Município vizinho do bairro informado, ou `undefined` se não for um bairro conhecido de fora. */
export function municipioVizinho(bairro: string): string | undefined {
  return MUNICIPIO_DO_BAIRRO[bairroKey(bairro)]
}

export function bairroKey(name: string): string {
  const key = clean(name).replace(/\./g, '').replace(/\s+/g, ' ')
  return BAIRRO_ALIASES[key] ?? key
}

export function slug(value: string): string {
  return clean(value).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

const LOWER_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e'])

/** "CIDADE INDUSTRIAL DE CURITIBA" → "Cidade Industrial de Curitiba"; "ALTO DA RUA XV" → "Alto da Rua XV". */
export function titleCase(value: string): string {
  return value
    .toLocaleLowerCase('pt-BR')
    .split(/\s+/)
    .map((w, i) => {
      if (i > 0 && LOWER_WORDS.has(w)) return w
      if (/^[ivxlc]+$/.test(w) && w.length > 1) return w.toUpperCase()
      return w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1)
    })
    .join(' ')
}
