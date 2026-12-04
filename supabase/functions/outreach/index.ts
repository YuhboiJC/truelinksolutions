//   POST /functions/v1/outreach              admin actions (import, dry_run, send_batch, set_status, settings)
//   POST /functions/v1/outreach/unsubscribe  public one-click opt-out
//   POST /functions/v1/outreach/cron         daily send (pg_cron, secret header; only when auto is on)
//   POST /functions/v1/outreach/webhook?s=   Resend bounce/complaint events
import { handleOutreach } from "../_shared/h-outreach.ts";
Deno.serve((req) => handleOutreach(req));
