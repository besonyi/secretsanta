import { connection } from "next/server";
import { checkHealth } from "@/server/health";

export async function GET(): Promise<Response> {
  await connection(); // always run at request time, never prerendered
  return checkHealth();
}
