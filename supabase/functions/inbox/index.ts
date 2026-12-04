import { handleInbox } from "./_shared/h-inbox.ts";
Deno.serve((req) => handleInbox(req));
