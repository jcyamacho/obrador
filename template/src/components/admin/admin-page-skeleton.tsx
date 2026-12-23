import { AdminPageHeader } from "@/components/admin/admin-page-header";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

// Different widths, so that the rows look like names and addresses.
const rows = [
  { id: 1, name: "w-28", email: "w-44" },
  { id: 2, name: "w-20", email: "w-36" },
  { id: 3, name: "w-32", email: "w-52" },
  { id: 4, name: "w-24", email: "w-40" },
  { id: 5, name: "w-16", email: "w-48" },
  { id: 6, name: "w-28", email: "w-36" },
];

/** The admin page before its data arrives, with everything in the place where it will be. */
export function AdminPageSkeleton() {
  return (
    <div className="flex flex-col gap-8 fade-in-0 duration-300 motion-safe:animate-in">
      <AdminPageHeader />
      <p role="status" className="sr-only">
        Loading users…
      </p>

      <Card aria-hidden="true">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Sign-up
            <Skeleton className="h-5 w-16 rounded-full" />
          </CardTitle>
          <CardDescription>
            <Skeleton className="my-0.5 h-4 w-52" />
          </CardDescription>
          <CardAction>
            <Skeleton className="h-4.5 w-8 rounded-full" />
          </CardAction>
        </CardHeader>
      </Card>

      <Card aria-hidden="true">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="flex items-center gap-2">
            Users
            <Skeleton className="h-5 w-8 rounded-full" />
          </CardTitle>
          <Skeleton className="h-8 w-full rounded-lg sm:w-72" />
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="hidden sm:table-cell">Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Skeleton className={`h-4 ${row.name}`} />
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Skeleton className={`h-4 ${row.email}`} />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-5 w-12 rounded-full" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="ml-auto size-7" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
