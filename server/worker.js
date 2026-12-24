import { handle, tidy } from './houses.js';

export default {
  fetch: (request, env) => handle(request, env),
  scheduled: (event, env) => tidy(env, event.scheduledTime),
};
