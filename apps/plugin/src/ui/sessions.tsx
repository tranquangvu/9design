import { CheckIcon, MessagesSquareIcon, SquarePenIcon } from "lucide-react";
import type { SessionSummary } from "@9design/shared";
import { Button } from "./components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./components/ui/tooltip";

/** "just now", "5 min ago", "yesterday", "over a week ago": how long ago a conversation was last used. */
export function timeAgo(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (!Number.isFinite(min)) return "";
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return "yesterday";
  if (d < 7) return `${d} days ago`;
  if (d < 14) return "over a week ago";
  if (d < 31) return `${Math.floor(d / 7)} weeks ago`;
  const m = Math.round(d / 30);
  return m < 12 ? `${m} month${m > 1 ? "s" : ""} ago` : "over a year ago";
}

/**
 * The chats button: start a new chat or open an earlier one. A long chat compacts itself into a new
 * session, so a plain list (newest first) is all the history the user needs.
 */
export function SessionsMenu({
  sessions,
  current,
  disabled,
  onNew,
  onOpen,
}: {
  sessions: SessionSummary[];
  current: string | null;
  disabled: boolean;
  onNew: () => void;
  onOpen: (id: string) => void;
}) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label="Chats" disabled={disabled} />}
            />
          }
        >
          <MessagesSquareIcon />
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {disabled ? "Chats (after this turn)" : "Chats: start a new one or open an earlier one"}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="start" className="max-h-96 w-72">
        <DropdownMenuItem onClick={onNew}>
          <SquarePenIcon /> New chat
        </DropdownMenuItem>
        {sessions.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Conversations</DropdownMenuLabel>
              {sessions.map((s) => (
                <DropdownMenuItem key={s.id} title={s.title} onClick={() => s.id !== current && onOpen(s.id)}>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{s.title}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {[s.turns !== undefined && `${s.turns} turn${s.turns === 1 ? "" : "s"}`, timeAgo(s.updatedAt)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                  {s.id === current && <CheckIcon className="text-foreground" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
