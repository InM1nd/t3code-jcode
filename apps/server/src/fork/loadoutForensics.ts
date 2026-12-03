// @effect-diagnostics nodeBuiltinImport:off - sha256 of the rates file, as usageTranscriptReader does.
/**
 * Fork: runs the optional local `loadout check --json` and `cost-forensics --json` CLIs on demand.
 * Only those two read-only commands are ever spawned, never `loadout apply`/`revert`. A missing
 * binary, timeout, or unreadable output becomes a result field, never a failed RPC.
 */
import * as NodeCrypto from "node:crypto";

import {
  CostForensicsReport,
  LOADOUT_FORENSICS_WS_METHODS,
  LoadoutCheckReport,
  type CostForensicsInput,
  type CostForensicsResult,
  type LoadoutCheckInput,
  type LoadoutCheckResult,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../config.ts";
import * as ProcessRunner from "../processRunner.ts";

const LOADOUT_TIMEOUT_MS = 5_000;
const COST_FORENSICS_TIMEOUT_MS = 10_000;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

export interface ToolRunOutput {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number | null;
  readonly timedOut: boolean;
}

export interface LoadoutForensicsDeps {
  /** Absolute path of an executable on PATH or in `~/.local/bin`, else null. */
  readonly which: (name: string) => Effect.Effect<string | null>;
  /** Resolves null when the process could not start. */
  readonly run: (input: {
    readonly command: string;
    readonly args: ReadonlyArray<string>;
    readonly cwd: string;
    readonly timeoutMs: number;
  }) => Effect.Effect<ToolRunOutput | null>;
  /** This server's cached LiteLLM rates file, when it exists. */
  readonly readRates: Effect.Effect<{ readonly path: string; readonly sha256: string } | null>;
  readonly findSessionTranscript: (
    sessionId: string,
    projectPath: string | undefined,
  ) => Effect.Effect<string | null>;
  readonly claudeProjectsDir: string;
  readonly homeDir: string;
}

export class LoadoutForensics extends Context.Service<
  LoadoutForensics,
  {
    readonly checkLoadout: (input: LoadoutCheckInput) => Effect.Effect<LoadoutCheckResult>;
    readonly analyzeCostForensics: (
      input: CostForensicsInput,
    ) => Effect.Effect<CostForensicsResult>;
  }
>()("t3/fork/loadoutForensics") {}

const decodeLoadoutReport = Schema.decodeUnknownEffect(Schema.fromJsonString(LoadoutCheckReport));
const decodeCostReport = Schema.decodeUnknownEffect(Schema.fromJsonString(CostForensicsReport));

/** Claude Code's `~/.claude/projects` directory name for a workspace path. */
export const claudeProjectSlug = (projectPath: string) => projectPath.replace(/[^A-Za-z0-9]/g, "-");

const failureMessage = (tool: string, output: ToolRunOutput) => {
  if (output.timedOut) return `${tool} timed out`;
  const line = output.stderr
    .split("\n")
    .map((part) => part.trim())
    .find((part) => part.length > 0);
  return line ? line.slice(0, 240) : `${tool} returned unreadable output (exit ${output.code})`;
};

/**
 * Runs `tool` and decodes its stdout. `loadout check` exits 1/2/3 for error/drift/over_budget
 * while still printing a full report, so stdout is decoded whatever the exit code.
 */
const runAndDecode = <A>(
  deps: LoadoutForensicsDeps,
  tool: string,
  input: Parameters<LoadoutForensicsDeps["run"]>[0],
  decode: (stdout: string) => Effect.Effect<A, Schema.SchemaError>,
) =>
  deps.run(input).pipe(
    Effect.flatMap((output) =>
      output === null
        ? Effect.succeed({ error: `${tool} could not start` } as const)
        : output.timedOut
          ? Effect.succeed({ error: failureMessage(tool, output) } as const)
          : decode(output.stdout).pipe(
              Effect.map((report) => ({ report }) as const),
              Effect.orElseSucceed(() => ({ error: failureMessage(tool, output) }) as const),
            ),
    ),
  );

export const makeLoadoutForensics = (deps: LoadoutForensicsDeps) =>
  LoadoutForensics.of({
    checkLoadout: Effect.fn("LoadoutForensics.checkLoadout")(function* (input) {
      const binaryPath = yield* deps.which("loadout");
      if (binaryPath === null) return { available: false };
      const args = ["check", "--json"];
      if (input.projectPath) args.push(`--project=${input.projectPath}`);
      if (input.host) args.push(`--host=${input.host}`);
      // `loadout check` reads `./loadout.toml`, so a project's own manifest applies there.
      const outcome = yield* runAndDecode(
        deps,
        "loadout",
        {
          command: binaryPath,
          args,
          cwd: input.projectPath ?? deps.homeDir,
          timeoutMs: LOADOUT_TIMEOUT_MS,
        },
        decodeLoadoutReport,
      );
      return { available: true, binaryPath, ...outcome };
    }),

    analyzeCostForensics: Effect.fn("LoadoutForensics.analyzeCostForensics")(function* (input) {
      const binaryPath = yield* deps.which("cost-forensics");
      if (binaryPath === null) return { available: false, ratesMismatch: false };
      const rates = yield* deps.readRates;
      const ratesArgs = rates ? [`--rates=${rates.path}`] : [];
      let args: Array<string>;
      if (input.sessionId) {
        const transcript = yield* deps.findSessionTranscript(input.sessionId, input.projectPath);
        if (transcript === null) {
          return {
            available: true,
            ratesMismatch: false,
            error: "No Claude transcript found for this session",
          };
        }
        args = ["session", transcript, "--json", "--top=1", ...ratesArgs];
      } else {
        args = ["analyze", "--json", "--top=1", `--since=${input.since ?? "7d"}`, ...ratesArgs];
        if (input.projectPath) {
          args.push(`--path=${deps.claudeProjectsDir}/${claudeProjectSlug(input.projectPath)}`);
        }
      }
      const outcome = yield* runAndDecode(
        deps,
        "cost-forensics",
        { command: binaryPath, args, cwd: deps.homeDir, timeoutMs: COST_FORENSICS_TIMEOUT_MS },
        decodeCostReport,
      );
      return {
        available: true,
        ratesMismatch:
          rates !== null && "report" in outcome && outcome.report.rates.sha256 !== rates.sha256,
        ...outcome,
      };
    }),
  });

export const layer = Layer.effect(
  LoadoutForensics,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const config = yield* ServerConfig.ServerConfig;
    const runner = yield* ProcessRunner.ProcessRunner;
    const homeDir = yield* HostProcess.HomeDirectory;
    const platform = yield* HostProcess.Platform;
    const env = yield* HostProcess.Environment;
    const claudeProjectsDir = path.join(homeDir, ".claude", "projects");
    const ratesPath = path.join(config.stateDir, "usage-model-rates.json");

    const isExecutable = (candidate: string) =>
      fs.stat(candidate).pipe(
        Effect.map(
          (info) => info.type === "File" && (platform === "win32" || (info.mode & 0o111) !== 0),
        ),
        Effect.orElseSucceed(() => false),
      );

    const which = Effect.fn("LoadoutForensics.which")(function* (name: string) {
      const dirs = [
        ...(env.PATH ?? "").split(platform === "win32" ? ";" : ":").filter(Boolean),
        path.join(homeDir, ".local", "bin"),
      ];
      const file = platform === "win32" ? `${name}.exe` : name;
      for (const dir of dirs) {
        const candidate = path.join(dir, file);
        if (yield* isExecutable(candidate)) return candidate;
      }
      return null;
    });

    const exists = (file: string) => fs.exists(file).pipe(Effect.orElseSucceed(() => false));

    return makeLoadoutForensics({
      which,
      run: (input) =>
        runner
          .run({
            command: input.command,
            args: input.args,
            cwd: input.cwd,
            timeout: Duration.millis(input.timeoutMs),
            timeoutBehavior: "timedOutResult",
            maxOutputBytes: MAX_OUTPUT_BYTES,
          })
          .pipe(
            Effect.map((output) => ({
              stdout: output.stdout,
              stderr: output.stderr,
              code: output.code === null ? null : Number(output.code),
              timedOut: output.timedOut,
            })),
            Effect.orElseSucceed(() => null),
          ),
      readRates: fs.readFile(ratesPath).pipe(
        Effect.map((bytes) => ({
          path: ratesPath,
          sha256: NodeCrypto.createHash("sha256").update(bytes).digest("hex"),
        })),
        Effect.orElseSucceed(() => null),
      ),
      findSessionTranscript: Effect.fn("LoadoutForensics.findSessionTranscript")(function* (
        sessionId: string,
        projectPath: string | undefined,
      ) {
        const dirs = projectPath
          ? [claudeProjectSlug(projectPath)]
          : yield* fs.readDirectory(claudeProjectsDir).pipe(Effect.orElseSucceed(() => []));
        for (const dir of dirs) {
          const candidate = path.join(claudeProjectsDir, dir, `${sessionId}.jsonl`);
          if (yield* exists(candidate)) return candidate;
        }
        return null;
      }),
      claudeProjectsDir,
      homeDir,
    });
  }),
).pipe(Layer.provide(ProcessRunner.layer));

/** Websocket handlers for the loadout/cost-forensics RPCs. Spread into the fork handler map. */
export const makeLoadoutForensicsRpcHandlers = (service: LoadoutForensics["Service"]) => ({
  [LOADOUT_FORENSICS_WS_METHODS.loadoutCheck]: (input: LoadoutCheckInput) =>
    service.checkLoadout(input),
  [LOADOUT_FORENSICS_WS_METHODS.costForensics]: (input: CostForensicsInput) =>
    service.analyzeCostForensics(input),
});
