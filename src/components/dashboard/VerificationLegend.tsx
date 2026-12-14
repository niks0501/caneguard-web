import type { VerificationOutcomeSplit } from "../../domain/dashboard.types";
import { sourceCopy } from "./chartCopy";
import { verificationLabels } from "./verificationLegendData";

export function VerificationLegend({ outcome, period }: {
  outcome: VerificationOutcomeSplit;
  period: string;
}) {
  const copy = sourceCopy.verification;
  return (
    <section className="col-12 decision-chart-card" aria-labelledby="verification-outcomes">
      <h3 id="verification-outcomes" className="decision-chart-card__title">{copy.title}</h3>
      <p className="decision-chart-card__period">{period}</p>
      <ul className="verification-outcomes" aria-labelledby="verification-outcomes" aria-description={copy.help}>
        {Object.entries(verificationLabels).map(([key, label]) => (
          <li key={key}>
            <strong>{outcome[key as keyof VerificationOutcomeSplit]}</strong>
            <span>{label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
