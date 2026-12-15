export type Field = {
  id: string;
  type: "text" | "markdown" | "email" | "select" | "boolean" | "file";
  label: string;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  options?: string[];
  help?: string;
};
export type FieldErrors = Record<string, string>;

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/** Server-side validation. Returns cleaned values or errors. Unknown fields are dropped. */
export function validateFields(fields: Field[], input: Record<string, unknown>): { values: Record<string, string | boolean>; errors: FieldErrors } {
  const values: Record<string, string | boolean> = {};
  const errors: FieldErrors = {};
  for (const f of fields) {
    if (f.type === "file") continue;
    const raw = input[f.id];
    if (f.type === "boolean") {
      if (raw !== undefined && typeof raw !== "boolean") errors[f.id] = "Must be true or false.";
      else if (f.required && raw !== true) errors[f.id] = `${f.label} is required.`;
      else values[f.id] = raw === true;
      continue;
    }
    if (raw !== undefined && typeof raw !== "string") { errors[f.id] = "Invalid value."; continue; }
    const v = (raw ?? "").trim();
    if (!v) { if (f.required) errors[f.id] = `${f.label} is required.`; continue; }
    if (f.minLength && v.length < f.minLength) errors[f.id] = `${f.label} must be at least ${f.minLength} characters.`;
    else if (f.maxLength && v.length > f.maxLength) errors[f.id] = `${f.label} must be at most ${f.maxLength} characters.`;
    else if (f.type === "email" && !EMAIL_RE.test(v)) errors[f.id] = "Enter a valid email address.";
    else if (f.type === "select" && !f.options?.includes(v)) errors[f.id] = "Choose one of the listed options.";
    else if (f.type === "text" && /[\r\n]/.test(v)) errors[f.id] = "Must be a single line.";
    else values[f.id] = v;
  }
  return { values, errors };
}
