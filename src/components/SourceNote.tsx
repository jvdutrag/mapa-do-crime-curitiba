import { formatDate } from '../lib/format'

const GMC_URL =
  'https://dadosabertos.curitiba.pr.gov.br/conjuntodado/detalhe/?chave=b16ead9d-835e-41e8-a4d7-dcc4f2b4b627'
const SESP_URL = 'https://www.seguranca.pr.gov.br/CAPE/Estatisticas'
/** Troque pela URL do repositório quando ele existir. */
const REPO_URL = 'https://github.com/jvdutrag/mapa-do-crime-curitiba'

export function SourceCredit({ updatedAt, className = '' }: { updatedAt?: string | null; className?: string }) {
  return (
    <p className={`source-credit ${className}`}>
      {updatedAt && <>Atualizado em {formatDate(updatedAt)}. </>}
      Fontes:{' '}
      <a href={GMC_URL} target="_blank" rel="noreferrer">
        SiGesGuarda, Guarda Municipal de Curitiba
      </a>{' '}
      (dados abertos da Prefeitura de Curitiba), com rua; e{' '}
      <a href={SESP_URL} target="_blank" rel="noreferrer">
        estatísticas da CAPE/SESP-PR
      </a>{' '}
      (boletins de ocorrência unificados da Polícia Militar e da Polícia Civil), só com o bairro. Código no{' '}
      <a href={REPO_URL} target="_blank" rel="noreferrer">
        GitHub
      </a>
      .
    </p>
  )
}
