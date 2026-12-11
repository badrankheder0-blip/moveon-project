"use client";

import type { CustomerType } from "@mon/client";
import { useId } from "react";

import { useAccountText } from "./AccountShell";

export function AccountTypeFields({
  value,
  onChange,
}: {
  value: CustomerType | "";
  onChange: (type: CustomerType) => void;
}) {
  const tx = useAccountText();
  const name = useId();
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
      <legend className="mb-2 text-sm font-semibold">{tx("signupAccountType")}</legend>
      <div className="grid grid-cols-2 gap-2">
        {(["private", "business"] as const).map((type) => (
          <label key={type} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border-default px-3 py-2 text-sm has-[:checked]:border-brand-red">
            <input type="radio" name={name} value={type} checked={value === type} onChange={() => onChange(type)} required className="accent-brand-red" />
            {tx(type === "private" ? "pfPrivate" : "pfBusiness")}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
