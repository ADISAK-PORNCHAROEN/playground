import type { ComponentProps } from "react";

type FileInputProps = Omit<ComponentProps<"input">, "type" | "onChange"> & {
  onFileChange: (file: File | null) => void;
};

export function FileInput({ onFileChange, ...props }: FileInputProps) {
  return (
    <input
      {...props}
      type="file"
      onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
    />
  );
}
