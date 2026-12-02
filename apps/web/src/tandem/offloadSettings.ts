import { EnvironmentId, type OffloadProjectProfile, ProjectId } from "@t3tools/contracts";

/** Replaces the entry at `index` (or appends past the end); a blank value removes it. */
export function replaceOrRemoveAt(
  entries: ReadonlyArray<string>,
  index: number,
  next: string,
): ReadonlyArray<string> {
  const value = next.trim();
  if (index >= entries.length) return value === "" ? entries : [...entries, value];
  return value === ""
    ? entries.filter((_, at) => at !== index)
    : entries.map((entry, at) => (at === index ? value : entry));
}

type ProfileField = keyof OffloadProjectProfile;

function withField(
  profile: OffloadProjectProfile,
  field: ProfileField,
  value: unknown,
): OffloadProjectProfile {
  const { [field]: _previous, ...rest } = profile;
  const base = { ...rest, projectKey: profile.projectKey };
  if (field === "defaultWorktree")
    return value === false ? { ...base, defaultWorktree: false } : base;
  const text = typeof value === "string" ? value.trim() : "";
  if (field === "projectKey") return { ...base, projectKey: text };
  if (text === "") return base;
  if (field === "preferredEnvironmentId")
    return { ...base, preferredEnvironmentId: EnvironmentId.make(text) };
  if (field === "remoteProjectId") return { ...base, remoteProjectId: ProjectId.make(text) };
  return { ...base, remoteWorkspaceRoot: text };
}

/** Sets one field of a profile; clearing its project removes the profile, clearing another field drops it. */
export function setProfileField(
  profiles: ReadonlyArray<OffloadProjectProfile>,
  index: number,
  field: ProfileField,
  value: unknown,
): ReadonlyArray<OffloadProjectProfile> {
  const profile = profiles[index];
  if (profile === undefined) return profiles;
  if (field === "projectKey" && (typeof value !== "string" || value.trim() === "")) {
    return profiles.filter((_, at) => at !== index);
  }
  return profiles.map((entry, at) => (at === index ? withField(profile, field, value) : entry));
}
