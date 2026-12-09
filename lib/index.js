import { z } from "zod";
// src/shared/constants.ts
/**
* Replace these identifiers when scaffolding a new Transo plugin from this template.
*/
const PLUGIN_ID = "transo-plugin-template";
// src/host/index.ts
const name = PLUGIN_ID;
const configSchema = z.object({ enabled: z.boolean().default(true) });
/**
* Host Cordis entry point compiled to `lib/index.js`.
* Register backend services, routes, skills, or subscriptions here.
*/
function apply(ctx, rawConfig = {}) {
	const config = configSchema.parse(rawConfig ?? {});
	const logger = ctx.logger(PLUGIN_ID);
	if (!config.enabled) {
		logger.info("%s is disabled by config", PLUGIN_ID);
		return;
	}
	const controller = new AbortController();
	ctx.effect(() => () => {
		controller.abort();
	}, `${PLUGIN_ID}: dispose`);
	logger.info("%s host entry mounted", PLUGIN_ID);
}
export { apply, name };
