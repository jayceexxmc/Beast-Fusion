import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { getSupabaseHealth } from "../lib/supabase-health";

const router: IRouter = Router();

router.get("/healthz", async (_req, res): Promise<void> => {
  const data = HealthCheckResponse.parse(await getSupabaseHealth());
  res.json(data);
});

export default router;
