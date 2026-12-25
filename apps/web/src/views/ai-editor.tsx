// AI organizing's text on a page of its own (docs/ai.md#添加).

import { ChevronDown } from "lucide-react";
import { Dialog } from "radix-ui";
import { type ClipboardEvent, type KeyboardEvent, type ReactNode, useContext, useRef } from "react";
import { tr } from "../i18n";
import type { Staged } from "../sync/drafts";
import { useBack } from "../ui/back";
import { RootContext, Tip } from "../ui/feedback";
import { focusAtEnd } from "../ui/focus";
import { Icon } from "../ui/icons";
import { useLeave } from "../ui/leave";
import { StagedFiles } from "./attachments";

/** That page, to write at length: full screen on a phone, a large
 * window on a computer. Kept outside the bar's form, which would otherwise get its submits too. */
export function AiEditor(props: {
  text: string;
  staged: Staged[];
  unseen?: Map<string, string>;
  toVision?: () => void;
  /** What pasting files does. */
  onPaste(e: ClipboardEvent): void;
  onEdit(text: string): void;
  onUnstage(f: Staged): void;
  onEnter(e: KeyboardEvent<HTMLTextAreaElement>): void;
  onSubmit(): void;
  onClose(): void;
  /** The button to add files, at the start of the foot. */
  clip: ReactNode;
  children: ReactNode;
}) {
  const root = useContext(RootContext);
  const area = useRef<HTMLTextAreaElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  useLeave([scrim, page]);
  useBack("dialog", props.onClose);
  return (
    <Dialog.Root open onOpenChange={(o) => !o && props.onClose()}>
      <Dialog.Portal container={root}>
        <Dialog.Overlay ref={scrim} className="modal-scrim enter" />
        <Dialog.Content
          ref={page}
          className="editor enter"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            focusAtEnd(area.current!);
          }}
          onCloseAutoFocus={(e) => e.preventDefault()}
          asChild
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              props.onSubmit();
            }}
          >
            <div className="modal-head">
              <Dialog.Title asChild>
                <h3>{tr("AI 添加")}</h3>
              </Dialog.Title>
              <Tip label={tr("收起")}>
                <Dialog.Close className="icon-btn" onMouseDown={(e) => e.preventDefault()}>
                  <Icon of={ChevronDown} />
                </Dialog.Close>
              </Tip>
            </div>
            <StagedFiles files={props.staged} unseen={props.unseen} toVision={props.toVision} onRemove={props.onUnstage} />
            <textarea
              ref={area}
              value={props.text}
              onChange={(e) => props.onEdit(e.target.value)}
              onKeyDown={props.onEnter}
              onPaste={props.onPaste}
              placeholder={tr("交给 AI 添加事项")}
              aria-label={tr("交给 AI 添加的内容")}
            />
            <div className="editor-foot">
              {props.clip}
              {props.children}
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
