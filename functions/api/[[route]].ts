import type { Env } from "../../src/env";
import { handle } from "../../src/router";

export const onRequest: PagesFunction<Env> = ({ request, env }) => handle(request, env);
