"use client";

import type { Brand } from "../lib/types";

interface BrandPickerProps {
  brands: Brand[];
  value: string;
  onChange: (brandId: string) => void;
  label?: string;
  allowEmpty?: boolean;
  emptyLabel?: string;
}

/** Selector de marca. En compositor, cola y repurposing la marca es obligatoria. */
export default function BrandPicker({
  brands,
  value,
  onChange,
  label = "Marca",
  allowEmpty = true,
  emptyLabel = "Elige una marca",
}: BrandPickerProps) {
  return (
    <label className="block text-sm font-medium text-stone-700">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 block w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-stone-900"
      >
        {allowEmpty && <option value="">{emptyLabel}</option>}
        {brands.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </select>
    </label>
  );
}
