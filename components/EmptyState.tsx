import Link from "next/link";

interface EmptyStateProps {
  title: string;
  description?: string;
  href?: string;
  actionLabel?: string;
}

export default function EmptyState({
  title,
  description,
  href,
  actionLabel,
}: EmptyStateProps) {
  return (
    <div className="rounded-lg border border-dashed border-stone-300 bg-white p-6 text-center">
      <p className="font-medium text-stone-800">{title}</p>
      {description && (
        <p className="mx-auto mt-1 max-w-md text-sm text-stone-500">
          {description}
        </p>
      )}
      {href && actionLabel && (
        <Link
          href={href}
          className="mt-3 inline-block rounded-md bg-stone-900 px-4 py-2 text-sm font-medium text-white"
        >
          {actionLabel}
        </Link>
      )}
    </div>
  );
}
