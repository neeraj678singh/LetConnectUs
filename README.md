# LetConnectUs

Real-time chat with direct and group messaging, attachments and audio/video calls.

- `client/`: React + Vite
- `server/`: Express, Socket.IO, PostgreSQL (Redis optional)

## Run locally

Copy `server/.env.example` to `server/.env` and fill it in, then:

```bash
cd server && npm install && npm run db:migrate && npm run dev
cd client && npm install && npm run dev   # in a second terminal
```

Server tests: see `server/test/README.md`.
