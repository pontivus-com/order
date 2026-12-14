// Dependency-free installer and runtime OpenCode version policy.
// OpenCode releases weekly; exact-version admission would make every upstream
// release a governed dependency change. Admit the audited 2.x family at or
// above the certified baseline and record the actually observed version in
// readiness/certification evidence. Relied-upon capabilities are re-proved at
// runtime (authenticated server info, session identity and permission rules),
// so a newer family member is never assumed compatible from its number alone.
export const openCodeVersionPolicy = {
  familyMajor: 2,
  baseline: [2, 4, 4] as const,
  label: "OpenCode 2.x >= 2.4.4",
} as const;

type OpenCodeSemver = readonly [number, number, number];

export const parseOpenCodeVersion = (value: string): OpenCodeSemver | null => {
  const match = /^(?:opencode v)?(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])];
};

export const isSupportedOpenCodeVersion = (value: string): boolean => {
  const parsed = parseOpenCodeVersion(value);
  if (parsed === null || parsed[0] !== openCodeVersionPolicy.familyMajor) return false;
  const baseline = openCodeVersionPolicy.baseline;
  for (let index = 0; index < baseline.length; index += 1) {
    if (parsed[index]! > baseline[index]) return true;
    if (parsed[index]! < baseline[index]) return false;
  }
  return true;
};

