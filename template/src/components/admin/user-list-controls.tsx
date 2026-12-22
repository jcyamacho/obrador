import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { type SubmitEvent, useEffect, useRef } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { UserListPage } from "@/lib/user-list";
import { cn } from "@/lib/utils";

interface UserSearchProps {
  /** The search that the list shows now. Empty when it shows every user. */
  email: string;
  onSearch: (email: string) => void;
}

export function UserSearch({ email, onSearch }: UserSearchProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  // The URL holds the search, and a link or the back button can change it.
  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.value = email;
    }
  }, [email]);

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    onSearch(inputRef.current?.value.trim() ?? "");
  }

  return (
    <search>
      <form onSubmit={handleSubmit} className="flex gap-2">
        <Input
          ref={inputRef}
          defaultValue={email}
          // Not `type="email"`: a part of an address is a valid search.
          type="text"
          inputMode="email"
          autoComplete="off"
          placeholder="Search by email"
          aria-label="Search by email"
          className="max-w-xs"
        />
        <Button type="submit" variant="outline">
          <Search />
          Search
        </Button>
        {email !== "" && (
          <Button type="button" variant="ghost" onClick={() => onSearch("")}>
            <X />
            Clear
          </Button>
        )}
      </form>
    </search>
  );
}

interface UserPagerProps extends Pick<UserListPage, "page" | "pageCount"> {
  email: string | undefined;
}

/** Moves between the pages of the list. It shows nothing when there is only one. */
export function UserPager({ email, page, pageCount }: UserPagerProps) {
  if (pageCount === 1) {
    return null;
  }

  const linkClass = cn(
    buttonVariants({ variant: "outline" }),
    "aria-disabled:pointer-events-none aria-disabled:opacity-50",
  );

  return (
    <nav aria-label="Pages of users" className="flex items-center justify-between gap-2">
      <Link
        to="/admin"
        search={{ email, page: page - 1 }}
        disabled={page === 1}
        className={linkClass}
      >
        <ChevronLeft />
        Previous
      </Link>
      <span className="text-sm text-muted-foreground tabular-nums">
        Page {page} of {pageCount}
      </span>
      <Link
        to="/admin"
        search={{ email, page: page + 1 }}
        disabled={page === pageCount}
        className={linkClass}
      >
        Next
        <ChevronRight />
      </Link>
    </nav>
  );
}
