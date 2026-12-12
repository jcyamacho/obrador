import { db } from "./index.ts";
import { notes, profiles } from "./schema.ts";

// Example data for the development database. Fixed ids keep the script safe to run twice.
// The demo profile uses an id that no auth user has, so it never collides with a real account.
const demoProfile = {
  id: "seed-demo-user",
  name: "Demo User",
  email: "demo@example.com",
};

const demoNotes = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    ownerId: demoProfile.id,
    title: "Welcome",
    body: "Notes belong to the signed-in user. This one belongs to the demo profile.",
    pinned: true,
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    ownerId: demoProfile.id,
    title: "Reset the development data",
    body: "`obrador db reset-dev` recreates the database, applies the migrations and runs this script.",
  },
];

await db.insert(profiles).values(demoProfile).onConflictDoNothing();
await db.insert(notes).values(demoNotes).onConflictDoNothing();
db.$client.close();

console.log(`Seeded ${demoNotes.length} notes for ${demoProfile.email}.`);
