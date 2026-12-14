import type { ReactNode } from "react";

export function DecisionChartFrame({
  titleId,
  title,
  periodLine,
  chartLabel,
  empty,
  emptyMessage,
  tableCaption,
  tableHead,
  tableRows,
  interactive = false,
  span,
  children,
}: {
  titleId: string;
  title: string;
  periodLine: string;
  chartLabel: string;
  empty: boolean;
  emptyMessage: string;
  tableCaption: string;
  tableHead: string[];
  tableRows: string[][];
  /** A single image role would hide individually focusable marks. */
  interactive?: boolean;
  span: "col-6" | "col-12";
  children: ReactNode;
}) {
  return (
    <div className={span}>
      <section aria-labelledby={titleId} className="decision-chart-card">
        <h3 id={titleId} className="decision-chart-card__title">
          {title}
        </h3>
        <p className="decision-chart-card__period">{periodLine}</p>
        {empty ? (
          <p className="decision-chart-card__empty">{emptyMessage}</p>
        ) : (
          <div role={interactive ? "group" : "img"} aria-label={chartLabel} className="decision-chart">
            {children}
          </div>
        )}
        <div className="sr-only">
          <table>
            <caption>{tableCaption}</caption>
            <thead>
              <tr>
                {tableHead.map((head) => (
                  <th key={head} scope="col">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableRows.map((row, index) => (
                <tr key={`${row[0]}-${index}`}>
                  {row.map((cell, cellIndex) => interactive && cellIndex === 0 ? (
                    <th key={cellIndex} scope="row">{cell}</th>
                  ) : (
                    <td key={cellIndex}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
