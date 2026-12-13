import { db } from "./index.ts";
import { profiles } from "./schema.ts";

// Example data for the development database. A fixed id keeps the script safe to run twice.
// The demo profile uses an id that no auth user has, so it never collides with a real account.
const demoProfile = {
  id: "seed-demo-user",
  name: "Demo User",
  email: "demo@example.com",
  bio: "An example profile. `obrador db reset-dev` recreates the database and runs this script.",
  phone: "+1 555 0100",
};

await db.insert(profiles).values(demoProfile).onConflictDoNothing();
db.$client.close();

console.log(`Seeded the profile of ${demoProfile.email}.`);
