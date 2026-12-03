import type { EnvironmentId, ProjectBoardItem } from "@t3tools/contracts";

import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuTrigger,
} from "../components/ui/menu";
import { type BoardCardStartPlan, type BoardEnvironment, planBoardCardStart } from "./hybridBoard";

/** Start for a project that lives on several machines: pick which one runs the card. */
export function BoardCardStartMenu(props: {
  readonly item: ProjectBoardItem;
  readonly targets: ReadonlyArray<BoardEnvironment>;
  readonly boardEnvironmentId: EnvironmentId;
  readonly composerEnvironmentId: EnvironmentId;
  readonly boardLabel: string;
  readonly className: string;
  readonly onStart: (plan: BoardCardStartPlan) => void;
}) {
  return (
    <Menu>
      <MenuTrigger render={<button type="button" className={props.className} />}>Start</MenuTrigger>
      <MenuPopup align="end" className="w-56">
        <MenuGroup>
          <MenuGroupLabel>Start on</MenuGroupLabel>
          {props.targets.map((target) => (
            <MenuItem
              key={target.environmentId}
              onClick={() =>
                props.onStart(
                  planBoardCardStart({
                    item: props.item,
                    boardEnvironmentId: props.boardEnvironmentId,
                    composerEnvironmentId: props.composerEnvironmentId,
                    target,
                    boardLabel: props.boardLabel,
                  }),
                )
              }
            >
              {target.environmentId === props.composerEnvironmentId
                ? `${target.label} (this thread)`
                : `${target.label} (new thread)`}
            </MenuItem>
          ))}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}
