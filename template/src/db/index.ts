import { env } from "../env.ts";
import { openDatabase } from "./client.ts";

export const db = openDatabase(env.DATABASE_URL);
