import { useId, type ReactNode } from "react";
import { DetailField } from "../layout/Page";

export interface FactField {
  label: string;
  /** Short name used in the group's "Not provided" line. */
  short: string;
  /** `null` folds the field into the "Not provided" line. */
  value: ReactNode | null;
}

export interface FactGroupProps {
  title: string;
  fields: FactField[];
  /** Optional control in the group header, e.g. a request button. */
  action?: ReactNode;
  /** Extra rows shown after the fields, such as map links. */
  children?: ReactNode;
}

/** One labelled group of field facts; empty fields fold into one muted line. */
export function FactGroup({ title, fields, action, children }: FactGroupProps) {
  const headingId = useId();
  const present = fields.filter((field) => field.value !== null);
  const missing = fields.filter((field) => field.value === null).map((field) => field.short);

  return (
    <section className="fact-group" aria-labelledby={headingId}>
      <div className="fact-group__header">
        <h3 id={headingId}>{title}</h3>
        {action ? <div className="fact-group__action">{action}</div> : null}
      </div>
      {present.length > 0 ? (
        <dl className="fact-group__list">
          {present.map((field) => <DetailField key={field.label} label={field.label}>{field.value}</DetailField>)}
        </dl>
      ) : null}
      {children}
      {missing.length > 0 ? <p className="fact-group__missing">Not provided: {missing.join(", ")}</p> : null}
    </section>
  );
}

/**
 * Crop facts. `action` is the slot for the reviewer's "Ask reporter" control;
 * it renders in the group header and nothing when omitted.
 */
export function CropFactsGroup(props: Omit<FactGroupProps, "title">) {
  return <FactGroup title="Crop" {...props} />;
}
