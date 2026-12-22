import { z } from "zod";

export const userPageSize = 25;

/** What the admin page's URL says about the list. Without `page` it shows the first one. */
export const userListSearchSchema = z.object({
  /** Part of an email address. */
  email: z.string().optional(),
  page: z.number().int().min(1).optional(),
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
