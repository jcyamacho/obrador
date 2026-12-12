import { defineConfig } from "drizzle-kit";

// Only `drizzle-kit generate` uses this file, and it reads the schema without a database.
// Migrations are applied by src/db/migrate.ts in development and by the deployer in production.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
