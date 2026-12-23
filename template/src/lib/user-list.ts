import { z } from "zod";
import { searchParam } from "@/lib/search";

export const userPageSize = 25;

/** What the admin page's URL says about the list. Without `page` it shows the first one. */
export const userListSearchSchema = z.object({
  /** Part of an email address. */
  email: searchParam(z.string()),
  page: searchParam(z.number().int().min(1)),
});

export type UserListSearch = z.infer<typeof userListSearchSchema>;

export interface UserListPage {
  page: number;
  pageCount: number;
  /** Position of the page's first and last user among all that match, counted from 1. */
  first: number;
  last: number;
}

/**
 * The page to show out of `total` users. A page past the end, as after deleting the only user
 * of the last page, becomes the last page that exists.
 */
export function userListPage(requested: number, total: number): UserListPage {
  const pageCount = Math.max(1, Math.ceil(total / userPageSize));
  const page = Math.min(requested, pageCount);
  const offset = (page - 1) * userPageSize;

  return {
    page,
    pageCount,
    first: Math.min(offset + 1, total),
    last: Math.min(offset + userPageSize, total),
  };
}

export interface TextMatch {
  before: string;
  match: string;
  after: string;
}

/** The first place where `text` contains `term`, in upper or lower case. */
export function findMatch(text: string, term: string): TextMatch | null {
  const start = text.toLowerCase().indexOf(term.toLowerCase());

  if (term === "" || start === -1) {
    return null;
  }

  const end = start + term.length;
  return { before: text.slice(0, start), match: text.slice(start, end), after: text.slice(end) };
}
