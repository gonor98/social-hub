import type { GuardrailIssue } from "../lib/types";

/** Puntaje de los candados de la marca (0-10) con la lista de problemas. */
export function GuardrailBadge({
  score,
  issues,
  showList = false,
}: {
  score: number | null | undefined;
  issues: GuardrailIssue[] | undefined;
  showList?: boolean;
}) {
  if (score === null || score === undefined) return null;
  const list = issues ?? [];
  const grave = list.some((i) => i.severity === "grave");
  const color = grave
    ? "bg-red-100 text-red-900"
    : list.length
      ? "bg-amber-100 text-amber-900"
      : "bg-emerald-100 text-emerald-900";
  return (
    <span className="inline-flex flex-col gap-1">
      <span
        className={`rounded-full px-2 py-0.5 text-xs font-medium ${color}`}
        title={list.map((i) => i.message).join("\n") || "Sin problemas"}
      >
        Candados {score}/10{grave ? " · no se puede aprobar" : ""}
      </span>
      {showList && list.length > 0 && <GuardrailList issues={list} />}
    </span>
  );
}

export function GuardrailList({ issues }: { issues: GuardrailIssue[] }) {
  if (issues.length === 0) {
    return <p className="text-xs text-emerald-800">Sin problemas con los candados de la marca.</p>;
  }
  return (
    <ul className="space-y-1 text-xs">
      {issues.map((i, n) => (
        <li key={`${i.code}-${n}`} className={i.severity === "grave" ? "text-red-800" : "text-amber-800"}>
          <span className="font-semibold">{i.severity === "grave" ? "Grave" : "Aviso"}:</span> {i.message}
        </li>
      ))}
    </ul>
  );
}

/** Marca visible de que el texto lo hizo una IA (y con qué). */
export function AiBadge({ provider, model }: { provider?: string | null; model?: string | null }) {
  const label =
    provider === "plantilla" ? "Plantilla (sin IA)" : provider ? `Hecho con IA · ${provider}` : "Hecho con IA";
  return (
    <span
      className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-900"
      title={model ? `Modelo: ${model}` : undefined}
    >
      {label}
    </span>
  );
}
