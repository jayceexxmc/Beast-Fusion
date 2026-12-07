import { Router, type IRouter } from "express";
import {
  CheckFusionRecipeBody,
  CheckFusionRecipeResponse,
  CreateFusionBody,
  CreateFusionResponse,
} from "@workspace/api-zod";
import { moderatePlayerText } from "../lib/ai-profanity-moderation";
import { GameError, miniRpc, miniUser } from "../lib/minigames-service";

const router: IRouter = Router();
const ELEMENTS = new Set(["Air", "Water", "Earth"]);

function authHeader(value: string | undefined): string {
  return value || "";
}

function errorResponse(error: unknown): { status: number; message: string } {
  if (error instanceof GameError) {
    if (error.diagnostic?.code === "PGRST202") {
      return { status: 503, message: "Fusion creation is not available yet. Please try again shortly." };
    }
    return { status: error.status, message: error.message };
  }
  return { status: 503, message: "Fusion service is temporarily unavailable. Please try again." };
}

router.post("/beast/fusions/recipe-check", async (req, res): Promise<void> => {
  const parsed = CheckFusionRecipeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Choose two or three different fusion ingredients." });
    return;
  }

  try {
    const authorization = authHeader(req.get("authorization"));
    await miniUser(authorization);
    const result = await miniRpc<unknown>(
      "bf_fusion_recipe_check",
      { p_parents: parsed.data.parent_card_ids },
      authorization,
    );
    res.json(CheckFusionRecipeResponse.parse(result));
  } catch (error) {
    const response = errorResponse(error);
    if (response.status >= 500) req.log.warn({ errorType: error instanceof Error ? error.name : "UnknownError" }, "Fusion recipe check failed");
    res.status(response.status).json({ error: response.message });
  }
});

router.post("/beast/fusions/create", async (req, res): Promise<void> => {
  const parsed = CreateFusionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Check the fusion name, elements, power, and ingredient selection." });
    return;
  }

  const input = parsed.data;
  const name = input.name.trim();
  if (!name) {
    res.status(400).json({ error: "Enter a name for this fusion." });
    return;
  }
  if (!ELEMENTS.has(input.element)
    || (input.secondary_element !== null && !ELEMENTS.has(input.secondary_element))
    || (input.tertiary_element !== null && !ELEMENTS.has(input.tertiary_element))) {
    res.status(400).json({ error: "Choose valid elements for this fusion." });
    return;
  }
  if (input.image_path !== null
    && (input.image_path.startsWith("http")
      || input.image_path.includes("..")
      || input.image_path.startsWith("/")
      || input.image_path.includes("\\"))) {
    res.status(400).json({ error: "Fusion artwork must be a private image from your account." });
    return;
  }

  try {
    const authorization = authHeader(req.get("authorization"));
    const userId = await miniUser(authorization);
    if (input.image_path && !input.image_path.startsWith(`${userId}/fusions/`)) {
      res.status(400).json({ error: "Fusion artwork must belong to your account." });
      return;
    }

    const [nameAllowed] = await moderatePlayerText([{ kind: "fusion_name", text: name }]);
    if (!nameAllowed) {
      res.status(400).json({ error: "Choose a different fusion name." });
      return;
    }

    const rpcName = input.mythic_upgrade ? "bf_fusion_create_once_mythic" : "bf_fusion_create_once";
    const args = {
      p_request: input.request_id,
      p_name: name,
      p_element: input.element,
      p_secondary_element: input.secondary_element,
      p_power: input.power,
      p_parent_cards: input.parent_card_ids,
      p_image_path: input.image_path,
      p_confirmed_duplicate: input.confirmed_duplicate,
      p_tertiary_element: input.tertiary_element,
    };

    let result: unknown;
    try {
      result = await miniRpc<unknown>(rpcName, args, authorization);
    } catch (error) {
      const legacyTwoElementCall = !input.mythic_upgrade
        && input.tertiary_element === null
        && error instanceof GameError
        && error.diagnostic?.code === "PGRST202";
      if (!legacyTwoElementCall) throw error;
      const { p_tertiary_element: _tertiaryElement, ...legacyArgs } = args;
      result = await miniRpc<unknown>("bf_fusion_create_once", legacyArgs, authorization);
    }

    res.json(CreateFusionResponse.parse(result));
  } catch (error) {
    const response = errorResponse(error);
    if (response.status >= 500) req.log.warn({ errorType: error instanceof Error ? error.name : "UnknownError" }, "Fusion creation failed");
    res.status(response.status).json({ error: response.message });
  }
});

export default router;
