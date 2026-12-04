import type { ReactNode } from "react";
import type { Post } from "../lib/types";
import StatusBadge from "./StatusBadge";
import { AiBadge, GuardrailBadge } from "./GuardrailBadge";

const KIND_LABELS: Record<string, string> = {
  post: "Publicación",
  carousel: "Carrusel",
  story: "Historia",
  short: "Short",
  video: "Video largo",
};

function formatDate(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString("es-MX");
}

interface PostCardProps {
  post: Post;
  brandName?: string;
  children?: ReactNode;
}

export default function PostCard({ post, brandName, children }: PostCardProps) {
  return (
    <article className="rounded-lg border border-stone-300 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={post.status} />
        <span className="text-xs font-medium text-stone-500">
          {KIND_LABELS[post.kind] ?? post.kind}
        </span>
        {brandName && (
          <span className="text-xs text-stone-500">· {brandName}</span>
        )}
        {post.approved ? (
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900">
            Aprobado por Gonzalo
          </span>
        ) : (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
            Sin aprobar — no se publica
          </span>
        )}
        {post.ai_generated && <AiBadge provider={post.ai_provider} model={post.ai_model} />}
        <GuardrailBadge score={post.guardrail_score} issues={post.guardrail_issues} />
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm text-stone-800">
        {post.text || "(sin texto)"}
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-1 text-xs text-stone-500 sm:grid-cols-4">
        <div>
          <dt className="font-medium">{post.status === "draft" ? "Fecha propuesta" : "Programado"}</dt>
          <dd>{formatDate(post.scheduled_at)}</dd>
        </div>
        <div>
          <dt className="font-medium">Publicado</dt>
          <dd>{formatDate(post.published_at)}</dd>
        </div>
        <div>
          <dt className="font-medium">Cuentas</dt>
          <dd>{post.account_ids.length}</dd>
        </div>
        <div>
          <dt className="font-medium">Medios</dt>
          <dd>{post.media_ids.length}</dd>
        </div>
      </dl>
      {post.guardrail_issues && post.guardrail_issues.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs">
          {post.guardrail_issues.map((i, n) => (
            <li key={`${i.code}-${n}`} className={i.severity === "grave" ? "text-red-800" : "text-amber-800"}>
              {i.severity === "grave" ? "Grave" : "Aviso"}: {i.message}
            </li>
          ))}
        </ul>
      )}
      {post.ai_notes && (
        <details className="mt-2 text-xs text-stone-600">
          <summary className="cursor-pointer">Notas de la IA</summary>
          <p className="mt-1 whitespace-pre-wrap">{post.ai_notes}</p>
        </details>
      )}
      {post.error && (
        <p className="mt-2 rounded bg-red-50 px-2 py-1 text-xs text-red-800">
          Error: {post.error}
        </p>
      )}
      {children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}
    </article>
  );
}
