import { z } from "zod";

// Run before application schemas initialize so Zod skips its CSP-blocked probe.
z.config({ jitless: true });
