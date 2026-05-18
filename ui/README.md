## Conductor UI

The UI is a standard `create-react-app` React Single Page Application (SPA). To get started, with Node 14 and `yarn` installed, first run `yarn install` from within the `/ui` directory to retrieve package dependencies.

For more information regarding CRA configuration and usage, see the official [doc site](https://create-react-app.dev/).

> ### For upgrading users
>
> The UI is designed to operate directly with the Conductor Server API. A Node `express` backend is no longer required.

### Development Server

To run the UI on the bundled development server, run `yarn run start`. Navigate your browser to `http://localhost:5000`.

#### Reverse Proxy configuration

The default setup expects that the Conductor Server API will be available at `localhost:8080/api`. You may select an alternate port and hostname, or rewrite the API path by editing `setupProxy.js`. Note that `setupProxy.js` is used ONLY by the development server.

#### Elementum: Mobius authenticated proxy mode

This fork's `setupProxy.js` routes `/api/*` through Mobius's authenticated Conductor proxy (`/api/v1/conductor-proxy/*`) instead of hitting Conductor directly. Use this when you need access to a hosted Elementum environment's Conductor data and don't have a direct VPN route to the Conductor host.

**Prerequisite**: your Elementum user account must hold the `READ_CONDUCTOR_PROXY` permission. This is granted by membership in the `Workflow Orchestration` engineering-domain role in the Elementum Admin organization.

**Required env var**:

- `MOBIUS_ENV` — one of `local`, `dev`, `stage`, `prod`, `prod-eu`. Selects the target Mobius URL and the matching session cookie name.

**Cookie resolution** (in order):

1. `MOBIUS_AUTH_COOKIE` env var (one-shot override, useful for CI or scripting).
2. `~/.mobius-proxy/<env>.cookie` (created on first run, persists across restarts).
3. Interactive prompt with hidden input — the pasted value is saved to the file above.

**First-run workflow**:

```bash
yarn install
MOBIUS_ENV=stage yarn start
# [setupProxy] No cached cookie for env "stage". Paste the sid_stage value (input hidden): _
```

Log into the target environment in your browser, copy the `sid_<env>` cookie value from devtools, and paste it at the prompt. The value is persisted to `~/.mobius-proxy/stage.cookie` (file mode `0600`, directory mode `0700`) and reused on subsequent starts.

**Session expiry**: if the upstream returns `401`, the cached cookie file is deleted automatically and the next `yarn start` will prompt for a fresh value. SSO flows (Okta, etc.) work as-is — the proxy just consumes the session cookie your browser already produced.

### Hosting for Production

There is no need to "build" the project unless you require compiled assets to host on a production web server. In this case, the project can be built with the command `yarn build`. The assets will be produced to `/build`.

Your hosting environment should make the Conductor Server API available on the same domain. This avoids complexities regarding cross-origin data fetching. The default path prefix is `/api`. If a different prefix is desired, `plugins/fetch.js` can be modified to customize the API fetch behavior.

See `docker/serverAndUI` for an `nginx` based example.

#### Different host path
The static UI would work when rendered from any host route.
The default is '/'. You can customize this by setting the 'homepage' field in package.json
Refer
- https://docs.npmjs.com/cli/v9/configuring-npm/package-json#homepage
- https://create-react-app.dev/docs/deployment/#building-for-relative-paths


### Customization Hooks

For ease of maintenance, a number of touch points for customization have been removed to `/plugins`.

- `AppBarModules.jsx`
- `AppLogo.jsx`
- `env.js`
- `fetch.js`

### Authentication

We recommend that authentication & authorization be de-coupled from the UI and handled at the web server/access gateway.

#### Examples (WIP)

- Basic Auth (username/password) with `nginx`
- Commercial IAM Vendor
- Node `express` server with `passport.js`
