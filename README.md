# Batates University Schedule Management System

MERN foundation for the GUC University Schedule Management System. The current starter contains a React client, an Express API, a MongoDB connection point, and a health check. Sprint 1 features are not implemented yet.

## Requirements

- Node.js 20.19 or newer
- npm
- MongoDB running locally, or a MongoDB connection URI

## Getting started

1. Install dependencies from the project root:

	```sh
	npm install
	```

2. Configure `server/.env` from `server/.env.example`. Set a unique `SESSION_SECRET` and your `MONGODB_URI`. Keep `.env` private; it is ignored by Git.

3. Start the React client and Express API:

	```sh
	npm run dev
	```

4. Open `http://localhost:5173`. The page reports whether the API is reachable. The API health endpoint is `http://localhost:5000/api/health`.

In PowerShell, use `npm.cmd` instead of `npm` if script execution policy blocks `npm.ps1`.

## Local test accounts

With MongoDB running, set a temporary development password and seed the test users from the project root:

```powershell
$env:SEED_PASSWORD = "DevTestPass123!"
npm.cmd run seed --workspace=server
```

All seeded accounts use that password. The script creates active accounts for each role and one inactive student account. Passwords are stored as hashes. The script refuses to run when `NODE_ENV=production`; these fake accounts are for local development only. In Compass, refresh the `batates` database and open the `users` collection. Run the seed command again whenever you want to reset these accounts to the chosen test password.

## Project layout

- `client/` - React UI and Vite development server
- `server/` - Express API and Mongoose connection setup
- `.env.example` - local configuration template

The API includes a session-based login endpoint at `POST /api/auth/login` and a current-user endpoint at `GET /api/auth/me`. Sessions are stored in MongoDB and use an HTTP-only cookie. The login API expects users to have already been seeded; no signup endpoint is provided.

## Available scripts

- `npm run dev` - run client and API together
- `npm run dev:client` - run only the React client
- `npm run dev:server` - run only the Express API
- `npm run build` - build the client for production
- `npm start` - start the API