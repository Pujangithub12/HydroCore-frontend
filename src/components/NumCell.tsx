/** A number cell of an editable sheet: blank stays blank (undefined), not 0. */
export default function NumCell({
  value,
  onChange,
  label,
  invalid,
  placeholder,
  title,
}: {
  value?: number;
  onChange: (v: number | undefined) => void;
  label: string;
  invalid?: string;
  placeholder?: string;
  title?: string;
}) {
  return (
    <input
      className={`rb-in num ${invalid ? "rb-bad" : ""}`}
      title={invalid ?? title}
      type="number"
      step="any"
      aria-label={label}
      placeholder={placeholder}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
    />
  );
}
