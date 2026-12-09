import { DetailSizeButton } from "./DetailSizeButton";
import { useMemo, useState, type CSSProperties } from "react";
import { CATEGORY_BY_ID, CATEGORY_IDS } from "../config/crimeCategories";
import {
  countsByCategory,
  sumCounts,
  type CountFilter,
} from "../lib/intensity";
import { formatDecimal, formatNumber } from "../lib/format";
import { useBairroCrimes } from "../hooks/useBairroCrimes";
import type { BairroSummary, DataSummary } from "../types/crime";
import { CloseIcon } from "./Icons";
import { CrimeItem } from "./SegmentDetails";
import "./SegmentDetails.css";

interface Props {
  bairroId: string;
  bairro: BairroSummary;
  /** Totais da cidade, para a participação do bairro. */
  summary: DataSummary;
  filter: CountFilter;
  /** Ex.: "em 2025"; vazio para todo o período. */
  periodLabel: string;
  onClose: () => void;
}

const PAGE = 5;

/** Resumo do bairro em foco, no mesmo formato do painel do trecho de rua. */
export function BairroDetails({
  bairroId,
  bairro,
  summary,
  filter,
  periodLabel,
  onClose,
}: Props) {
  const { total, byCategory, share } = useMemo(() => {
    const byCat = countsByCategory(
      bairro.counts,
      filter.yearIndex,
      CATEGORY_IDS.length,
    );
    const cats = CATEGORY_IDS.map((id, i) => ({
      id,
      n: filter.visible[i] ? byCat[i] : 0,
    }))
      .filter((c) => c.n > 0)
      .sort((a, b) => b.n - a.n);
    const n = cats.reduce((sum, c) => sum + c.n, 0);
    const city = sumCounts(summary.totals, filter);
    return { total: n, byCategory: cats, share: city > 0 ? n / city : null };
  }, [bairro, summary, filter]);

  const [shown, setShown] = useState(PAGE);
  const years = summary.years;
  const year = filter.yearIndex < 0 ? null : years[filter.yearIndex];
  const bairroIds = useMemo(() => [bairroId], [bairroId]);
  const { status, chunks } = useBairroCrimes(bairroIds, year);

  const [prevBairro, setPrevBairro] = useState(bairroId);
  if (prevBairro !== bairroId) {
    setPrevBairro(bairroId);
    setShown(PAGE);
  }

  const visibleCrimes = useMemo(() => {
    const prefix = year === null ? null : String(year);
    const visible = new Set(CATEGORY_IDS.filter((_, i) => filter.visible[i]));
    return chunks
      .flatMap((c) => [...c.values()].flat())
      .filter(
        (crime) =>
          visible.has(crime.category) &&
          (!prefix || crime.occurredAt.startsWith(prefix)),
      )
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }, [chunks, filter, year]);

  const top = byCategory[0]
    ? CATEGORY_BY_ID[byCategory[0].id].color
    : undefined;

  return (
    <aside
      className="panel segment-details"
      aria-labelledby="bairro-details-title"
      style={top ? ({ "--type-color": top } as CSSProperties) : undefined}
    >
      <header className="segment-details__head">
        <p className="eyebrow">Bairro</p>
        <DetailSizeButton />
        <button
          type="button"
          className="icon-btn icon-btn--ghost"
          onClick={onClose}
          aria-label={`Sair de ${bairro.name}`}
        >
          <CloseIcon />
        </button>
      </header>

      <div className="segment-details__body">
        <h2 id="bairro-details-title" className="segment-details__title">
          {bairro.name}
        </h2>
        <p className="segment-details__address">
          {formatDecimal(bairro.streetKm)} km de ruas
          {share !== null && (
            <>
              {" · "}
              {share > 0 && share < 0.0001
                ? "< 0,01"
                : formatDecimal(share * 100, 2)}
              % das ocorrências da cidade
            </>
          )}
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
              {bairro.streetKm > 0
                ? formatDecimal(total / bairro.streetKm)
                : "—"}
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
                    <CrimeItem key={c.id} crime={c} showAddress />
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
