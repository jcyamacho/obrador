import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { type SubmitEvent, useEffect, useRef, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import type { UserListPage } from "@/lib/user-list";
import { cn } from "@/lib/utils";

const searchDelayMs = 300;

interface UserSearchProps {
  /** The search that the list shows now. Empty when it shows every user. */
  email: string;
  onSearch: (email: string) => void;
}

/** Searches shortly after the last key, or at once with Enter. */
export function UserSearch({ email, onSearch }: UserSearchProps) {
  const [text, setText] = useState(email);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestedRef = useRef(email);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  // The back button or a link can change the search in the URL. The result of a search made here
  // also arrives through the URL, and must not overwrite what was typed after it.
  useEffect(() => {
    if (email !== requestedRef.current) {
      clearTimeout(timerRef.current);
      requestedRef.current = email;
      setText(email);
    }
  }, [email]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  function search(value: string) {
    clearTimeout(timerRef.current);
    const next = value.trim();

    if (next !== requestedRef.current) {
      requestedRef.current = next;
      onSearch(next);
    }
  }

  function handleChange(value: string) {
    setText(value);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => search(value), searchDelayMs);
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    search(text);
  }

  function handleClear() {
    setText("");
    search("");
    inputRef.current?.focus();
  }

  return (
    <search className="w-full sm:w-72">
      <form onSubmit={handleSubmit}>
        <InputGroup>
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            ref={inputRef}
            value={text}
            onChange={(event) => handleChange(event.target.value)}
            // Not `type="email"`: a part of an address is a valid search.
            type="text"
            inputMode="email"
            autoComplete="off"
            placeholder="Search by email"
            aria-label="Search by email"
          />
          {text !== "" && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={handleClear}>
                <X />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
      </form>
    </search>
  );
}

interface UserPagerProps {
  email: string | undefined;
  position: UserListPage;
  total: number;
}

/** Moves between the pages of the list. It shows nothing when there is only one. */
export function UserPager({ email, position, total }: UserPagerProps) {
  const { page, pageCount, first, last } = position;

  if (pageCount === 1) {
    return null;
  }

  const linkClass = cn(
    buttonVariants({ variant: "outline" }),
    "aria-disabled:pointer-events-none aria-disabled:opacity-50",
  );

  return (
    <nav aria-label="Pages of users" className="flex items-center justify-between gap-2">
      <span className="text-sm text-muted-foreground tabular-nums">
        {first}–{last} of {total}
      </span>
      <div className="flex gap-2">
        <Link
          to="/admin"
          search={{ email, page: page - 1 }}
          disabled={page === 1}
          className={linkClass}
        >
          <ChevronLeft />
          Previous
        </Link>
        <Link
          to="/admin"
          search={{ email, page: page + 1 }}
          disabled={page === pageCount}
          className={linkClass}
        >
          Next
          <ChevronRight />
        </Link>
      </div>
    </nav>
  );
}
