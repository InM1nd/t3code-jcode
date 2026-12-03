import type { CacheGuardMode } from "@t3tools/contracts";
import { msg, useGT, useMessages } from "gt-react";

import { ScopedSwitch } from "~/components/settings/ScopedSwitch";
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

import { parseCacheGuardCount } from "./cacheGuard";

const MODE_LABELS: Record<CacheGuardMode, string> = {
  warn: msg("Warn only"),
  warmPing: msg("Keep the cache warm"),
  promptHandoff: msg("Ask for a handoff"),
};
const MODES = Object.keys(MODE_LABELS) as ReadonlyArray<CacheGuardMode>;

// Fork: see apps/server/src/fork/CacheGuardService.ts.
function TandemCacheGuardSettingsContent() {
  const gt = useGT();
  const messages = useMessages();
  const { scope } = useSettingsScope();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  if (scope.kind === "project" || scope.kind === "checkout") return null;
  const cacheGuard = settings.cacheGuard;

  return (
    <SettingsSection id="cache-guard" title={gt("Cache Guard")}>
      <SettingsRow
        serverScoped
        settingKeys={["cacheGuard"]}
        title={gt("Guard large idle Claude threads")}
        description={gt(
          "Coming back to a large Claude thread after its prompt cache expires rewrites the whole cache. Cache Guard lists those threads in Agent control before that happens, and can act on its own.",
        )}
        control={
          <ScopedSwitch
            settingKeys={["cacheGuard"]}
            aria-label={gt("Guard large idle Claude threads")}
            checked={cacheGuard.enabled}
            onCheckedChange={(next) => updateSettings({ cacheGuard: { enabled: next } })}
          />
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["cacheGuard"]}
        title={gt("Before the cache expires")}
        description={gt(
          "Keeping it warm sends a one-word message. Asking for a handoff has Claude summarize the work for a fresh thread. Neither runs when idle compaction is set to before the cache expires.",
        )}
        control={
          <Select
            value={cacheGuard.mode}
            onValueChange={(value) => {
              const mode = MODES.find((candidate) => candidate === value);
              if (mode) updateSettings({ cacheGuard: { mode } });
            }}
          >
            <SelectTrigger
              size="sm"
              className="w-full sm:w-56"
              aria-label={gt("Before the cache expires")}
            >
              <SelectValue>
                {(value: string | null) =>
                  value !== null && MODES.includes(value as CacheGuardMode)
                    ? messages(MODE_LABELS[value as CacheGuardMode])
                    : undefined
                }
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {MODES.map((mode) => (
                <SelectItem hideIndicator key={mode} value={mode}>
                  {messages(MODE_LABELS[mode])}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["cacheGuard"]}
        title={gt("Minimum context")}
        description={gt("Threads below this many tokens are cheap to reload and are left alone.")}
        control={
          <DraftInput
            nativeInput
            size="sm"
            className="w-full sm:w-32"
            inputMode="numeric"
            aria-label={gt("Minimum context")}
            value={String(cacheGuard.minContextTokens)}
            onCommit={(next) => {
              const minContextTokens = parseCacheGuardCount(next);
              if (minContextTokens !== null) updateSettings({ cacheGuard: { minContextTokens } });
            }}
          />
        }
      />
      <SettingsRow
        serverScoped
        settingKeys={["cacheGuard"]}
        title={gt("Pings in a row")}
        description={gt(
          "The most warm pings an idle thread gets before Cache Guard lets the cache expire. Your next message resets the count.",
        )}
        control={
          <DraftInput
            nativeInput
            size="sm"
            className="w-full sm:w-32"
            inputMode="numeric"
            aria-label={gt("Pings in a row")}
            value={String(cacheGuard.maxConsecutivePings)}
            onCommit={(next) => {
              const maxConsecutivePings = parseCacheGuardCount(next);
              if (maxConsecutivePings !== null) {
                updateSettings({ cacheGuard: { maxConsecutivePings } });
              }
            }}
          />
        }
      />
    </SettingsSection>
  );
}

export function TandemCacheGuardSettings() {
  const settingsScope = useOptionalSettingsScope();
  if (settingsScope === null) return null;
  return <TandemCacheGuardSettingsContent />;
}
