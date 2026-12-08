// src/routes/api/farms.ts
import { createFileRoute } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

/** Example route: fetch all rows from the "farms" table */
export const GET = async () => {
  const { data, error } = await supabase.from("farms").select("*");
  if (error) {
    if (error.message.includes("schema cache")) {
      return new Response(JSON.stringify({ farms: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
  return new Response(JSON.stringify({ farms: data }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
};

export const Route = createFileRoute("/api/farms")({
  server: { handlers: { GET } },
});
