# Batates University Schedule Management System

MERN application for the GUC University Schedule Management System. Current Sprint 1 scope includes login, logout, email OTP password reset, role-appropriate profiles, and in-app notifications.

## Requirements

- Node.js 20.19 or newer
- npm
- MongoDB running locally, or a MongoDB connection URI

## Getting started

1. Install dependencies from the project root:

	```sh
	npm install
	```

2. Configure `server/.env` from `server/.env.example`. Set a unique `SESSION_SECRET`, your `MONGODB_URI`, and SMTP settings. For Gmail, `SMTP_PASS` must be a Google App Password, not your normal account password. Keep `.env` private; it is ignored by Git.

	From the project root in PowerShell:

	```powershell
	Copy-Item server/.env.example server/.env
	node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
	```

	Use the generated value for `SESSION_SECRET` in `server/.env`. The template uses `mongodb://127.0.0.1:27017/batates`, which requires a local MongoDB server. If you use MongoDB Atlas, replace `MONGODB_URI` with your Atlas connection URI. Restart `npm run dev` after changing `.env`.

3. Start the React client and Express API:

	```sh
	npm run dev
	```

4. Open `http://localhost:5173`. The page reports whether the API is reachable. The API health endpoint is `http://localhost:5000/api/health`.

In PowerShell, use `npm.cmd` instead of `npm` if script execution policy blocks `npm.ps1`.

If Atlas startup fails with `querySrv ECONNREFUSED`, the DNS resolver is refusing the cluster lookup. Set `DNS_SERVERS=1.1.1.1,8.8.8.8` in `server/.env` to use those resolvers for the API's DNS queries, then restart `npm run dev`. Omit this setting to use your system DNS (or use your network's approved DNS server addresses).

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
- `server/.env.example` - local configuration template

Authentication endpoints include `POST /api/auth/login`, `POST /api/auth/logout`, and `GET /api/auth/me`. Sessions are stored in MongoDB and use an HTTP-only cookie. The login API expects existing seeded/database users; no signup endpoint is provided.

Signed-in users can open their own profile from the account menu. `GET /api/profile/me` resolves the profile only from the current session. Student fields live under `studentProfile`; non-student profiles omit those fields. To populate the existing local demo students without changing their passwords, run `npm.cmd run seed:profiles --workspace=server`.

Signed-in users can open recent notifications from the bell or view all notifications on the notifications page. `GET /api/notifications?limit=5` returns the recent list; `GET /api/notifications` returns all of the signed-in user's notifications; `PATCH /api/notifications/:notificationId/read-state` changes one notification's read state. Notification queries and updates are scoped to the active session. Seed local demo notifications with `npm.cmd run seed:notifications --workspace=server`; this command preserves existing read states.

## Password reset

The login page's **Forgot password?** flow requests a six-digit code through `POST /api/auth/password-reset/request`, then confirms the code and new password through `POST /api/auth/password-reset/confirm`. Codes expire after 10 minutes, allow at most five verification attempts, and are stored as keyed digests. A successful reset stores a bcrypt hash as the user's new password hash. Reset requests and confirmations are rate limited.

During local development, `OTP_TEST_RECIPIENT` receives codes for seeded accounts with fake GUC inboxes. In production, that override is ignored and codes are sent to the account's registered GUC email. Use a real inbox only in your private `server/.env`; never commit SMTP credentials. The profile's **Change password** action reuses this same OTP flow.

## Available scripts

- `npm run dev` - run client and API together
- `npm run dev:client` - run only the React client
- `npm run dev:server` - run only the Express API
- `npm run build` - build the client for production
- `npm start` - start the API
