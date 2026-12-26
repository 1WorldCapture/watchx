import type { TopicSpec } from "@watchx/shared";
import { Fragment } from "react";
import { formatCadence } from "@watchx/client";
import { Tag } from "./ui";

export function SpecFields({ spec, preview, showCadence }: {
  spec: TopicSpec;
  preview?: boolean;
  showCadence?: boolean;
}) {
  const groups = [
    { label: "关注对象", kind: "entity", values: spec.entities },
    { label: "关键词", kind: "keyword", values: preview ? spec.keywords.slice(0, 6) : spec.keywords },
    { label: "排除", kind: "exclude", values: spec.exclusions },
  ] as const;
  return (
    <dl className="mt-3 grid grid-cols-[64px_1fr] gap-x-3 gap-y-2 text-body-sm">
      {groups.map(({ label, kind, values }) => values.length > 0 && (
        <Fragment key={kind}>
          <dt className="text-fg-3">{label}</dt>
          <dd className="flex flex-wrap gap-1.5">
            {values.map((value) => (
              <Tag key={value} kind={kind}>{kind === "keyword" ? "#" : ""}{value}</Tag>
            ))}
          </dd>
        </Fragment>
      ))}
      {showCadence && (
        <>
          <dt className="text-fg-3">周期</dt>
          <dd className="text-fg">{formatCadence(spec.cadenceMinutes)}</dd>
        </>
      )}
      <dt className="text-fg-3">何时汇报</dt>
      <dd className="text-fg-2">{spec.updateCriteria}</dd>
    </dl>
  );
}
