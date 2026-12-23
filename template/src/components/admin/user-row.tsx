import {
  Ban,
  CircleCheck,
  Ellipsis,
  KeyRound,
  ShieldCheck,
  ShieldMinus,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TableCell, TableRow } from "@/components/ui/table";
import { texts } from "@/i18n/texts";
import type { AdminUser } from "@/lib/auth-admin";
import { hasRole, type Role } from "@/lib/session";
import { findMatch } from "@/lib/user-list";
import { cn } from "@/lib/utils";

export interface UserActions {
  onRoleChange: (role: Role) => void;
  onBlockedChange: (blocked: boolean) => void;
  onResetPassword: () => void;
  onDelete: () => void;
}

interface UserRowProps extends UserActions {
  user: AdminUser;
  /** The search that found the user. Empty when the list shows every user. */
  search: string;
  isSelf: boolean;
  disabled: boolean;
}

export function UserRow({ user, search, isSelf, disabled, ...actions }: UserRowProps) {
  const t = texts().admin;

  return (
    <TableRow className={cn(user.blocked && "bg-muted/60 text-muted-foreground")}>
      <TableCell className="whitespace-normal">
        <span className={cn("font-medium wrap-anywhere", user.blocked && "line-through")}>
          {user.name}
        </span>
        {isSelf && <span className="ml-2 text-xs text-muted-foreground">{t.you}</span>}
        {/* A phone has no room for the email column, so the email goes under the name there. */}
        <div className="text-xs wrap-anywhere text-muted-foreground sm:hidden">
          <MatchedText text={user.email} term={search} />
        </div>
      </TableCell>
      <TableCell className="hidden sm:table-cell">
        <MatchedText text={user.email} term={search} />
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap items-center gap-1.5">
          {user.blocked && (
            <Badge variant="destructive">
              <Ban />
              {t.blocked}
            </Badge>
          )}
          {hasRole(user, "admin") ? (
            <Badge className={cn(user.blocked && "opacity-50")}>
              <ShieldCheck />
              {t.roleAdmin}
            </Badge>
          ) : (
            <Badge variant="outline" className={cn(user.blocked && "opacity-50")}>
              {t.roleUser}
            </Badge>
          )}
        </div>
      </TableCell>
      <TableCell className="text-right">
        {/* Admins cannot act on their own account, so one admin always remains. */}
        {!isSelf && <UserMenu user={user} disabled={disabled} {...actions} />}
      </TableCell>
    </TableRow>
  );
}

interface MatchedTextProps {
  text: string;
  term: string;
}

function MatchedText({ text, term }: MatchedTextProps) {
  const found = findMatch(text, term);

  if (!found) {
    return text;
  }

  return (
    <>
      {found.before}
      <mark className="rounded-xs bg-warning/30 text-foreground">{found.match}</mark>
      {found.after}
    </>
  );
}

interface UserMenuProps extends UserActions {
  user: AdminUser;
  disabled: boolean;
}

function UserMenu({
  user,
  disabled,
  onRoleChange,
  onBlockedChange,
  onResetPassword,
  onDelete,
}: UserMenuProps) {
  const t = texts().admin;
  const isAdmin = hasRole(user, "admin");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={<Button variant="ghost" size="icon-sm" aria-label={t.actionsFor(user.email)} />}
      >
        <Ellipsis />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onClick={() => onRoleChange(isAdmin ? "user" : "admin")}>
          {isAdmin ? <ShieldMinus /> : <ShieldCheck />}
          {isAdmin ? t.makeUser : t.makeAdmin}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onResetPassword}>
          <KeyRound />
          {t.resetPassword}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onBlockedChange(!user.blocked)}>
          {user.blocked ? <CircleCheck /> : <Ban />}
          {user.blocked ? t.unblock : t.block}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onDelete}>
          <Trash2 />
          {t.delete}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
