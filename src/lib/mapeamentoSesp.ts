// Extensão `.ts` explícita: também roda no script de normalização (Node).
import type { CrimeCategoryId, RegraNatureza } from '../types/crime.ts'

/**
 * Natureza da CAPE/SESP → categoria fixa do mapa.
 * O mesmo formato de `mapeamentoGmc.ts`. Os textos são os da coluna Natureza
 * do BI, Curitiba, 2020–2026, não um nome inventado e não os da Guarda. Duas
 * tabelas, com vocabulários diferentes: `base_natureza_v2_publico` (MAIÚSCULAS,
 * sem acento) e `base_scol_v2_publico`, as Mortes Violentas Intencionais.
 *
 * - `"ROUBO"` vale para consumada e tentada.
 * - `"ROUBO › tentada"` vale só quando o tipo é `NATUREZA TENTADA` e vence a regra geral.
 *   Na ficha, a tentativa vai em `subcategoria`.
 *
 * Todas as naturezas da primeira tabela são crime ou contravenção e entram.
 * Da MVI, fica fora a morte por intervenção de agente do Estado (MILAE): o
 * próprio painel a descreve como coberta por excludente de ilicitude, então
 * não é crime. Natureza nova numa extração futura fica fora do mapa até ganhar
 * regra aqui; `data/relatorio-sesp.json` lista essas naturezas.
 */
function regras(categoria: CrimeCategoryId, naturezas: readonly string[]): RegraNatureza[] {
  return naturezas.map((natureza) => ({ natureza, categoria }))
}

