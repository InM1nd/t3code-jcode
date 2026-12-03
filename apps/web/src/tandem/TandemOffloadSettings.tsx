import {
  describeOffloadLaunch,
  type OffloadProjectProfile,
  resolveOffloadLaunchTarget,
} from "@t3tools/contracts";
import { useGT } from "gt-react";

import {
  useOptionalSettingsScope,
  useSettingsScope,
} from "~/components/settings/SettingsScopeContext";
import { SettingsRow, SettingsSection } from "~/components/settings/settingsLayout";
import {
  useScopedSettings,
  useUpdateScopedSettings,
} from "~/components/settings/useScopedSettings";
import { DraftInput } from "~/components/ui/draft-input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { useEnvironments } from "~/state/environments";

import { replaceOrRemoveAt, setProfileField } from "./offloadSettings";

const SETTING_KEYS = ["projectOffload"] as const;

// Fork: protected checkouts and per-project offload; enforced in apps/server/src/fork/protectedPaths.ts.
function TandemOffloadSettingsContent() {
  const gt = useGT();
  const { scope } = useSettingsScope();
  const settings = useScopedSettings((all) => all.projectOffload);
  const updateSettings = useUpdateScopedSettings();
  const { environments } = useEnvironments();
  if (scope.kind === "project" || scope.kind === "checkout") return null;
  if (scope.environmentIds.length !== 1) {
    return (
      <SettingsSection id="worktree-offload" title={gt("Protected checkouts")}>
        <SettingsRow
          title={gt("Choose one environment to edit its protected checkouts and offload profiles.")}
        />
      </SettingsSection>
    );
  }
  const { protectedPaths, projectProfiles } = settings;
  const savePaths = (next: ReadonlyArray<string>) =>
    updateSettings({ projectOffload: { protectedPaths: next } });
  const saveProfiles = (next: ReadonlyArray<OffloadProjectProfile>) =>
    updateSettings({ projectOffload: { projectProfiles: next } });

  return (
    <>
      <SettingsSection id="worktree-offload" title={gt("Protected checkouts")}>
        <SettingsRow
          serverScoped
          settingKeys={SETTING_KEYS}
          title={gt("Protected checkouts")}
          description={gt(
            "Agents cannot start threads in these folders or anything inside them. New worktrees of the same repository are still allowed. Clear a path to remove it.",
          )}
        >
          <div className="mt-3 flex flex-col gap-2">
            {[...protectedPaths, ""].map((path, index) => (
              <DraftInput
                // oxlint-disable-next-line react/no-array-index-key -- paths are edited in place; the index is the identity.
                key={`${index}:${path}`}
                nativeInput
                size="sm"
                aria-label={gt("Protected folder")}
                placeholder="/home/me/code/app"
                autoCapitalize="none"
                spellCheck={false}
                value={path}
                onCommit={(next) => savePaths(replaceOrRemoveAt(protectedPaths, index, next))}
              />
            ))}
          </div>
        </SettingsRow>
      </SettingsSection>
      <SettingsSection id="worktree-offload-profiles" title={gt("Offload profiles")}>
        <SettingsRow
          serverScoped
          settingKeys={SETTING_KEYS}
          title={gt("Offload profiles")}
          description={gt(
            "Where isolated tasks for a project run. Match a project by its ID or repository, such as github.com/owner/repo. Clear the project to remove a profile.",
          )}
        >
          <div className="mt-3 flex flex-col gap-4">
            {projectProfiles.map((profile, index) => {
              const target = resolveOffloadLaunchTarget(profile);
              const save = (field: Parameters<typeof setProfileField>[2], value: unknown) =>
                saveProfiles(setProfileField(projectProfiles, index, field, value));
              return (
                <div
                  // oxlint-disable-next-line react/no-array-index-key -- profiles are edited in place; the index is the identity.
                  key={`${index}:${profile.projectKey}`}
                  className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2"
                >
                  <DraftInput
                    nativeInput
                    size="sm"
                    aria-label={gt("Project ID or repository")}
                    placeholder={gt("Project ID or repository")}
                    spellCheck={false}
                    value={profile.projectKey}
                    onCommit={(next) => save("projectKey", next)}
                  />
                  <Select
                    value={profile.preferredEnvironmentId ?? null}
                    onValueChange={(next) => save("preferredEnvironmentId", next)}
                  >
                    <SelectTrigger size="sm" aria-label={gt("Environment")}>
                      <SelectValue>
                        {(selected: string | null) =>
                          environments.find((env) => env.environmentId === selected)?.label ??
                          selected ??
                          gt("Choose an environment")
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup alignItemWithTrigger={false}>
                      {environments.map((env) => (
                        <SelectItem key={env.environmentId} value={env.environmentId}>
                          {env.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                  <DraftInput
                    nativeInput
                    size="sm"
                    aria-label={gt("Remote project ID")}
                    placeholder={gt("Remote project ID")}
                    spellCheck={false}
                    value={profile.remoteProjectId ?? ""}
                    onCommit={(next) => save("remoteProjectId", next)}
                  />
                  <DraftInput
                    nativeInput
                    size="sm"
                    aria-label={gt("Remote checkout path")}
                    placeholder={gt("Remote checkout path")}
                    autoCapitalize="none"
                    spellCheck={false}
                    value={profile.remoteWorkspaceRoot ?? ""}
                    onCommit={(next) => save("remoteWorkspaceRoot", next)}
                  />
                  <label className="flex items-center gap-2 text-sm sm:col-span-2">
                    <Switch
                      checked={profile.defaultWorktree !== false}
                      onCheckedChange={(next) => save("defaultWorktree", next)}
                    />
                    {gt("New worktree from origin/main")}
                  </label>
                  {target !== null && (
                    <code className="break-all text-muted-foreground text-xs sm:col-span-2">
                      {describeOffloadLaunch(target)}
                    </code>
                  )}
                </div>
              );
            })}
            <DraftInput
              key={projectProfiles.length}
              nativeInput
              size="sm"
              aria-label={gt("Project ID or repository")}
              placeholder={gt("Project ID or repository")}
              spellCheck={false}
              value=""
              onCommit={(next) => {
                if (next.trim() !== "")
                  saveProfiles([...projectProfiles, { projectKey: next.trim() }]);
              }}
            />
          </div>
        </SettingsRow>
      </SettingsSection>
    </>
  );
}

export function TandemOffloadSettings() {
  const settingsScope = useOptionalSettingsScope();
  if (settingsScope === null) return null;
  return <TandemOffloadSettingsContent />;
}
