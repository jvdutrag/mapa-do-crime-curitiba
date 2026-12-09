import { DetailSizeButton } from "./DetailSizeButton";
import { useMemo, useState, type CSSProperties } from "react";
import { CATEGORY_BY_ID, CATEGORY_IDS } from "../config/crimeCategories";
import { segmentBairroId } from "../data/loadCrimes";
import { useBairroCrimes } from "../hooks/useBairroCrimes";
import { hasSubtypeRule } from "../lib/classify";
import { countsByCategory, type CountFilter } from "../lib/intensity";
import {
  formatDate,
  formatDecimal,
  formatNumber,
  formatRawType,
} from "../lib/format";
import type { Crime, DataSummary } from "../types/crime";
import type { SegmentSelection } from "./CrimeMap";
import { CloseIcon } from "./Icons";
import "./SegmentDetails.css";

interface Props {
  selection: SegmentSelection;
  summary: DataSummary;
  filter: CountFilter;
  /** Ex.: "em 2025"; vazio para todo o período. */
  periodLabel: string;
  onClose: () => void;
}

const PAGE = 5;

export function SegmentDetails({
  selection,
  summary,
  filter,
  periodLabel,
  onClose,
}: Props) {
  const key = selection.ids.join("|");
  const [shown, setShown] = useState(PAGE);
  const years = summary.years;
  const year = filter.yearIndex < 0 ? null : years[filter.yearIndex];

  // Detalhes sob demanda, um arquivo por bairro e ano (em cache depois do primeiro clique).
  const bairroIds = useMemo(
    () => [...new Set(key.split("|").map(segmentBairroId))],
    [key],
  );
  const { status, chunks } = useBairroCrimes(bairroIds, year);
  const crimes = useMemo(() => {
    const ids = key.split("|");
    return ids.flatMap((id) => chunks.flatMap((c) => c.get(id) ?? []));
  }, [key, chunks]);
  // Novo trecho: volta para a primeira página.
  const [prevKey, setPrevKey] = useState(key);
  if (prevKey !== key) {
    setPrevKey(key);
    setShown(PAGE);
  }

  const visibleCrimes = useMemo(() => {
    const prefix = year === null ? null : String(year);
    const visible = new Set(CATEGORY_IDS.filter((_, i) => filter.visible[i]));
    return crimes
      .filter(
        (c) =>
          visible.has(c.category) &&
          (!prefix || c.occurredAt.startsWith(prefix)),
      )
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }, [crimes, filter, year]);

  // Resumo do trecho direto das contagens (não depende dos detalhes).
  const { lengthM, byCategory, total, bairroNames } = useMemo(() => {
    const segs = selection.ids
      .map((id) => summary.segments.get(id))
      .filter((s) => !!s);
    const byCat = new Array<number>(CATEGORY_IDS.length).fill(0);
    for (const s of segs)
      countsByCategory(s.counts, filter.yearIndex, CATEGORY_IDS.length).forEach(
        (n, i) => (byCat[i] += n),
      );
    const cats = CATEGORY_IDS.map((id, i) => ({
      id,
      n: filter.visible[i] ? byCat[i] : 0,
    }))
      .filter((c) => c.n > 0)
      .sort((a, b) => b.n - a.n);
    return {
      // Trechos sobrepostos na divisa são a mesma rua: usa o maior comprimento.
      lengthM: Math.max(0, ...segs.map((s) => s.lengthM)),
      byCategory: cats,
      total: cats.reduce((sum, c) => sum + c.n, 0),
      bairroNames: [
        ...new Set(
          selection.ids.map(
            (id) =>
              summary.bairros.get(segmentBairroId(id))?.name ??
              segmentBairroId(id),
          ),
        ),
      ],
    };
  }, [selection.ids, summary, filter]);

  const km = lengthM / 1000;
  const top = byCategory[0]
    ? CATEGORY_BY_ID[byCategory[0].id].color
    : undefined;

  return (
    <aside
      className="panel segment-details"
      aria-labelledby="segment-details-title"
      style={top ? ({ "--type-color": top } as CSSProperties) : undefined}
    >
      <header className="segment-details__head">
        <p className="eyebrow">Trecho de rua</p>
        <DetailSizeButton />
        <button
          type="button"
          className="icon-btn icon-btn--ghost"
          onClick={onClose}
          aria-label="Fechar detalhes"
        >
          <CloseIcon />
        </button>
      </header>

      <div className="segment-details__body" key={key}>
        <h2 id="segment-details-title" className="segment-details__title">
          {selection.name || "Via sem nome"}
        </h2>
        <p className="segment-details__address">
          {bairroNames.join(" / ")} ·{" "}
          {km >= 1
            ? `${formatDecimal(km)} km`
            : `${formatNumber(Math.round(lengthM))} m`}
        </p>
        <p className="source-scope">
          Só registros da Guarda Municipal de Curitiba. Não inclui Polícia
          Militar nem Polícia Civil (SESP-PR), que não informam a rua e entram
          apenas no total do bairro.
        </p>

        <div className="seg-stats">
          <div>
            <span className="seg-stats__value tabular">
              {formatNumber(total)}
            </span>
            <span className="seg-stats__label">
              ocorrências{periodLabel && ` ${periodLabel}`}
            </span>
          </div>
          <div>
            <span className="seg-stats__value tabular">
              {km > 0 ? formatDecimal(total / km) : "—"}
            </span>
            <span className="seg-stats__label">por km</span>
          </div>
        </div>

        {byCategory.length > 0 && (
          <ul className="seg-cats" aria-label="Por tipo de crime">
            {byCategory.map((c) => (
              <li
                key={c.id}
                className="type-chip"
                style={
                  {
                    "--type-color": CATEGORY_BY_ID[c.id].color,
                  } as CSSProperties
                }
              >
                <span className="type-chip__dot" aria-hidden="true" />
                {CATEGORY_BY_ID[c.id].label}
                <span className="tabular muted">{formatNumber(c.n)}</span>
              </li>
            ))}
          </ul>
        )}

        <h3 className="section-title seg-list-title">Ocorrências recentes</h3>
        {status === "loading" && (
          <p className="seg-note" role="status">
            <span className="spinner" aria-hidden="true" /> Carregando…
          </p>
        )}
        {status === "error" && (
          <p className="seg-note seg-note--error" role="alert">
            Não foi possível carregar as ocorrências.
          </p>
        )}
        {status === "partial" && visibleCrimes.length === 0 && (
          <p className="seg-note" role="status">
            <span className="spinner" aria-hidden="true" /> Carregando anos
            anteriores…
          </p>
        )}
        {status === "ready" && visibleCrimes.length === 0 && (
          <p className="seg-note">
            Nenhuma ocorrência nos tipos de crime e no período selecionados.
          </p>
        )}
        {(status === "ready" || status === "partial") &&
          visibleCrimes.length > 0 && (
            <>
              <div className="occ-scroll">
                <ol className="occ-list">
                  {visibleCrimes.slice(0, shown).map((c) => (
                    <CrimeItem key={c.id} crime={c} />
                  ))}
                </ol>
              </div>
              {visibleCrimes.length > shown && (
                <button
                  type="button"
                  className="more-btn"
                  onClick={() => setShown((s) => s + PAGE)}
                >
                  Mostrar mais ({formatNumber(visibleCrimes.length - shown)}{" "}
                  {status === "partial" ? "carregadas" : "restantes"})
                </button>
              )}
              {status === "partial" && (
                <p className="seg-note" role="status">
                  <span className="spinner" aria-hidden="true" /> Carregando
                  anos anteriores…
                </p>
              )}
            </>
          )}
      </div>
    </aside>
  );
}

export function CrimeItem({
  crime,
  showAddress = false,
}: {
  crime: Crime;
  showAddress?: boolean;
}) {
  const type = CATEGORY_BY_ID[crime.category];
  return (
    <li className="occ" style={{ "--type-color": type.color } as CSSProperties}>
      <span className="occ__dot" aria-hidden="true" title={type.label} />
      <div className="occ__body">
        <p className="occ__title">
          {crime.rawSubtype &&
          hasSubtypeRule(crime.rawType, crime.rawSubtype) ? (
            // A subcategoria define a categoria; a natureza da fonte confundiria
            // (ex.: "Crime ambiental · Perturbação de Sossego").
            formatRawType(crime.rawSubtype)
          ) : (
            <>
              {formatRawType(crime.rawType)}
              {crime.rawSubtype && (
                <span className="muted">
                  {" "}
                  · {formatRawType(crime.rawSubtype)}
                </span>
              )}
            </>
          )}
        </p>
        <p className="occ__meta">
          <time dateTime={crime.occurredAt.slice(0, 10)}>
            {formatDate(crime.occurredAt)}
          </time>
          {showAddress && crime.address && <span> · {crime.address}</span>}
        </p>
      </div>
    </li>
  );
}
