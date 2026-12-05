"use client";

import { useState } from "react";
import { TextInput } from "@astryxdesign/core/TextInput";

/** A search field for a plain GET form: submits as `name`. */
export function SearchBox({ name, defaultValue = "", label, placeholder }: { name: string; defaultValue?: string; label: string; placeholder?: string }) {
  const [value, setValue] = useState(defaultValue);
  return <TextInput type="search" label={label} isLabelHidden htmlName={name} value={value} onChange={setValue} placeholder={placeholder} startIcon="search" width="100%" />;
}
