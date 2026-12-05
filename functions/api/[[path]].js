// Every /api/ request goes to the Bible Quest server.
import { handle } from '../../server/app.js';

export const onRequest = (context) => handle(context.request, context.env);
