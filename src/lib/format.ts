/** As datas da base estão no horário de Brasília; exibe assim em qualquer fuso. */
const TZ = 'America/Sao_Paulo'

const dateFmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ })
const numberFmt = new Intl.NumberFormat('pt-BR')

export const formatDate = (iso: string) => dateFmt.format(new Date(iso)).replace(/\./g, '')
export const formatNumber = (n: number) => numberFmt.format(n)
export const formatDecimal = (n: number, digits = 1) => n.toLocaleString('pt-BR', { maximumFractionDigits: digits })

/** Exibe a natureza da base de forma legível: "LESÃO CORPORAL" → "Lesão corporal". */
export const formatRawType = (raw: string) => {
  const s = raw.trim().replace(/\s+/g, ' ')
  return s === s.toUpperCase() && /\p{L}/u.test(s) ? s.charAt(0) + s.slice(1).toLowerCase() : s
}
