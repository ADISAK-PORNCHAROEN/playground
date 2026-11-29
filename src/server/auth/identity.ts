export type OwnerSubject = string & { readonly __ownerSubject: unique symbol };

export type Owner = Readonly<{ subject: OwnerSubject }>;

export function parseOwnerSubject(value: unknown): OwnerSubject | null {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 255 ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return null;
  }

  return value as OwnerSubject;
}

export function ownerForSubject(
  subject: unknown,
  configuredOwnerSubject: unknown,
): Owner | null {
  const parsedSubject = parseOwnerSubject(subject);
  const ownerSubject = parseOwnerSubject(configuredOwnerSubject);

  if (!parsedSubject || !ownerSubject || parsedSubject !== ownerSubject) {
    return null;
  }

  return { subject: ownerSubject };
}

export function isOwnerEnforcementEnabled(value: unknown): boolean {
  return value === "true";
}
