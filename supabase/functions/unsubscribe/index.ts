import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function page(message: string): Response {
  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Truelink Solutions</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f1f5f9;font-family:'DM Sans',Helvetica,Arial,sans-serif;color:#081b30;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f5f9;padding:24px 0;min-height:100vh;">
      <tr>
        <td align="center" style="padding-top:80px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background-color:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,42,0.08);">
            <tr>
              <td style="padding:40px 32px;text-align:center;font-size:16px;line-height:1.6;">
                <p style="margin:0;">${message}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

// Public, unauthenticated: this is the link a human clicks from inside the
// welcome email, so it's deployed with verify_jwt=false.
Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const token = url.searchParams.get("token");

  if (!token) {
    return page("Missing unsubscribe link. Please use the link from your email.");
  }

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data, error } = await supabaseAdmin
    .from("subscribers")
    .update({ unsubscribed: true })
    .eq("unsubscribe_token", token)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("Unsubscribe failed", error);
    return page("Something went wrong. Please email info@truelinksolutions.com and we'll remove you by hand.");
  }

  if (!data) {
    return page("That unsubscribe link isn't valid — you may already be unsubscribed.");
  }

  return page("You've been unsubscribed. Sorry to see you go!");
});
