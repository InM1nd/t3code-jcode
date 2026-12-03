import type { ProjectBoardItem } from "@t3tools/contracts";
import { FileCheck2 } from "lucide-react";

import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";

function handoffFileRefsDetail(handoff: NonNullable<ProjectBoardItem["latestHandoff"]>) {
  const refs = handoff.fileRefs ?? [];
  const base = handoff.baseCommit ? ` at ${handoff.baseCommit.slice(0, 7)}` : "";
  return `Latest handoff recorded ${refs.length} ${refs.length === 1 ? "file" : "files"}${base}: ${refs.map((ref) => ref.path).join(", ")}. An agent starting this card is warned about any that changed since.`;
}

/** Shows that the card's latest handoff recorded file hashes the next turn checks for drift. */
export function HandoffFileRefsChip(props: { readonly item: ProjectBoardItem }) {
  const handoff = props.item.latestHandoff;
  const count = handoff?.fileRefs?.length ?? 0;
  if (!handoff || count === 0) return null;
  const detail = handoffFileRefsDetail(handoff);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            aria-label={detail}
            className="flex shrink-0 items-center gap-0.5 rounded px-1 py-px text-3xs font-medium text-muted-foreground"
          />
        }
      >
        <FileCheck2 aria-hidden className="size-3" />
        {count}
      </TooltipTrigger>
      <TooltipPopup className="max-w-72 break-all whitespace-normal" side="top">
        {detail}
      </TooltipPopup>
    </Tooltip>
  );
}
