"use client";

import { useEffect, useState } from "react";
import { GuardrailList } from "./GuardrailBadge";
import type { GuardrailResult } from "../lib/types";

/** Candados de la marca en vivo mientras se escribe (solo lee; no guarda nada). */
export default function GuardrailsLive({
  brandId,
  text,
  accountIds,
  kind,
}: {
  brandId: string;
  text: string;
  accountIds: string[];
  kind?: string;
}) {
  const [result, setResult] = useState<GuardrailResult | null>(null);
  const [failed, setFailed] = useState(false);
  const accountsKey = accountIds.join(",");

  useEffect(() => {
    if (!brandId || !text.trim()) {
      setResult(null);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch("/api/guardrails/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brand_id: brandId, text, account_ids: accountsKey ? accountsKey.split(",") : [], kind }),
        signal: ctrl.signal,
      })
        .then((r) => (r.ok ? (r.json() as Promise<{ guardrails: GuardrailResult }>) : Promise.reject(new Error())))
        .then((d) => {
          setResult(d.guardrails);
          setFailed(false);
        })
        .catch((e: unknown) => {
          if ((e as Error)?.name !== "AbortError") setFailed(true);
        });
    }, 500);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [brandId, text, accountsKey, kind]);

  if (failed) return <p className="text-xs text-stone-500">No se pudieron revisar los candados de la marca.</p>;
  if (!result) return null;
  const grave = result.blocking;
  return (
    <div className={`rounded-md border p-2 ${grave ? "border-red-200 bg-red-50" : "border-stone-200 bg-white"}`}>
      <p className="text-xs font-semibold text-stone-700">
        Candados de la marca: {result.score}/10{grave ? " · con esto no se puede aprobar" : ""}
      </p>
      <div className="mt-1">
        <GuardrailList issues={result.issues} />
      </div>
    </div>
  );
}