export const MAPEAMENTO_SESP: readonly RegraNatureza[] = [
  ...regras('roubo', ['ROUBO', 'ROUBO AGRAVADO', 'ROUBO COM RESULTADO DE LESAO CORPORAL GRAVE']),
  ...regras('furto', ['FURTO SIMPLES', 'FURTO QUALIFICADO', 'FURTO DE COISA COMUM']),
  ...regras('golpes', [
    'ESTELIONATO',
    'ESTELIONATO FRAUDE ELETRONICA',
    'ESTELIONATO CONTRA IDOSO OU VULNERÁVEL',
    'EXTORSAO MEDIANTE SEQUESTRO',
    'INDUZIR CONSUMIDOR/USUARIO A ERRO',
    'FRAUDE NO COMERCIO',
  ]),
  // Violação de domicílio é a "Invasão" da Guarda.
  ...regras('dano', ['DANO', 'VIOLACAO DE DOMICILIO']),

  // Mortes Violentas Intencionais (uma ficha por vítima). O agregado "CVLI" é
  // descartado no importador: repete as vítimas destas naturezas.
  ...regras('homicidio', [
    'Homicídio Doloso (homicídio simples e qualificado e homicídio doloso no trânsito)',
    'Feminicídio',
    'Infanticídio',
    'Lesão Corporal com Resultado Morte',
    'Roubo com Resultado Morte',
    'Extorsão Mediante Sequestro com Resultado Morte',
    'Maus Tratos com Resultado Morte',
  ]),
  ...regras('agressao', [
    'LESAO CORPORAL',
    'VIAS DE FATO',
    'LESAO CORPORAL DE NATUREZA GRAVE',
    'LESAO CORPORAL DE NATUREZA GRAVISSIMA',
    'LESAO CORPORAL - SE A LESÃO FOR PRATICADA CONTRA AUTORIDADE OU AGENTE DESCRITO NOS ARTS. 142 E 144',
  ]),
  ...regras('ameaca', ['AMEACA']),
  ...regras('violencia_domestica', ['LESAO CORPORAL - VIOLENCIA DOMESTICA E FAMILIAR']),
  ...regras('crimes_sexuais', [
    'ESTUPRO OU ATENTADO VIOLENTO AO PUDOR',
    'ESTUPRO OU ATENTADO VIOLENTO AO PUDOR RESULTA LESAO CORPORAL GRAVE OU SE VITIMA MENOR COM MAIS DE 14',
    'ESTUPRO OU ATENTADO VIOLENTO AO PUDOR RESULTADO MORTE',
    'ESTUPRO DE VULNERAVEL',
    'ESTUPRO DE VULNERAVEL RESULTADO LESAO CORPORAL GRAVE',
    'ESTUPRO DE VULNERAVEL RESULTADO MORTE',
    'Estupro de Vulverável com Resultado Morte', // MVI; a grafia é a da fonte
  ]),
  ...regras('discriminacao', ['INJURIA', 'CALUNIA', 'DIFAMACAO']),

  ...regras('armas', [
    'PORTE ILEGAL DE ARMA DE FOGO, ACESSORIO OU MUNICAO - USO PERMITIDO',
    'POSSE/PORTE ILEGAL DE ARMA DE FOGO ACESSORIO OU MUNICAO - USO RESTRITO',
    'COMERCIO ILEGAL DE ARMA DE FOGO',
  ]),
  ...regras('drogas', [
    'DROGAS PARA O CONSUMO PESSOAL',
    'ADQUIRIR, VENDER, FORNECER E OU PRODUZIR DROGAS',
    'INDUZIR, INSTIGAR OU AUXILIAR ALGUÉM AO USO INDEVIDO DE DROGAS',
    'OFERECER DROGA, EVENTUALMENTE E SEM OBJETIVO DE LUCRO, A PESSOA DE SEU RELACIONAMENTO, PARA JUNTOS A',
  ]),
  ...regras('sossego', ['PERTURBACAO DO TRABALHO OU SOSSEGO ALHEIO', 'PERTURBACAO DA TRANQUILIDADE']),
  // Como na Guarda, maus-tratos a animais ficam em crimes ambientais.
  ...regras('ambiental', [
    'CRIMES DE MAUS TRATOS AOS ANIMAIS QUANDO SE TRATAR DE CÃO E GATOS',
    'PRATICA DE ABUSO, MAUS TRATOS CONTRA ANIMAIS',
    'GUARDAR/TER EM DEPOSITO OVOS/LARVAS/ESPECIMES DA FAUNA S/LIC',
    'APANHAR ESPECIMES DA FAUNA',
    'CACAR ESPECIMES DA FAUNA',
    'MATAR ESPECIMES DA FAUNA',
    'PERSEGUIR ESPECIMES DA FAUNA',
    'UTILIZAR ESPECIMES DA FAUNA',
    'INTRODUCAO DE ESPECIME ANIMAL SEM LICENCA',
    'TRANSPORTAR/USAR OVOS/LARVAS/ESPECIMES DA FAUNA S/LICENCA',
    'MODIFICAR/DANIFICAR/DESTRUIR NINHO, ABRIGO OU CRIADOURO NAT.',
  ]),
  ...regras('outros', [
    'DESOBEDIENCIA',
    'RESISTENCIA',
    'DESACATO',
    'CONDUZIR VEÍCULO AUTOMOTOR COM CAPACIDADE PSICOMOTORA ALTERADA EM RAZAO DA INFLUÊNCIA DE ÁLCOOL OU DE OUTRA SUBSTÂNCIA PSICOATIVA QUE DETERMINE DEPENDÊNCIA',
    'RECEPTACAO',
    'RECEPTACAO QUALIFICADA',
    'CONTRABANDO',
    'DESCAMINHO',
    'CONTRABANDO OU DESCAMINHO ADMINISTRACAO PUBLICA',
    'FACILITACAO DE CONTRABANDO OU DESCAMINHO',
    'ART. 273 - FALSIFICAR, CORROMPER, ADULTERAR OU ALTERAR PRODUTO DESTINADO A FINS TERAPÊUTICOS OU MEDICINAIS: (REDAÇÃO DADA PELA LEI Nº 9.677, DE 2.7.1998)',
    'VENDER MERCADORIA IMPROPRIA AO CONSUMO',
    'MISTURAR GENEROS E MERCADORIAS DIFERENTES PARA VENDA',
    'ADQUIRIR, DISTRIBUIR E REVENDER DERIVADOS DE PETROLEO',
    'VIOLACAO DE DIREITO AUTORAL',
    'VIOLACAO DE DIREITO AUTORAL - COM INTUITO DE LUCRO',
    'REDUCAO A CONDICAO ANALOGA A DE ESCRAVO',
    // MVI: crimes sem intenção de matar ou fora de "homicídio" no sentido do mapa.
    'Praticar Homicídio Culposo na Direção de Veículo',
    'Aborto',
  ]),
]
