export default { fetch: (req, env) => (new URL(req.url).pathname.startsWith("/api/") ? env.APP.fetch(req) : env.ASSETS.fetch(req)) };
